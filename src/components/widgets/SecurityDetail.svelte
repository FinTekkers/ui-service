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
  // US-524: on /data/securities/<uuid> the page header already shows the
  // identifier and issuer, so the card keeps only the tags and Delete.
  // The list page's single-result branch keeps the full header.
  export let hideHeading = false;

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

<div class="detail-container pro-card">
  <!-- Header -->
  <div class="detail-header">
    <div class="header-left">
      <div class="identifier-row">
        {#if !hideHeading}
          <span class="identifier-value">{security.identifier}</span>
        {/if}
        <span class="id-type-tag">{security.identifierType}</span>
        {#if security.productType}
          <span class="badge {productTypeBadgeClass}"
            >{security.productType}</span
          >
        {/if}
      </div>
      {#if !hideHeading}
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
      {/if}
    </div>
    <div class="header-right">
      {#if security.uuidHex}
        <button class="btn-delete ft-btn--quiet" on:click={handleDelete}
          >Delete</button
        >
      {/if}
    </div>
  </div>

  <!-- US-417: per-type cards. Security and Reference show for every type;
       Coupon and Issuance only for fixed income (bond, TIPS, FRN, MBS …).
       A missing value shows "—", never a default. -->
  <div class="section-grid">
    <div class="detail-section">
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
      <div class="detail-section">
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

      <div class="detail-section">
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
      <div class="detail-section">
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

    <div class="detail-section">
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

  // US-524: the shell is the shared .pro-card (white, 12px, hidden
  // overflow); the header and the sections sit square inside it, split
  // by hairlines, so no inner rounded corner shows as a notch.
  /* ── Header ── */
  .detail-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding: 20px;
    border-bottom: 1px solid var(--line);
  }

  .identifier-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
    margin-bottom: 6px;
  }

  // hideHeading: the tags row is the whole header, so no trailing gap.
  .header-left > .identifier-row:last-child {
    margin-bottom: 0;
  }

  .identifier-value {
    font-size: 1.8rem;
    font-weight: 800;
    color: var(--ink);
    letter-spacing: 0.02em;
    // US-471: an OSI symbol pads its root with spaces; show each one.
    white-space: pre-wrap;
  }

  .id-type-tag {
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--muted);
    background-color: #f2f4f7;
    border: 1px solid var(--line);
    border-radius: 3px;
    padding: 2px 7px;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    align-self: center;
  }

  .issuer-name {
    font-size: 1.05rem;
    font-weight: 600;
    color: var(--body);
    margin-bottom: 6px;
    overflow-wrap: anywhere;
  }

  .sub-meta {
    font-size: 0.8rem;
    color: var(--muted);
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .sep {
    color: var(--line);
  }

  .tenor {
    color: var(--gain);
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

  // US-524: light badges for the white card: a pale tint with dark text.
  .badge-bond {
    background-color: #e8eefc;
    color: #1e3a8a;
    border: 1px solid #b9cdf3;
  }
  .badge-tips {
    background-color: #fef3c7;
    color: #92400e;
    border: 1px solid #f5cf6b;
  }
  .badge-frn {
    background-color: #d1fae5;
    color: #065f46;
    border: 1px solid #6fd3a7;
  }
  .badge-cash {
    background-color: #dcfce7;
    color: #166534;
    border: 1px solid #86d6a0;
  }
  .badge-equity {
    background-color: #fae8ff;
    color: #86198f;
    border: 1px solid #e8a8f0;
  }
  .badge-index {
    background-color: #ede9fe;
    color: #5b21b6;
    border: 1px solid #c0aef5;
  }

  /* ── Cards ── */
  .section-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  }

  // US-524: named detail-section, not card: the theme's global .dark
  // .card would paint these panels dark navy with unreadable text.
  // The sections carry no background or radius of their own.
  .detail-section {
    padding: 18px 20px;
    border-right: 1px solid var(--line);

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
    color: var(--muted);
    margin-bottom: 12px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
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
    color: var(--muted);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .field-value {
    font-size: 0.85rem;
    font-weight: 600;
    color: var(--ink);
    text-align: right;
    overflow-wrap: anywhere;

    &.highlight {
      color: var(--gain);
    }
  }

  .uuid-row .field-value {
    font-family: monospace;
    font-size: 0.75rem;
    color: var(--muted);
  }

  // US-521: the quiet look comes from .ft-btn--quiet (ft-form.css); the
  // handler and the delete flow are unchanged.
  .btn-delete {
    white-space: nowrap;
  }

  /* ── Phone (US-487) ── */
  // In the authenticated shell a 375px phone leaves ~244px beside the
  // sidebar: long values wrap and the cards stack, so the page never
  // scrolls sideways. Desktop rules above are unchanged.
  @media screen and (max-width: $breakingpoint_mobile) {
    .detail-header {
      flex-wrap: wrap;
      gap: 12px;
      padding: 16px;
    }

    .header-left {
      min-width: 0;
    }

    .identifier-value {
      font-size: 1.4rem;
      overflow-wrap: anywhere;
      min-width: 0;
    }

    .section-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .detail-section {
      border-right: none;
    }

    .field-label {
      white-space: normal;
      flex-shrink: 1;
    }
  }
</style>
