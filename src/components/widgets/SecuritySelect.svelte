<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/stores";
  import { buildFilterUrl } from "$lib/filters/urlState";
  // Browser-safe import (security.ts pulls in @grpc/grpc-js which crashes
  // in the client bundle).
  import {
    IDENTIFIER_TYPE_NAMES,
    PRODUCT_TYPE_NAMES,
    ASSET_CLASS_NAMES,
    INSTRUMENT_TYPE_NAMES,
  } from "$lib/securityFilterTypes";
  import IdentifierFilter from "../filters/IdentifierFilter.svelte";
  import ProductTypeFilter from "../filters/ProductTypeFilter.svelte";
  import AssetClassFilter from "../filters/AssetClassFilter.svelte";
  import InstrumentTypeFilter from "../filters/InstrumentTypeFilter.svelte";
  import DateFilter from "../filters/DateFilter.svelte";

  // M5 / #260: SecurityType → ProductType rename. The pre-M5
  // ?securityType= URL key is gone; new key is ?productType=.
  // AssetClassFilter is now tree-aware (selecting FIXED_INCOME matches
  // descendants RATES + CREDIT via the page-server). New
  // InstrumentTypeFilter primitive surfaces the CASH / DERIVATIVE /
  // REFERENCE_INDEX dimension. No legacy URL shim — clean-slate
  // migration per #256 (Postgres data already wiped in M2).
  //
  // US-524: one card. Identifier, Issuer name, Asset class and Product
  // type first; Instrument type and Issue date under "More filters",
  // which starts open when one of them is set — from the URL on the
  // server render too, so it never flashes shut. Ids, labels and the
  // URL keys are unchanged.

  let identifierInput: string = "";
  let identifierType: string = "CUSIP";
  // Phase 3 PR-B of #226: issueDate UX uses the shared DateFilter
  // primitive. Dropdown shows the full PositionFilterOperator set
  // (post-#229 review): the security search backend supports every
  // operator, so the UI exposes every operator.
  let issueDateInput: string = "";
  let issueDateOperator: string = "";
  let assetClassInput: string = "";
  let issuerNameInput: string = "";
  let productTypeInput: string = "";
  let instrumentTypeInput: string = "";

  $: moreOpen =
    $page.url.searchParams.has("instrumentType") ||
    $page.url.searchParams.has("issueDate");

  function fetchSecurities() {
    if (typeof window === "undefined") return;

    const trimmedIdentifier = identifierInput.trim();
    const trimmedIssueDate = issueDateInput.trim();
    // Issue-date filter is a coupled (date, operator) pair: emit both or
    // neither so the page-server doesn't apply a half-formed filter.
    const issueDateOverride =
      trimmedIssueDate && issueDateOperator ? trimmedIssueDate : undefined;
    const issueDateOperatorOverride =
      trimmedIssueDate && issueDateOperator ? issueDateOperator : undefined;

    const url = buildFilterUrl(
      "/data/securities",
      new URLSearchParams(window.location.search),
      {
        identifier: trimmedIdentifier || undefined,
        // Only emit identifierType alongside an identifier; otherwise it's
        // dead weight in the URL.
        identifierType: trimmedIdentifier ? identifierType : undefined,
        issueDate: issueDateOverride,
        issueDateOperator: issueDateOperatorOverride,
        assetClass: assetClassInput || undefined,
        issuerName: issuerNameInput.trim() || undefined,
        productType: productTypeInput || undefined,
        instrumentType: instrumentTypeInput || undefined,
      }
    );

    window.location.href = url;
  }

  onMount(() => {
    const urlParams = new URLSearchParams(window.location.search);

    const identifierFromUrl =
      urlParams.get("identifier") ?? urlParams.get("cusip");
    if (identifierFromUrl) identifierInput = identifierFromUrl;

    // Guard against a typo'd URL setting a value ledger-models doesn't list.
    const idTypeFromUrl = urlParams.get("identifierType");
    if (idTypeFromUrl && IDENTIFIER_TYPE_NAMES.includes(idTypeFromUrl)) {
      identifierType = idTypeFromUrl;
    }

    const issueDateFromUrl = urlParams.get("issueDate");
    if (issueDateFromUrl) issueDateInput = issueDateFromUrl;

    // Operator passes through untransformed — the wrapper validates
    // at filter-application time (#229 review: no UI-side normalization).
    const opFromUrl = urlParams.get("issueDateOperator");
    if (opFromUrl) {
      issueDateOperator = opFromUrl;
    }

    const assetClassFromUrl = urlParams.get("assetClass");
    if (assetClassFromUrl !== null && assetClassFromUrl !== "") {
      // M5 / #260: hierarchy-tree names sourced from
      // product_hierarchy.allAssetClasses(). Unknown values drop to
      // empty (clean-slate migration; no legacy free-form shim).
      if (ASSET_CLASS_NAMES.includes(assetClassFromUrl)) {
        assetClassInput = assetClassFromUrl;
      }
    }

    const issuerNameFromUrl = urlParams.get("issuerName");
    if (issuerNameFromUrl !== null) issuerNameInput = issuerNameFromUrl;

    const productTypeFromUrl = urlParams.get("productType");
    if (productTypeFromUrl && PRODUCT_TYPE_NAMES.includes(productTypeFromUrl)) {
      productTypeInput = productTypeFromUrl;
    }

    const instrumentTypeFromUrl = urlParams.get("instrumentType");
    if (
      instrumentTypeFromUrl &&
      INSTRUMENT_TYPE_NAMES.includes(instrumentTypeFromUrl)
    ) {
      instrumentTypeInput = instrumentTypeFromUrl;
    }
  });
</script>

<section
  class="security-select-container security-filters"
  aria-label="Security filters"
>
  <div class="filter-grid">
    <div class="filter-cell identifier-filter-cell">
      <h4>Identifier</h4>
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        selectClass="filter-select text-black"
        inputClass="filter-input text-black"
        inputId="identifier-input"
      />
    </div>
    <div class="filter-cell">
      <h4>Issuer name</h4>
      <input
        type="text"
        id="issuer-name-input"
        placeholder="e.g. US Government (blank = all)"
        bind:value={issuerNameInput}
        class="filter-input text-black"
      />
    </div>
    <div class="filter-cell">
      <h4>Asset class</h4>
      <AssetClassFilter
        bind:value={assetClassInput}
        selectClass="filter-select text-black"
        selectId="asset-class-input"
      />
    </div>
    <div class="filter-cell">
      <h4>Product type</h4>
      <ProductTypeFilter
        bind:value={productTypeInput}
        selectClass="filter-select text-black"
        selectId="product-type-select"
      />
    </div>
  </div>
  <details class="more-filters" open={moreOpen}>
    <summary>More filters</summary>
    <div class="more-grid">
      <div class="filter-cell">
        <h4>Instrument type</h4>
        <InstrumentTypeFilter
          bind:value={instrumentTypeInput}
          selectClass="filter-select text-black"
          selectId="instrument-type-select"
        />
      </div>
      <div class="filter-cell issue-date-filter-cell">
        <h4>Issue date</h4>
        <DateFilter
          bind:date={issueDateInput}
          bind:operator={issueDateOperator}
          inputClass="filter-input text-black"
          selectClass="filter-select text-black"
          inputId="issue-date-input"
        />
      </div>
    </div>
  </details>
  <div class="filter-foot">
    <button class="security-button ft-btn" on:click={fetchSecurities}>
      Fetch Securities
    </button>
  </div>
</section>

<style lang="scss">
  @import "../../styles/_shared.scss";

  // US-524: one white card: the four main filters, "More filters", and
  // the primary Fetch button along the bottom.
  .security-filters {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 20px;
    margin: 0 0 24px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  // A wrapping row, not a grid: the identifier cell keeps the width its
  // type dropdown plus the 21-character OSI box need (US-471 pins the fit
  // at 1280 px), and the rest size from their content.
  .filter-grid {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px;
  }

  .filter-cell {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    flex: 1 1 150px;
  }

  .identifier-filter-cell {
    flex: 2 1 300px;
  }

  h4 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }

  .more-filters {
    border-top: 1px solid var(--line);
    padding-top: 16px;
  }

  .more-filters summary {
    font-size: 15px;
    font-weight: 600;
    color: var(--accent);
    cursor: pointer;
    width: fit-content;

    &:hover {
      text-decoration: underline;
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }

  .more-grid {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 16px;
    margin-top: 16px;
  }

  .more-grid .filter-cell {
    flex: 1 1 220px;
  }

  .filter-foot {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 12px;
    border-top: 1px solid var(--line);
    padding-top: 16px;
  }

  // US-521: the blue primary look comes from .ft-btn (ft-form.css).
  .security-button {
    white-space: nowrap;
  }

  // .filter-input / .filter-select are used both directly in this template
  // and passed through into IdentifierFilter (Phase 2 of #226). The
  // IdentifierFilter-rendered nodes live in a child component scope, so
  // Svelte would scope-strip the unprefixed selector. The :global rules
  // below match either case while the parent selector keeps blast radius
  // confined to /data/securities's filter UI (catalog also uses the same
  // class names with its own scoped styles).
  // US-521: control fill, border, height, padding and text come from
  // ft-form.css; only the full-width layout stays here.
  :global(.security-select-container .filter-input),
  :global(.security-select-container .filter-select) {
    width: 100%;
    max-width: 100%;
    min-width: 0;
    box-sizing: border-box;
  }

  // US-471: on desktop the identifier box fits a whole 21-character OSI
  // symbol, spaces included (23ch of text plus the padding and border).
  // Phones keep the full-width box.
  @media (min-width: 640px) {
    :global(.security-select-container #identifier-input) {
      min-width: calc(23ch + 22px);
      font-family: "IBM Plex Mono", ui-monospace, monospace;
    }
  }

  :global(.security-select-container .filter-select:disabled) {
    background-color: #f0f0f0;
    color: $grey;
    cursor: not-allowed;
  }

  @media (max-width: 640px) {
    .filter-grid .filter-cell,
    .more-grid .filter-cell {
      flex-basis: 100%;
    }
  }
</style>
