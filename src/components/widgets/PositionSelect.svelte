<script lang="ts">
  import MultiSelect from "svelte-multiselect";

  import pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
  import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
  import { onMount } from "svelte";
  import { buildFilterUrl } from "$lib/filters/urlState";
  import IdentifierFilter from "../filters/IdentifierFilter.svelte";
  import BusinessDateFilter from "../filters/BusinessDateFilter.svelte";
  import PortfolioFilter from "../filters/PortfolioFilter.svelte";
  import type { PortfolioOption } from "../filters/PortfolioFilter.svelte";
  import MeasureMultiselectFilter from "../filters/MeasureMultiselectFilter.svelte";
  import HideZerosToggle from "../filters/HideZerosToggle.svelte";
  // Browser-safe import (security.ts pulls in @grpc/grpc-js).
  import { IDENTIFIER_TYPE_NAMES } from "$lib/securityFilterTypes";
  import { optionMeasures } from "$lib/measureCatalog";
  import {
    businessDateUrlOverrides,
    isTaxLot,
    type BusinessDateMode,
    type BusinessDateState,
  } from "$lib/filters/businessDate";

  const { FieldProto } = pkg;

  const { PositionTypeProto, PositionViewProto } = position_pkg;

  let isCheckboxChecked = false;

  let isPositionTypeSelected = false;
  let isPositionViewSelected = false;

  export let selectedFields: string[] = [];
  export let selectedMeasures: string[] = [];
  export let selectedPositionType: string[] = ["Transaction"];
  export let selectedPositionView: string[] = ["Default View"];

  // Phase 3 of #226 PR-A: PortfolioFilter primitive. Page-server
  // provides the (id, name) universe + the resolved name for the
  // inbound URL portfolioId. Both flow through here as defaults so
  // the form starts populated when the user lands via /data/portfolios
  // or any other portfolioId-bearing URL.
  export let portfolioUniverse: readonly PortfolioOption[] = [];
  export let initialPortfolioId: string = "";
  export let initialPortfolioName: string = "";
  // US-291: the page-server's resolved Business date (today fixed on the
  // server). A tax-lot page starts with Tax Lot selected, so the SSR
  // render already shows the control's tax-lot state.
  export let businessDate: BusinessDateState;
  if (businessDate.taxLot) selectedPositionType = ["Tax Lot"];

  // Phase 3 of second-brain#226 (issue #227): identifier UX uses the shared
  // IdentifierFilter primitive. Was CUSIP-only (cusipInput + ?cusip=...);
  // now matches /data/securities and /data/prices.
  let identifierInput: string = "";
  let identifierType: string = "CUSIP";
  // US-291: Business date replaces the trade-date filter. The control
  // reports its choice through `change`; fetchPositions writes it as
  // ?businessDate=YYYY-MM-DD|all and drops tradeDate/tradeDateOperator.
  let businessDateMode: BusinessDateMode;
  let businessDateValue: string | null;
  $: businessDateMode = businessDate.mode;
  $: businessDateValue = businessDate.date;
  let assetClassInput: string = "";
  let hideZeros: boolean = false;
  // US-405: Price used (?priceUsed=true) asks searchPositions for PRICE and
  // AS_OF and shows the price each row's values used.
  let priceUsed: boolean = false;
  // Phase 3 of #226 PR-A: portfolio scope is now form-driven (no
  // longer just inheritKeys from the URL).
  let portfolioIdInput: string = initialPortfolioId;
  let portfolioNameInput: string = initialPortfolioName;

  // US-472: "Option measures" adds the catalog's option-only measures (the
  // greeks and DELTA_SHARES) to the selection, once each; Fetch position
  // then asks for them. The default selection and request are unchanged.
  function addOptionMeasures() {
    const names = optionMeasures().map((m) => m.name);
    selectedMeasures = [
      ...selectedMeasures,
      ...names.filter((name) => !selectedMeasures.includes(name)),
    ];
  }

  // Function to format names for display
  function formatName(name: string) {
    return name
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(" ");
  }

  // Function to unformat names for URL parameters
  function unformatName(name: string) {
    return name.toUpperCase().replace(/\s+/g, "_");
  }

  // Same URL name and check as the page-server, so the two can't drift.
  $: taxLot = isTaxLot(selectedPositionType.map(unformatName).join(","));

  function onBusinessDateChange(
    event: CustomEvent<{ mode: BusinessDateMode; date: string | null }>
  ) {
    businessDateMode = event.detail.mode;
    businessDateValue = event.detail.date;
    fetchPositions();
  }

  function fetchPositions() {
    if (typeof window === "undefined") return;

    // identifier + identifierType are a coupled pair: a type without a
    // value is meaningless on the URL.
    const trimmedIdentifier = identifierInput.trim();

    // Phase 3 of #226 PR-A: portfolio scope now flows through the
    // PortfolioFilter primitive, so the form is authoritative for
    // portfolioId. Trimmed-empty input emits null (explicit removal —
    // the user cleared the autocomplete) so a stale bookmark doesn't
    // ride through. portfolioId is no longer in inheritKeys for the
    // same reason: the form owns it now, so inherit + override would
    // be redundant.
    const trimmedPortfolioId = portfolioIdInput.trim();
    const portfolioIdOverride =
      trimmedPortfolioId === "" ? null : trimmedPortfolioId;

    const url = buildFilterUrl(
      "/data/positions",
      new URLSearchParams(window.location.search),
      {
        positionView: selectedPositionView.map(unformatName).join(","),
        positionType: selectedPositionType.map(unformatName).join(","),
        fields: selectedFields.map(unformatName).join(","),
        // selectedMeasures is already proto names (the
        // MeasureMultiselectFilter primitive's external API; the
        // friendly labels live inside that component).
        measures: selectedMeasures.join(","),
        identifier: trimmedIdentifier || undefined,
        identifierType: trimmedIdentifier ? identifierType : undefined,
        // Tax lots have no TRADE_DATE: always All dates.
        ...businessDateUrlOverrides(
          taxLot ? "all" : businessDateMode,
          businessDateValue
        ),
        assetClass: assetClassInput.trim() || undefined,
        hideZeros: hideZeros ? "true" : undefined,
        priceUsed: priceUsed ? "true" : undefined,
        portfolioId: portfolioIdOverride,
      },
      // No more inheritKeys — every form field is form-driven now,
      // including portfolioId (the original #220-class concern is
      // now addressed by initial-state hydration, not URL passthrough).
      // US-393: the page's own Look through ETFs and Combine controls
      // write these two; a new search keeps them.
      ["lookthrough", "combine"]
    );

    window.location.href = url;
  }

  // Add this function to load selected values from local storage
  function loadSelectedValues() {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const selectedFieldsFromUrl = urlParams.get("fields");
      const selectedMeasuresFromUrl = urlParams.get("measures");
      const selectedPositionTypeFromUrl = urlParams.get("positionType");
      const selectedPositionViewFromUrl = urlParams.get("positionView");
      const identifierFromUrl = urlParams.get("identifier");
      const identifierTypeFromUrl = urlParams.get("identifierType");
      const assetClassFromUrl = urlParams.get("assetClass");

      if (selectedFieldsFromUrl) {
        selectedFields = selectedFieldsFromUrl.split(",").map(formatName);
      }

      if (selectedMeasuresFromUrl) {
        // URL value is already proto names — no conversion needed.
        selectedMeasures = selectedMeasuresFromUrl.split(",");
      }

      if (selectedPositionTypeFromUrl) {
        selectedPositionType = selectedPositionTypeFromUrl
          .split(",")
          .map(formatName);
      }

      if (selectedPositionViewFromUrl) {
        selectedPositionView = selectedPositionViewFromUrl
          .split(",")
          .map(formatName);
      }

      // Identifier load: canonical (?identifier=…&identifierType=…)
      // shape only. The pre-#227 ?cusip=<value> shim was dropped after
      // its one-release window; see /data/positions/+page.server.ts
      // for the rationale.
      if (identifierFromUrl) {
        identifierInput = identifierFromUrl;
        if (
          identifierTypeFromUrl &&
          IDENTIFIER_TYPE_NAMES.includes(identifierTypeFromUrl)
        ) {
          identifierType = identifierTypeFromUrl;
        }
      }

      if (assetClassInput) {
        assetClassInput = assetClassFromUrl;
      }

      if (urlParams.get("hideZeros") === "true") {
        hideZeros = true;
      }

      priceUsed = urlParams.get("priceUsed") === "true";
    }
  }

  // Call loadSelectedValues on component mount
  loadSelectedValues();
</script>

<div class="mt-14 mx-10 w-full gap-2">
  <div class="position-select-container flex flex-col sm:flex-row gap-2 mb-2">
    <div class="text-white business-date-cell">
      <BusinessDateFilter
        state={businessDate}
        forceAll={taxLot}
        inputClass="position-select-input text-black"
        inputId="business-date-input"
        on:change={onBusinessDateChange}
      />
    </div>
  </div>
  <div class="position-select-container flex flex-col sm:flex-row gap-2">
    <div class="text-white">
      <h4>Fields:</h4>
      <div class="multiselect-wrapper text-black">
        <MultiSelect
          id="fields-multiselect"
          options={Object.keys(FieldProto).map(formatName)}
          placeholder="Select fields..."
          bind:selected={selectedFields}
        />
      </div>
    </div>
    <div class="text-white">
      <h4>Measures:</h4>
      <MeasureMultiselectFilter
        id="measures-multiselect"
        bind:value={selectedMeasures}
        containerClass="multiselect-wrapper text-black"
      />
      <button
        type="button"
        class="option-measures-button"
        on:click={addOptionMeasures}>Option measures</button
      >
    </div>
    <div class="text-white">
      <h4>Position Type:</h4>
      <div class="multiselect-wrapper text-black">
        <MultiSelect
          id="position-type-multiselect"
          options={Object.keys(PositionTypeProto)
            .filter((key) => key !== "UNKNOWN_POSITION_TYPE")
            .map(formatName)}
          placeholder="Select position type..."
          bind:selected={selectedPositionType}
          maxSelect={1}
        />
      </div>
    </div>

    <div class="text-white">
      <h4>Position View:</h4>
      <div class="multiselect-wrapper text-black">
        <MultiSelect
          id="position-view-multiselect"
          options={Object.keys(PositionViewProto)
            .filter((key) => key !== "UNKNOWN_POSITION_VIEW")
            .map(formatName)}
          placeholder="Select position view..."
          bind:selected={selectedPositionView}
          maxSelect={1}
        />
      </div>
    </div>
  </div>
  <div class="position-select-container flex flex-col sm:flex-row gap-2 mt-2">
    <div class="text-white portfolio-filter-cell">
      <h4>Portfolio:</h4>
      <PortfolioFilter
        bind:portfolioId={portfolioIdInput}
        bind:portfolioName={portfolioNameInput}
        universe={portfolioUniverse}
        inputClass="position-select-input text-black"
        inputId="position-portfolio-input"
      />
    </div>
    <div class="text-white identifier-filter-cell">
      <h4>Identifier:</h4>
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        selectClass="position-select-input text-black"
        inputClass="position-select-input text-black"
        inputId="position-identifier-input"
      />
    </div>
    <div class="text-white">
      <h4>Asset Class:</h4>
      <input
        type="text"
        id="asset-class-input"
        placeholder="Enter Asset Class..."
        bind:value={assetClassInput}
        class="asset-class-input text-black"
      />
    </div>
    <div class="text-white flex items-end">
      <button class="position-button" on:click={fetchPositions} disabled={null}>
        Fetch position
      </button>
    </div>
  </div>
  <div class="px-10 mt-2 text-white">
    <HideZerosToggle bind:value={hideZeros} label="Hide zeros" />
    <span class="ml-6">
      <HideZerosToggle
        bind:value={priceUsed}
        label="Price used"
        id="price-used-toggle"
      />
    </span>
  </div>
</div>

<style lang="scss">
  @import "../../styles/_shared.scss";

  h4 {
    margin: 4px 0;
    font-size: 0.875rem; /* 14px - smaller size */
  }

  .position-button {
    background-color: $success;
    color: $bgc-color; /* Dark text for contrast against light green */
    font-weight: bold;
    padding: 8px 24px;
    border: none;
    border-radius: 4px;
    font-size: 0.875rem;
    white-space: nowrap;
    cursor: pointer;
    transition: all 0.2s ease;
    box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);

    &:hover {
      background-color: lighten($success, 5%);
      transform: translateY(-1px);
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.15);
    }

    &:active {
      transform: translateY(0);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
    }

    &:disabled {
      background-color: #ccc;
      color: #666;
      cursor: not-allowed;
      transform: none;
      box-shadow: none;
    }
  }

  .option-measures-button {
    margin-top: 4px;
    padding: 2px 10px;
    font-size: 0.75rem;
    color: $success;
    background: transparent;
    border: 1px solid $success;
    border-radius: 4px;
    cursor: pointer;

    &:hover {
      background-color: rgba(124, 210, 186, 0.12);
    }

    &:focus-visible {
      outline: 2px solid $success;
      outline-offset: 2px;
    }
  }

  .asset-class-input {
    padding: 4px 10px;
    border: 1px solid #ccc;
    border-radius: 4px;
    width: 100%;
    font-size: 0.875rem; /* 14px - smaller size to match */
    height: 38px; /* Matched to typical multiselect height if possible, or adequate size */
    box-sizing: border-box;
    background-color: white; /* Ensure white background */
  }

  // .position-select-input is passed via selectClass / inputClass into
  // IdentifierFilter and BusinessDateFilter (#226, US-291). The components
  // render those classes onto their <select>/<input>, but those nodes
  // live in a child component scope, so Svelte's scoped CSS would drop
  // the rule as unused. :global keeps it applying; the
  // .position-select-container ancestor confines blast radius to
  // PositionSelect's tree.
  :global(.position-select-container .position-select-input) {
    padding: 4px 10px;
    border: 1px solid #ccc;
    border-radius: 4px;
    width: 100%;
    font-size: 0.875rem;
    height: 38px;
    box-sizing: border-box;
    background-color: white;
  }

  :global(.position-select-container .position-select-input:disabled) {
    background-color: #f0f0f0;
    cursor: not-allowed;
  }

  /* Override styles for MultiSelect to ensure readability */
  :global(.multiselect-wrapper .multiselect) {
    background-color: white !important;
    color: black !important;
    border: 1px solid #ccc;
    border-radius: 4px;
  }
</style>
