<script lang="ts">
  import { onMount } from "svelte";
  import {
    PRO_PLOT,
    PRO_RANGE_SELECTOR,
    proPlotLayout,
  } from "$lib/styles/plotTheme";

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

  let chartEl: HTMLDivElement;

  // Identifier changes navigate the page (window.location.href in onSeriesChange),
  // so onMount fires fresh per visit. No reactive re-render needed.
  onMount(async () => {
    if (data.cpiData.length === 0 || !chartEl) return;
    // Source text asserted by src/tests/cpi-index-display.test.ts.
    // prettier-ignore
    const Plotly: any =
      ((await import('plotly.js-dist')) as any).default ??
      (await import('plotly.js-dist'));
    const trace = {
      x: data.cpiData.map((d) => d.date),
      y: data.cpiData.map((d) => d.value),
      mode: "lines",
      line: { color: PRO_PLOT.line, width: 1.5 },
      hovertemplate: "%{x}<br>%{y:.3f}<extra></extra>",
      name: data.selectedSeries?.identifier ?? "",
    };
    const layout = proPlotLayout({
      margin: { t: 30, r: 20, b: 50, l: 60 },
      // Source text asserted by src/tests/cpi-index-display.test.ts.
      // prettier-ignore
      hovermode: 'x unified',
      xaxis: {
        gridcolor: PRO_PLOT.grid,
        rangeslider: {
          visible: true,
          bgcolor: PRO_PLOT.grid,
          thickness: 0.05,
        },
        rangeselector: {
          buttons: [
            { count: 1, label: "1Y", step: "year", stepmode: "backward" },
            { count: 5, label: "5Y", step: "year", stepmode: "backward" },
            { count: 10, label: "10Y", step: "year", stepmode: "backward" },
            { count: 25, label: "25Y", step: "year", stepmode: "backward" },
            { step: "all", label: "All" },
          ],
          ...PRO_RANGE_SELECTOR,
          x: 0,
          y: 1.15,
        },
      },
      yaxis: {
        gridcolor: PRO_PLOT.grid,
        title: { text: yAxisLabel },
      },
    });
    Plotly.newPlot(chartEl, [trace], layout, {
      responsive: true,
      displayModeBar: false,
    });
  });
</script>

<div class="portfolio_container px-10 py-7">
  <h1 class="page-title">{pageTitle}</h1>
  <p class="page-subtitle">{pageSubtitle}</p>

  <div class="series-selector-row">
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

  {#if data.error}
    <div class="notice">{data.error}</div>
  {/if}

  {#if cpiPoints.length === 0}
    <div class="empty-state">
      No CPI data available for the selected series.
    </div>
  {:else}
    <div class="chart-box">
      <div bind:this={chartEl} class="cpi-chart" />
    </div>

    <div class="table-section">
      <h2 class="section-title">Monthly Data</h2>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th class="num">{yAxisLabel}</th>
              <th class="num">Month-over-Month (%)</th>
            </tr>
          </thead>
          <tbody>
            {#each reversedPoints as point}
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
      </div>
    </div>
  {/if}
</div>

<style lang="scss">
  @import "../../../../styles/variables";

  .page-title {
    font-size: 2rem;
    font-weight: 800;
    margin-bottom: 4px;
    overflow-wrap: anywhere;
  }

  .page-subtitle {
    font-size: 0.85rem;
    color: $ltgrey;
    margin-bottom: 20px;
    overflow-wrap: anywhere;
  }

  .series-selector-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 16px;

    label {
      font-size: 0.85rem;
      color: $ltgrey;
    }
  }

  // US-521: fill, border, height and text come from ft-form.css; only
  // page-local layout stays here.
  .series-select {
    flex: 1;
    min-width: 0;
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
    margin-bottom: 16px;
  }

  .empty-state {
    color: $ltgrey;
    padding: 40px 0;
    font-size: 1rem;
  }

  .chart-box {
    background-color: #ffffff;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    padding: 20px;
    margin-bottom: 24px;
  }

  .cpi-chart {
    width: 100%;
    min-height: 420px; // chart + range slider + range selector
  }

  .section-title {
    font-size: 1.1rem;
    font-weight: 700;
    margin-bottom: 12px;
  }

  // US-523: the 400px table scrolls sideways inside this box on a
  // phone, never the page.
  .table-scroll {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    min-width: 400px;
  }

  // US-521: the table look comes from _pro.scss; only page-local extras
  // stay here.
  th {
    position: sticky;
    top: 0;
    z-index: 1;
  }

  td {
    font-size: 0.85rem;
    color: $white;
  }

  tr:hover {
    cursor: default;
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
