<script lang="ts">
  import ChartKey from "../../../../components/pro/ChartKey.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import PlotlyChart from "../../../../components/free/PlotlyChart.svelte";
  import { keyFor, treasuryCurveSpec } from "$lib/pro/charts";

  export let data: {
    curveData: Array<{
      tenor: string;
      cusip: string;
      description: string;
      issueDate: string;
      maturityDate: string;
      couponRate: number;
      cleanPrice: number | null;
      // #305 part B: par yield from RunCurve, joined by tenor.
      parYield: number | null;
    }>;
    selectedDate: string;
    latestBuildableDate: string | null;
    asofWasDefaulted: boolean;
    user?: any;
  };

  $: curveData = data.curveData ?? [];
  $: selectedDate = data.selectedDate ?? new Date().toISOString().slice(0, 10);
  $: hasData = curveData.some((d) => d.cusip !== "");

  // Format date for display: "March 20, 2026"
  $: displayDate = new Date(selectedDate + "T12:00:00").toLocaleDateString(
    "en-US",
    {
      year: "numeric",
      month: "long",
      day: "numeric",
    }
  );

  let dateInput = data.selectedDate ?? new Date().toISOString().slice(0, 10);

  function handleDateChange() {
    if (dateInput) {
      window.location.href = `/data/treasury_curve?date=${dateInput}`;
    }
  }

  $: spec = treasuryCurveSpec(curveData);
  $: key = keyFor(spec);

  let hoveredIndex: number | null = null;
</script>

<ProPageHeader
  group="Rates"
  title="On-the-Run Treasury Yield Curve"
  lede="On-the-run Treasury yields as of {displayDate}."
/>

<section
  class="pro-card pro-card--pad pro-choices"
  aria-label="Choices"
  data-testid="choices-card"
>
  <div class="pro-field">
    <label for="curveDate">Curve Date:</label>
    <input
      id="curveDate"
      type="date"
      bind:value={dateInput}
      on:change={handleDateChange}
      max={new Date().toISOString().slice(0, 10)}
    />
    {#if data.latestBuildableDate && data.latestBuildableDate !== selectedDate}
      <span class="pro-hint" data-testid="latest-hint">
        Latest fully-priced: <a
          href="/data/treasury_curve?date={data.latestBuildableDate}"
          >{data.latestBuildableDate}</a
        >
      </span>
    {:else if data.latestBuildableDate}
      <span class="pro-hint" data-testid="latest-hint"
        >Latest fully-priced: {data.latestBuildableDate}</span
      >
    {/if}
  </div>
</section>

{#if !hasData}
  <div class="no-data-msg">No curve data available for {displayDate}.</div>
{/if}

<ProCard
  title="Yield Curve"
  count="% a year"
  headingId="treasury-chart-title"
  scroll={false}
>
  <ChartKey items={key} />
  <div class="pro-chart curve-chart">
    {#if curveData.length > 0}
      <PlotlyChart
        {spec}
        label="On-the-run Treasury par yields by tenor"
        testid="treasury-plot"
      />
    {/if}
  </div>
</ProCard>

<ProCard
  title="Constituents"
  count="yields % a year · clean price per 100 par"
  headingId="treasury-table-title"
>
  <table
    class="pro-table"
    style:min-width="880px"
    aria-label="On-the-run Treasury constituents"
  >
    <thead>
      <tr>
        <th scope="col">Tenor</th>
        <th scope="col">CUSIP</th>
        <th scope="col">Description</th>
        <th scope="col">Issue Date</th>
        <th scope="col">Maturity Date</th>
        <th scope="col" class="num">Coupon Rate (%)</th>
        <th scope="col" class="num">Par Yield (%)</th>
        <th scope="col" class="num">Clean Price</th>
      </tr>
    </thead>
    <tbody>
      {#each curveData as point, i}
        <tr
          class:highlight={hoveredIndex === i}
          on:mouseenter={() => (hoveredIndex = i)}
          on:mouseleave={() => (hoveredIndex = null)}
        >
          <td><strong>{point.tenor}</strong></td>
          <td>{point.cusip || "—"}</td>
          <td>{point.description}</td>
          <td>{point.issueDate || "—"}</td>
          <td>{point.maturityDate || "—"}</td>
          <td class="yield-cell num">{point.couponRate.toFixed(3)}%</td>
          <td class="par-yield-cell num"
            >{point.parYield !== null && point.parYield !== undefined
              ? `${point.parYield.toFixed(3)}%`
              : "—"}</td
          >
          <td class="price-cell num"
            >{point.cleanPrice !== null && point.cleanPrice !== undefined
              ? point.cleanPrice.toFixed(4)
              : "—"}</td
          >
        </tr>
      {/each}
    </tbody>
  </table>
</ProCard>

<style lang="scss">
  .no-data-msg {
    background-color: #fff8e6;
    border: 1px solid #e8c46a;
    color: #6b4a00;
    border-radius: 8px;
    padding: 12px 16px;
    font-size: 0.85rem;
    margin-bottom: 24px;
  }

  // The row under the chart cursor: a touch darker than the hover grey.
  .highlight {
    background-color: #eef0f3;
    cursor: default;
  }

  .yield-cell {
    font-weight: 700;
    color: var(--ink);
  }

  .price-cell {
    font-variant-numeric: tabular-nums;
    font-weight: 600;
  }
</style>
