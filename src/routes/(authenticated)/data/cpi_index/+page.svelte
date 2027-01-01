<script lang="ts">
  import ChartKey from "../../../../components/pro/ChartKey.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import ShowMore from "../../../../components/pro/ShowMore.svelte";
  import PlotlyChart from "../../../../components/free/PlotlyChart.svelte";
  import {
    CPI_RANGES,
    cpiSpec,
    cpiWindow,
    keyFor,
    type CpiRangeLabel,
  } from "$lib/pro/charts";
  import {
    ROW_STEP,
    countText,
    showMore,
    windowRows,
  } from "$lib/pro/rowWindow";

  type CpiSeries = {
    identifier: string;
    description: string;
    indexType: string;
    uuidHex: string;
    uuidStr: string;
  };
  type CpiPoint = { date: string; value: number; mom: number | null };

  export let data: {
    allSeries: CpiSeries[];
    selectedSeries: CpiSeries | null;
    cpiData: Array<{ date: string; value: number }>;
    error: string | null;
    user?: any;
  };

  $: selectedId = data.selectedSeries?.identifier ?? "";

  function onSeriesChange(e: Event) {
    const id = (e.currentTarget as HTMLSelectElement).value;
    if (!id) return;
    const u = new URL("/data/cpi_index", window.location.origin);
    u.searchParams.set("series", id);
    window.location.href = u.pathname + u.search;
  }

  // Month-over-month change for the table.
  $: cpiPoints = data.cpiData.map((d, i): CpiPoint => {
    const prev = i > 0 ? data.cpiData[i - 1].value : null;
    const mom = prev ? ((d.value - prev) / prev) * 100 : null;
    return { ...d, mom };
  });

  $: reversedPoints = [...cpiPoints].reverse();

  // The latest 100 rows, newest first as today; "Show 100 more" adds more.
  // A new series shows the first 100 again.
  let shown = ROW_STEP;
  let seen: CpiPoint[] | null = null;
  $: if (reversedPoints !== seen) {
    seen = reversedPoints;
    shown = ROW_STEP;
  }
  $: visiblePoints = windowRows(reversedPoints, shown);

  // Title / subtitle / Y-axis label derived from selected series
  $: pageTitle = data.selectedSeries
    ? `${data.selectedSeries.indexType.replace("_", "-")} — ${
        data.selectedSeries.identifier
      }`
    : "CPI Index";
  $: pageSubtitle =
    data.selectedSeries?.description ?? "Select a CPI series to display.";
  $: yAxisLabel = data.selectedSeries
    ? `${data.selectedSeries.indexType.replace("_", "-")} Level`
    : "Index Level";

  $: spec = cpiSpec(data.cpiData, yAxisLabel);
  $: key = keyFor(spec);

  // HTML range buttons above the chart, replacing the Plotly
  // rangeselector, as on the prices page. The default window is All, as
  // before: the spec autoranges over every observation.
  let chart: PlotlyChart;
  let activeRange: CpiRangeLabel = "All";

  async function setRange(label: CpiRangeLabel) {
    activeRange = label;
    if (!chart) return;
    const window = cpiWindow(
      data.cpiData.map((p) => p.date),
      label
    );
    if (window === null) {
      await chart.relayout({ "xaxis.autorange": true });
    } else {
      await chart.relayout({
        "xaxis.range[0]": window[0],
        "xaxis.range[1]": window[1],
      });
    }
  }
</script>

<ProPageHeader group="Rates" title={pageTitle} lede={pageSubtitle} />

<section
  class="pro-card pro-card--pad pro-choices"
  aria-label="Choices"
  data-testid="choices-card"
>
  <div class="pro-field series-field">
    <label for="series-select">Series</label>
    <select
      id="series-select"
      class="series-select"
      value={selectedId}
      on:change={onSeriesChange}
      disabled={data.allSeries.length === 0}
    >
      {#if data.allSeries.length === 0}
        <option value="">No CPI series available</option>
      {:else}
        {#each data.allSeries as series}
          <option value={series.identifier}>
            {series.identifier} — {series.description} ({series.indexType.replace(
              "_",
              "-"
            )})
          </option>
        {/each}
      {/if}
    </select>
  </div>
</section>

{#if data.error}
  <div class="notice">{data.error}</div>
{/if}

{#if cpiPoints.length === 0}
  <div class="empty-state">No CPI data available for the selected series.</div>
{:else}
  <ProCard
    title={yAxisLabel}
    count="monthly"
    headingId="cpi-chart-title"
    scroll={false}
  >
    <div class="pro-chart-tools">
      <div class="pro-seg" role="group" aria-label="Chart range">
        {#each CPI_RANGES as r}
          <button
            type="button"
            aria-pressed={r.label === activeRange}
            on:click={() => setRange(r.label)}>{r.label}</button
          >
        {/each}
      </div>
    </div>
    <ChartKey items={key} />
    <div class="pro-chart cpi-chart">
      <PlotlyChart
        {spec}
        label="{yAxisLabel}, monthly"
        testid="cpi-plot"
        bind:this={chart}
      />
    </div>
  </ProCard>

  <ProCard
    title="Monthly Data"
    count="{countText(
      reversedPoints.length,
      'observation',
      'observations'
    )} · {yAxisLabel}, monthly"
    headingId="cpi-table-title"
    showFooter={shown < reversedPoints.length}
  >
    <table
      class="pro-table"
      style:min-width="400px"
      aria-label="Monthly CPI data"
    >
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col" class="num">{yAxisLabel}</th>
          <th scope="col" class="num">Month-over-Month (%)</th>
        </tr>
      </thead>
      <tbody>
        {#each visiblePoints as point}
          <tr>
            <td>{point.date}</td>
            <td class="value-cell num">{point.value.toFixed(3)}</td>
            <td
              class="change-cell num"
              class:positive={point.mom !== null && point.mom > 0}
              class:negative={point.mom !== null && point.mom < 0}
            >
              {#if point.mom !== null}
                {point.mom > 0 ? "+" : ""}{point.mom.toFixed(3)}%
              {:else}
                —
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
    <svelte:fragment slot="footer">
      {#if shown < reversedPoints.length}
        <ShowMore
          {shown}
          total={reversedPoints.length}
          on:more={() => (shown = showMore(shown, reversedPoints.length))}
        />
      {/if}
    </svelte:fragment>
  </ProCard>
{/if}

<style lang="scss">
  // US-521: fill, border, height and text come from ft-form.css; only
  // page-local layout stays here.
  .series-field {
    flex: 1 1 280px;
  }

  .series-select {
    width: 100%;
    max-width: 600px;
    cursor: pointer;

    &:disabled {
      cursor: not-allowed;
      opacity: 0.5;
    }
  }

  .notice {
    background-color: #fff8e6;
    border: 1px solid #e8c46a;
    color: #6b4a00;
    border-radius: 8px;
    padding: 8px 16px;
    font-size: 0.8rem;
    margin-bottom: 24px;
  }

  .empty-state {
    color: var(--muted);
    padding: 40px 0;
    font-size: 1rem;
  }

  .value-cell {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .change-cell {
    font-variant-numeric: tabular-nums;

    &.positive {
      color: var(--gain);
    }
    &.negative {
      color: var(--error);
    }
  }
</style>
