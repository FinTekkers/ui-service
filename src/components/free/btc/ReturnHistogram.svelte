<!-- /free/btc-vs-spy (US-374): "If you had bought on any day", a histogram
     of buy-to-today returns for SPY and BTCUSD, drawn by Plotly
     (PlotlyChart, US-337) on shared log-spaced buckets with losses shaded.
     It reads only the aligned rows US-373's server load sends, over the
     page's selected range (US-379), preset or custom (US-382): the chart's
     window, so an unavailable
     load or range shows the same message as the chart above. No return
     maths here: see $lib/free/returns. US-396: `data` is the page basis's
     section; `basis` names it in the title, chart label and caption. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    BEAR_FILL,
    BTC_COLOR,
    SPY_COLOR,
    histogramSpec,
  } from "$lib/free/charts";
  import { dateLabel } from "$lib/free/etf";
  import {
    BTC_TICKER,
    SPY_TICKER,
    returnLabel,
    type AlignedClose,
    type BtcVsSpyPageData,
    type DateWindow,
  } from "$lib/free/btcVsSpy";
  import {
    DOWN_TODAY,
    HISTOGRAM_TITLE,
    buyToTodayReturns,
    histogramBuckets,
    histogramCaption,
    histogramIntro,
    returnSummary,
  } from "$lib/free/returns";
  import { basisLabel, type PriceBasis } from "$lib/free/basis";

  export let data: BtcVsSpyPageData;
  /** The page's selected window: the histogram counts the chart's days. */
  export let dateWindow: DateWindow;
  /** The window's name, windowLabel: "3Y", or its dates when custom. */
  export let label: string;
  export let basis: PriceBasis;

  $: aligned = data.ok
    ? data.data.rows.map(
        ([date, btc, spy]): AlignedClose => ({ date, btc, spy })
      )
    : [];
  $: result = data.ok ? buyToTodayReturns(aligned, dateWindow) : data;
  $: readings = result.ok ? result.data : null;
  $: hist = readings ? histogramBuckets(readings) : null;
  $: spec = hist ? histogramSpec(hist) : null;
  $: panels = readings
    ? [
        {
          ticker: SPY_TICKER,
          color: SPY_COLOR,
          s: returnSummary(readings.spy),
        },
        {
          ticker: BTC_TICKER,
          color: BTC_COLOR,
          s: returnSummary(readings.btc),
        },
      ]
    : [];
  $: chartLabel =
    readings && hist
      ? `Buy-to-today returns (${basisLabel(
          basis
        )}) of ${SPY_TICKER} and ${BTC_TICKER}: ${
          readings.dates.length
        } US business days in the ${label} range, ${dateLabel(
          readings.dates[0]
        )} to ${dateLabel(readings.latest)}, counted in ${
          hist.edges.length - 1
        } buckets.`
      : "";

  const share = (n: number, of: number) => `${Math.round((n / of) * 100)}%`;
</script>

<section
  aria-labelledby="btc-hist-title"
  class="panel"
  data-testid="btc-hist-card"
>
  <h2 id="btc-hist-title" class="panel-title">
    {HISTOGRAM_TITLE}
    <span class="basis" data-testid="btc-hist-basis">— {basisLabel(basis)}</span
    >
  </h2>
  <p class="intro">{histogramIntro(label)}</p>
  {#if !result.ok}
    <p class="status" data-testid="btc-hist-unavailable">{result.message}</p>
  {:else if readings && spec}
    <ul class="legend" aria-label="Histogram legend">
      <li>
        <span class="swatch" style="background: {SPY_COLOR}" />{SPY_TICKER}
      </li>
      <li>
        <span class="swatch" style="background: {BTC_COLOR}" />{BTC_TICKER}
      </li>
      <li>
        <span
          class="swatch shade"
          style="background: {BEAR_FILL}"
        />{DOWN_TODAY}
      </li>
    </ul>
    <PlotlyChart {spec} label={chartLabel} testid="btc-spy-hist-plot" />
    <p class="caption" data-testid="btc-hist-caption">
      {histogramCaption(dateLabel(readings.latest), label)} Basis: {basisLabel(
        basis
      )}.
    </p>

    <ul class="cards">
      {#each panels as { ticker, color, s } (ticker)}
        {#if s}
          <li class="stat" data-testid="btc-hist-summary-{ticker}">
            <h3 class="stat-title">
              <span class="swatch" style="background: {color}" />{ticker}
            </h3>
            <dl>
              <div>
                <dt>Buy days down today</dt>
                <dd>{s.down} of {s.count} ({share(s.down, s.count)})</dd>
              </div>
              <div>
                <dt>Median</dt>
                <dd>{returnLabel(s.median)}</dd>
              </div>
              <div>
                <dt>Range</dt>
                <dd>{returnLabel(s.min)} to {returnLabel(s.max)}</dd>
              </div>
            </dl>
          </li>
        {/if}
      {/each}
    </ul>
  {/if}
</section>

<style>
  /* US-396: the basis shown, after the title, as the design canvas has it */
  .basis {
    color: var(--accent);
  }
  .panel {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
    overflow-wrap: anywhere;
  }
  .intro {
    margin: 0;
    max-width: 72ch;
    font-size: 15px;
    line-height: 1.6;
    color: #33404f;
  }
  .status,
  .caption {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .status {
    font-family: var(--mono);
  }
  .legend {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--ink);
  }
  .legend li {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    border-radius: 2px;
    flex: none;
  }
  .swatch.shade {
    border: 1px solid var(--line);
  }
  .cards {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 12px;
  }
  .stat {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 14px 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .stat-title {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-weight: 600;
    font-size: 15px;
    color: var(--ink);
  }
  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  dl div {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 12px;
  }
  dt {
    font-size: 13px;
    color: var(--muted);
  }
  dd {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
</style>
