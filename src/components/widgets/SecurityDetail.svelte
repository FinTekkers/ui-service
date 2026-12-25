<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { formatAmount } from "$lib/formatUtils";
  import { CORPORATE_ACTION_TYPES } from "$lib/securityExtras";

  type SecurityData = {
    identifier: string;
    identifierType: string;
    settlementCurrency: string;
    cusip: string;
    uuidHex?: string;
    uuidStr?: string;
    issueDate: string;
    maturityDate: string;
    outstandingAmount?: string;
    issuerName: string;
    assetClass: string;
    productTypeEnum?: number;
    productType: string;
    productClass: string;
    tenor?: string;
    couponRate?: string;
    couponType?: string;
    couponFrequency?: string;
    faceValue?: string;
    datedDate?: string;
    baseCpi?: string;
    asOf: string;
    // US-417: from the ledger-models wrapper's isBond / isEquity / isCash.
    cards: { fixedIncome: boolean; equity: boolean; cash: boolean };
    // US-471: an option's terms, as sent.
    option?: { strike: string; expiry: string; putCall: string };
  };

  export let security: SecurityData;

  const dispatch = createEventDispatcher();

  // M5 / #260: badge driven by productType name. The CSS classes map
  // a leaf product type to a badge color; defaults to 'badge-bond'
  // for unmapped leaves so a new GOV_BOND child renders sensibly
  // without a UI edit. Map kept terse because the productType name
  // itself is the label — no friendly-string lookup needed.
  const PRODUCT_TYPE_BADGE_CLASSES: Record<string, string> = {
    CURRENCY: "badge-cash",
    MONEY_MARKET_FUND: "badge-cash",
    // US-418: the equity leaves are the ones with dividends and splits.
    ...Object.fromEntries(
      CORPORATE_ACTION_TYPES.map((t) => [t, "badge-equity"])
    ),
    TREASURY_NOTE: "badge-bond",
    TREASURY_BOND: "badge-bond",
    TBILL: "badge-bond",
    STRIPS: "badge-bond",
    SOVEREIGN_BOND: "badge-bond",
    CORP_BOND: "badge-bond",
    MUNI_BOND: "badge-bond",
    TIPS: "badge-tips",
    TREASURY_FRN: "badge-frn",
    EQUITY_INDEX: "badge-index",
    BOND_INDEX: "badge-index",
    COMMODITY_INDEX: "badge-index",
    VIX_SPOT: "badge-index",
    CPI_SERIES: "badge-index",
    SOFR_SERIES: "badge-index",
  };

  $: productTypeBadgeClass = security.productType
    ? PRODUCT_TYPE_BADGE_CLASSES[security.productType] ?? "badge-bond"
    : "badge-bond";

  $: couponDisplay = security.couponRate
    ? `${parseFloat(security.couponRate).toFixed(3)}%`
    : "—";

  $: faceValueDisplay = security.faceValue
    ? formatAmount(security.faceValue)
    : "—";

  $: outstandingDisplay = security.outstandingAmount
    ? formatAmount(security.outstandingAmount)
    : "—";

  function handleDelete() {
    dispatch("requestDelete", {
      cusip: security.identifier || security.cusip,
      uuidHex: security.uuidHex,
      issuerName: security.issuerName,
    });
  }
</script>

<div class="detail-container">
  <!-- Header -->
  <div class="detail-header">
    <div class="header-left">
      <div class="identifier-row">
        <span class="identifier-value">{security.identifier}</span>
        <span class="id-type-tag">{security.identifierType}</span>
        {#if security.productType}
          <span class="badge {productTypeBadgeClass}"
            >{security.productType}</span
          >
        {/if}
      </div>
      <div class="issuer-name">{security.issuerName}</div>
      <div class="sub-meta">
        {#if security.assetClass}<span>{security.assetClass}</span>{/if}
        {#if security.productType}<span class="sep">·</span><span
            >{security.productType}</span
          >{/if}
        {#if security.productClass}<span class="sep">·</span><span
            >{security.productClass}</span
          >{/if}
        {#if security.tenor}<span class="sep">·</span><span class="tenor"
            >{security.tenor}</span
          >{/if}
      </div>
    </div>
    <div class="header-right">
      {#if security.uuidHex}
        <button class="btn-delete" on:click={handleDelete}>Delete</button>
      {/if}
    </div>
  </div>

  <!-- US-417: per-type cards. Security and Reference show for every type;
       Coupon and Issuance only for fixed income (bond, TIPS, FRN, MBS …).
       A missing value shows "—", never a default. -->
  <div class="section-grid">
    <div class="card">
      <h3 class="card-title">Security</h3>
      <div class="field-list">
        <div class="field-row">
          <span class="field-label">Issuer</span>
          <span class="field-value">{security.issuerName || "—"}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Asset Class</span>
          <span class="field-value">{security.assetClass || "—"}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Product Type</span>
          <span class="field-value">{security.productType || "—"}</span>
        </div>
        <div class="field-row">
          <span class="field-label">Product Class</span>
          <span class="field-value">{security.productClass || "—"}</span>
        </div>
        {#if !security.cards.fixedIncome}
          <div class="field-row">
            <span class="field-label"
              >{security.cards.equity ? "First Trade Date" : "Issue Date"}</span
            >
            <span class="field-value">{security.issueDate || "—"}</span>
          </div>
        {/if}
        <div class="field-row">
          <span class="field-label">Settlement CCY</span>
          <span class="field-value">{security.settlementCurrency || "—"}</span>
        </div>
      </div>
    </div>

    {#if security.cards.fixedIncome}
      <div class="card">
        <h3 class="card-title">Coupon</h3>
        <div class="field-list">
          <div class="field-row">
            <span class="field-label">Rate</span>
            <span class="field-value highlight">{couponDisplay}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Type</span>
            <span class="field-value">{security.couponType || "—"}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Frequency</span>
            <span class="field-value">{security.couponFrequency || "—"}</span>
          </div>
          {#if security.baseCpi}
            <div class="field-row">
              <span class="field-label">Base CPI</span>
              <span class="field-value">{security.baseCpi}</span>
            </div>
          {/if}
        </div>
      </div>

      <div class="card">
        <h3 class="card-title">Issuance</h3>
        <div class="field-list">
          <div class="field-row">
            <span class="field-label">Issue Date</span>
            <span class="field-value">{security.issueDate || "—"}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Dated Date</span>
            <span class="field-value">{security.datedDate || "—"}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Maturity Date</span>
            <span class="field-value highlight"
              >{security.maturityDate || "—"}</span
            >
          </div>
          <div class="field-row">
            <span class="field-label">Tenor</span>
            <span class="field-value">{security.tenor || "—"}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Face Value</span>
            <span class="field-value">{faceValueDisplay}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Outstanding</span>
            <span class="field-value">{outstandingDisplay}</span>
          </div>
        </div>
      </div>
    {/if}

    {#if security.option}
      <div class="card">
        <h3 class="card-title">Option</h3>
        <div class="field-list">
          <div class="field-row">
            <span class="field-label">Call / put</span>
            <span class="field-value">{security.option.putCall || "—"}</span>
          </div>
          <div class="field-row">
            <span class="field-label">Strike</span>
            <span class="field-value highlight"
              >{security.option.strike || "—"}</span
            >
          </div>
          <div class="field-row">
            <span class="field-label">Expiry</span>
            <span class="field-value">{security.option.expiry || "—"}</span>
          </div>
        </div>
      </div>
    {/if}

    <div class="card">
      <h3 class="card-title">Reference</h3>
      <div class="field-list">
        <div class="field-row">
          <span class="field-label">As Of</span>
          <span class="field-value">{security.asOf || "—"}</span>
        </div>
        {#if security.uuidHex}
          <div class="field-row uuid-row">
            <span class="field-label">UUID</span>
            <span class="field-value uuid-value" title={security.uuidHex}
              >{security.uuidStr ?? security.uuidHex}</span
            >
          </div>
        {/if}
      </div>
    </div>
  </div>
</div>

<style lang="scss">
  @import "../../styles/variables";

  .detail-container {
    margin: 24px 40px;
  }

  /* ── Header ── */
  .detail-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    padding: 20px 24px;
    background-color: $bgc-color;
    border-radius: $bd-radius $bd-radius 0 0;
    border: 1px solid $border-color;
    border-bottom: none;
  }

  .identifier-row {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 6px;
  }

  .identifier-value {
    font-size: 1.8rem;
    font-weight: 800;
    color: $tealwhite;
    letter-spacing: 0.02em;
    // US-471: an OSI symbol pads its root with spaces; show each one.
    white-space: pre-wrap;
  }

  .id-type-tag {
    font-size: 0.7rem;
    font-weight: 700;
    color: $grey;
    background-color: rgba(255, 255, 255, 0.06);
    border: 1px solid $border-color;
    border-radius: 3px;
    padding: 2px 7px;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    align-self: center;
  }

  .issuer-name {
    font-size: 1.05rem;
    font-weight: 600;
    color: $white;
    margin-bottom: 6px;
  }

  .sub-meta {
    font-size: 0.8rem;
    color: $grey;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .sep {
    color: $border-color;
  }

  .tenor {
    color: $success;
    font-weight: 600;
  }

  /* ── Badges ── */
  .badge {
    font-size: 0.65rem;
    font-weight: 800;
    padding: 3px 9px;
    border-radius: 20px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    align-self: center;
  }

  .badge-bond {
    background-color: #1e4d7b;
    color: #93c5fd;
    border: 1px solid #2563eb44;
  }
  .badge-tips {
    background-color: #3b2f00;
    color: #fcd34d;
    border: 1px solid #d9770044;
  }
  .badge-frn {
    background-color: #1e3a2f;
    color: #6ee7b7;
    border: 1px solid #05966444;
  }
  .badge-cash {
    background-color: #1e3a1e;
    color: #86efac;
    border: 1px solid #16a34a44;
  }
  .badge-equity {
    background-color: #3b1e3a;
    color: #e879f9;
    border: 1px solid #a21caf44;
  }
  .badge-index {
    background-color: #2a1e3a;
    color: #c4b5fd;
    border: 1px solid #7c3aed44;
  }

  /* ── Cards ── */
  .section-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    border: 1px solid $border-color;
    border-radius: 0 0 $bd-radius $bd-radius;
    overflow: hidden;
  }

  .card {
    background-color: $bgc-color;
    padding: 18px 20px;
    border-right: 1px solid $border-color;

    &:last-child {
      border-right: none;
    }
  }

  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $grey;
    margin-bottom: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid $border-color;
  }

  /* ── Fields ── */
  .field-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 8px;
  }

  .field-label {
    font-size: 0.75rem;
    color: $grey;
    white-space: nowrap;
    flex-shrink: 0;
  }

  .field-value {
    font-size: 0.85rem;
    font-weight: 600;
    color: $white;
    text-align: right;
    overflow-wrap: anywhere;

    &.highlight {
      color: $success;
    }
  }

  .uuid-row .field-value {
    font-family: monospace;
    font-size: 0.75rem;
    color: $grey;
  }

  /* ── Delete button ── */
  .btn-delete {
    background-color: $error;
    border: none;
    color: white;
    font-size: 0.8rem;
    font-weight: 700;
    padding: 6px 14px;
    border-radius: $bd-radius;
    cursor: pointer;
    transition: background-color 0.15s;

    &:hover {
      background-color: #a33049;
    }
  }

  /* ── Phone (US-487) ── */
  // In the authenticated shell a 375px phone leaves ~244px beside the
  // sidebar: long values wrap and the cards stack, so the page never
  // scrolls sideways. Desktop rules above are unchanged.
  @media screen and (max-width: $breakingpoint_mobile) {
    .detail-container {
      margin: 16px 12px;
    }

    .detail-header {
      flex-wrap: wrap;
      gap: 12px;
      padding: 16px;
    }

    .header-left {
      min-width: 0;
    }

    .identifier-row {
      flex-wrap: wrap;
    }

    .identifier-value {
      font-size: 1.4rem;
      overflow-wrap: anywhere;
      min-width: 0;
    }

    .section-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .card {
      border-right: none;
    }

    .field-label {
      white-space: normal;
      flex-shrink: 1;
    }
  }
</style>
