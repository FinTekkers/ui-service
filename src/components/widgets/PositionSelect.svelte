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

<!-- US-523: one card: the eight filters in a four-column grid (two on a
     tablet, one on a phone), then the tick boxes and the page's toggles in
     one row with Fetch position on the right. Every bind:, id and handler
     is as before; only markup and styles moved. -->
<section class="position-filters" aria-label="Position filters">
  <div
    class="position-select-container filter-grid"
  >
    <div class="filter-cell portfolio-filter-cell">
      <h4>Portfolio</h4>
      <PortfolioFilter
        bind:portfolioId={portfolioIdInput}
        bind:portfolioName={portfolioNameInput}
        universe={portfolioUniverse}
        inputClass="position-select-input text-black"
        inputId="position-portfolio-input"
      />
    </div>
    <div class="filter-cell business-date-cell">
      <BusinessDateFilter
        state={businessDate}
        forceAll={taxLot}
        todaySecondary
        inputClass="position-select-input text-black"
        inputId="business-date-input"
        on:change={onBusinessDateChange}
      />
    </div>
    <div class="filter-cell">
      <h4>Fields</h4>
      <div class="multiselect-wrapper text-black">
        <MultiSelect
          id="fields-multiselect"
          options={Object.keys(FieldProto).map(formatName)}
          placeholder="Select fields..."
          bind:selected={selectedFields}
        />
      </div>
    </div>
    <div class="filter-cell">
      <h4>Measures</h4>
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
    <div class="filter-cell">
      <h4>Position type</h4>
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

    <div class="filter-cell">
      <h4>Position view</h4>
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
    <div class="filter-cell identifier-filter-cell">
      <h4>Identifier</h4>
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        selectClass="position-select-input text-black"
        inputClass="position-select-input text-black"
        inputId="position-identifier-input"
      />
    </div>
    <div class="filter-cell">
      <h4>Asset class</h4>
      <input
        type="text"
        id="asset-class-input"
        placeholder="Enter Asset Class..."
        bind:value={assetClassInput}
        class="asset-class-input text-black"
      />
    </div>
  </div>
  <div class="filter-foot">
    <div class="toggles">
      <HideZerosToggle bind:value={hideZeros} label="Hide zeros" />
      <HideZerosToggle
        bind:value={priceUsed}
        label="Price used"
        id="price-used-toggle"
      />
      <slot name="toggles" />
    </div>
    <div class="actions">
      <button
        class="position-button ft-btn"
        on:click={fetchPositions}
        disabled={null}
      >
        Fetch position
      </button>
    </div>
  </div>
</section>

<style lang="scss">
  @import "../../styles/_shared.scss";

  // US-523: one white card. The svelte-multiselect boxes theme through
  // their --sms-* vars, which inherit from here; the selected chips take
  // the design's pale blue.
  .position-filters {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 20px;
    margin: 0 0 24px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 18px;
    --sms-border: 1px solid #c9cfd8;
    --sms-border-radius: 8px;
    --sms-min-height: 44px;
    --sms-font-size: 15px;
    --sms-selected-bg: #e8eefc;
    --sms-selected-text-color: #1e3a8a;
    --sms-selected-li-padding: 3px 8px;
    --sms-focus-border: 1px solid var(--accent);
  }

  .filter-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 16px;
  }

  .filter-cell {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  h4 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  // The Business date cell's own label doubles as the cell heading; it
  // renders inside BusinessDateFilter, so :global reaches it. The
  // .position-filters ancestor confines the rule to this card (the
  // transactions page's control keeps its own look).
  :global(.position-filters .business-date-cell .business-date-label) {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .filter-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    border-top: 1px solid var(--line);
    padding-top: 18px;
  }

  .toggles {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 24px;
    font-size: 15px;
  }

  // An 18px accent box for every tick box in the row, including the two
  // HideZerosToggle boxes and the page's slotted toggles (their nodes live
  // outside this scope). The .position-filters ancestor confines the rule
  // to this card.
  :global(.position-filters .toggles input[type="checkbox"]) {
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
  }

  .actions {
    display: flex;
    gap: 12px;
  }

  // US-521: the blue primary look comes from .ft-btn (ft-form.css).
  .position-button {
    white-space: nowrap;
  }

  .option-measures-button {
    align-self: flex-start;
    margin-top: 4px;
    padding: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--accent);
    background: transparent;
    border: none;
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }

  // US-521: control fill, border, height and text come from ft-form.css;
  // only the full-width layout stays here.
  .asset-class-input {
    width: 100%;
    box-sizing: border-box;
  }

  // .position-select-input is passed via selectClass / inputClass into
  // IdentifierFilter and BusinessDateFilter (#226, US-291). The components
  // render those classes onto their <select>/<input>, but those nodes
  // live in a child component scope, so Svelte's scoped CSS would drop
  // the rule as unused. :global keeps it applying; the
  // .position-select-container ancestor confines blast radius to
  // PositionSelect's tree.
  :global(.position-select-container .position-select-input) {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  :global(.position-select-container .position-select-input:disabled) {
    background-color: #f0f0f0;
    cursor: not-allowed;
  }

  /* Override styles for MultiSelect to ensure readability */
  :global(.position-filters .multiselect) {
    background-color: white !important;
    color: black !important;
    max-width: 100%;
  }

  @media (max-width: 1024px) {
    .filter-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }

  @media (max-width: 640px) {
    .filter-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .position-filters {
      padding: 16px;
    }
  }
</style>
