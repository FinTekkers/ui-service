<script lang="ts">
  import { onMount } from "svelte";
  import ProCard from "../pro/ProCard.svelte";
  import type { CashflowEntry } from "$lib/valuation";

  export let result: import("$lib/valuation").FrnValuationResult | null = null;
  export let securities: {
    cusip: string;
    issuerName: string;
    couponRate?: string;
    maturityDate: string;
  }[] = [];

  type Mode = "cusip" | "manual";
  let mode: Mode = "manual";

  // Shared inputs
  let price = "";
  let referenceRate = "";
  let spread = "";

  // CUSIP mode
  let cusip = "";
  let showSuggestions = false;
  let selectedIndex = -1;

  $: filteredSecurities =
    cusip.length > 0
      ? securities
          .filter((s) => s.cusip.toUpperCase().startsWith(cusip.toUpperCase()))
          .slice(0, 8)
      : [];

  function selectCusip(value: string) {
    cusip = value;
    showSuggestions = false;
    selectedIndex = -1;
  }

  function handleCusipKeydown(e: KeyboardEvent) {
    if (!showSuggestions || filteredSecurities.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      selectedIndex = Math.min(
        selectedIndex + 1,
        filteredSecurities.length - 1
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      selectedIndex = Math.max(selectedIndex - 1, 0);
    } else if (e.key === "Enter" && selectedIndex >= 0) {
      e.preventDefault();
      selectCusip(filteredSecurities[selectedIndex].cusip);
    } else if (e.key === "Escape") {
      showSuggestions = false;
    }
  }

  function handleCusipBlur() {
    setTimeout(() => {
      showSuggestions = false;
    }, 150);
  }

  // Manual mode
  let faceValue = "1000";
  let couponFrequency = "QUARTERLY";
  let maturityDate = "";
  let referenceRateIndex = "SOFR";

  onMount(() => {
    const params = new URLSearchParams(window.location.search);
    const m = params.get("frnMode");
    if (m === "cusip" || m === "manual") mode = m;

    price = params.get("frnPrice") ?? "";
    referenceRate = params.get("referenceRate") ?? "";
    spread = params.get("frnSpread") ?? "";
    cusip = params.get("frnCusip") ?? "";
    faceValue = params.get("frnFaceValue") ?? "1000";
    couponFrequency = params.get("frnCouponFrequency") ?? "QUARTERLY";
    maturityDate = params.get("frnMaturityDate") ?? "";
    referenceRateIndex = params.get("referenceRateIndex") ?? "SOFR";
  });

  function calculate() {
    const params = new URLSearchParams({
      tab: "frn",
      frnMode: mode,
    });

    if (price) params.set("frnPrice", price);
    if (referenceRate) params.set("referenceRate", referenceRate);
    if (spread) params.set("frnSpread", spread);

    if (mode === "cusip") {
      if (cusip) params.set("frnCusip", cusip);
    } else {
      if (faceValue) params.set("frnFaceValue", faceValue);
      if (couponFrequency) params.set("frnCouponFrequency", couponFrequency);
      if (maturityDate) params.set("frnMaturityDate", maturityDate);
      if (referenceRateIndex)
        params.set("referenceRateIndex", referenceRateIndex);
    }

    window.location.href = `/data/calculators?${params.toString()}`;
  }

  function formatPercent(val: string | undefined): string {
    if (!val) return "—";
    const n = parseFloat(val);
    return isNaN(n) ? val : `${(n * 100).toFixed(4)}%`;
  }

  function formatBps(val: string | undefined): string {
    if (!val) return "—";
    const n = parseFloat(val);
    return isNaN(n) ? val : `${(n * 10000).toFixed(2)} bps`;
  }

  function formatYears(val: string | undefined): string {
    if (!val) return "—";
    const n = parseFloat(val);
    return isNaN(n) ? val : `${n.toFixed(4)} yrs`;
  }

  function formatPrice(val: string | undefined): string {
    if (!val) return "—";
    const n = parseFloat(val);
    return isNaN(n) ? val : `${n.toFixed(4)}`;
  }

  function formatCouponRate(val: string | undefined): string {
    if (!val) return "—";
    const n = parseFloat(val);
    return isNaN(n) ? val : `${n.toFixed(4)}%`;
  }
</script>

<!-- US-526: the tab names the pricer, so the widget starts at the mode
     toggle; inputs and results are Pro cards sharing .pro-calc-layout. -->
<div>
  <!-- Mode toggle: the shared segmented control -->
  <div class="pro-seg" role="group" aria-label="Entry mode">
    <button
      type="button"
      aria-pressed={mode === "cusip"}
      on:click={() => (mode = "cusip")}
    >
      CUSIP Lookup
    </button>
    <button
      type="button"
      aria-pressed={mode === "manual"}
      on:click={() => (mode = "manual")}
    >
      Manual Entry
    </button>
  </div>

  <div class="pro-calc-layout">
    <!-- Inputs -->
    <section
      class="pro-card pro-card--pad inputs-panel"
      aria-labelledby="frn-inputs"
    >
      <h2 id="frn-inputs">Inputs</h2>
      {#if mode === "cusip"}
        <div class="field-group autocomplete-wrapper">
          <label for="frnCusip">CUSIP</label>
          <input
            id="frnCusip"
            type="text"
            bind:value={cusip}
            placeholder="Start typing an FRN CUSIP..."
            autocomplete="off"
            on:focus={() => {
              showSuggestions = true;
              selectedIndex = -1;
            }}
            on:blur={handleCusipBlur}
            on:keydown={handleCusipKeydown}
            on:input={() => {
              showSuggestions = true;
              selectedIndex = -1;
            }}
          />
          {#if showSuggestions && filteredSecurities.length > 0}
            <ul class="suggestions">
              {#each filteredSecurities as sec, i}
                <li
                  class:selected={i === selectedIndex}
                  on:mousedown|preventDefault={() => selectCusip(sec.cusip)}
                >
                  <span class="suggestion-cusip">{sec.cusip}</span>
                  <span class="suggestion-detail">
                    {sec.couponRate ? sec.couponRate + "%" : "FRN"} — matures {sec.maturityDate}
                  </span>
                </li>
              {/each}
            </ul>
          {/if}
        </div>
      {:else}
        <div class="field-group">
          <label for="frnFaceValue">Face Value ($)</label>
          <input
            id="frnFaceValue"
            type="number"
            bind:value={faceValue}
            placeholder="1000"
          />
        </div>
        <div class="field-group">
          <label for="frnCouponFrequency">Coupon Frequency</label>
          <select id="frnCouponFrequency" bind:value={couponFrequency}>
            <option value="ANNUALLY">Annual</option>
            <option value="SEMIANNUALLY">Semi-Annual</option>
            <option value="QUARTERLY">Quarterly</option>
            <option value="MONTHLY">Monthly</option>
          </select>
        </div>
        <div class="field-group">
          <label for="frnMaturityDate">Maturity Date</label>
          <input
            id="frnMaturityDate"
            type="text"
            bind:value={maturityDate}
            placeholder="YYYY-MM-DD"
          />
        </div>
        <div class="field-group">
          <label for="referenceRateIndex">Reference Rate Index</label>
          <select id="referenceRateIndex" bind:value={referenceRateIndex}>
            <option value="SOFR">SOFR</option>
            <option value="T_BILL_13_WEEK">13-Week T-Bill</option>
            <option value="FED_FUNDS">Fed Funds</option>
          </select>
        </div>
      {/if}

      <div class="field-group">
        <label for="referenceRate">Reference Rate (%)</label>
        <input
          id="referenceRate"
          type="number"
          step="0.01"
          bind:value={referenceRate}
          placeholder="e.g. 4.00"
        />
      </div>
      <div class="field-group">
        <label for="frnSpread">Spread (bps)</label>
        <input
          id="frnSpread"
          type="number"
          step="1"
          bind:value={spread}
          placeholder="e.g. 50 = +50bps"
        />
      </div>
      <div class="field-group">
        <label for="frnPrice">Price (% of par)</label>
        <input
          id="frnPrice"
          type="number"
          step="0.001"
          bind:value={price}
          placeholder="e.g. 99.75"
        />
      </div>

      <button class="calc-button ft-btn mt-4" on:click={calculate}>
        Calculate
      </button>
    </section>

    <!-- Results -->
    <section
      class="pro-card pro-card--pad results-panel"
      aria-labelledby="frn-results"
    >
      <h2 id="frn-results">Results</h2>

      {#if result?.error}
        <p class="error-msg">{result.error}</p>
      {:else if result}
        <table class="results-table">
          <tbody>
            <tr>
              <td class="label">Present Value</td>
              <td class="value">{formatPrice(result.presentValue)}</td>
            </tr>
            <tr>
              <td class="label">Discount Margin</td>
              <td class="value">{formatBps(result.discountMargin)}</td>
            </tr>
            <tr>
              <td class="label">Current Yield</td>
              <td class="value">{formatPercent(result.currentYield)}</td>
            </tr>
          </tbody>
        </table>
      {:else}
        <p class="placeholder-msg">
          Enter inputs and click Calculate to see FRN valuation results.
        </p>
      {/if}
    </section>
  </div>

  {#if result?.cashflows && result.cashflows.length > 0}
    <ProCard title="Cashflow Schedule" headingId="frn-cashflow">
      <table class="pro-table">
        <thead>
          <tr>
            <th>Date</th>
            <th class="num">Coupon Rate</th>
            <th class="num">Future Value</th>
            <th class="num">Present Value</th>
          </tr>
        </thead>
        <tbody>
          {#each result.cashflows as cf}
            <tr>
              <td>{cf.date}</td>
              <td class="num">{formatCouponRate(cf.couponRate)}</td>
              <td class="num">{formatPrice(cf.fvAmount)}</td>
              <td class="num">{formatPrice(cf.pvAmount)}</td>
            </tr>
          {/each}
          <tr>
            <td>Total</td>
            <td class="num" />
            <td class="num"
              >{formatPrice(
                result.cashflows
                  .reduce((s, cf) => s + parseFloat(cf.fvAmount), 0)
                  .toString()
              )}</td
            >
            <td class="num"
              >{formatPrice(
                result.cashflows
                  .reduce((s, cf) => s + parseFloat(cf.pvAmount), 0)
                  .toString()
              )}</td
            >
          </tr>
        </tbody>
      </table>
    </ProCard>
  {/if}
</div>

<style lang="scss">
  @import "../../styles/grid-table";

  // US-526: the cards share .pro-calc-layout (_pro.scss): stacked
  // below 1100px, side by side from there. The old flex row's
  // min-width: 260px widened the page on a phone, so it is gone.
  .inputs-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .field-group {
    display: flex;
    flex-direction: column;
    gap: 2px;

    label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--ink);
    }

    // US-521: control fill, border, height and text come from ft-form.css.
    input,
    select {
      box-sizing: border-box;

      &::placeholder {
        color: var(--muted);
      }
    }
  }

  .autocomplete-wrapper {
    position: relative;
  }

  .suggestions {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 10;
    background: white;
    border: 1px solid var(--line);
    border-radius: 0 0 4px 4px;
    max-height: 220px;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);

    li {
      padding: 6px 10px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.8rem;
      color: var(--ink);

      &:hover,
      &.selected {
        background-color: #e0f2fe;
      }
    }

    .suggestion-cusip {
      font-weight: 600;
    }

    .suggestion-detail {
      color: var(--muted);
      font-size: 0.75rem;
    }
  }

  // US-521: the blue primary look comes from .ft-btn (ft-form.css).
  .calc-button {
    width: fit-content;
    white-space: nowrap;
  }

  .results-table {
    width: 100%;
    border-collapse: collapse;

    tr {
      border-bottom: 1px solid var(--line);
    }

    td {
      padding: 10px 8px;
      font-size: 0.9rem;
    }

    .label {
      color: var(--muted);
      width: 55%;
    }

    .value {
      font-weight: 600;
      text-align: right;
      color: var(--ink);
    }
  }

  .error-msg {
    color: var(--error);
    font-size: 0.9rem;
  }

  .placeholder-msg {
    color: var(--muted);
    font-size: 0.875rem;
  }
</style>
