<!-- /free/btc-vs-spy (US-373): Bitcoin's and the S&P 500's cumulative price
     return, inside the Free data explorer shell (../+layout.svelte). The
     server load (./+page.server.ts) reads BTCUSD's and SPY's closes through
     the broker and aligns them on the dates both have; the range and scale
     buttons only recompute from that one payload, with no request. -->
<script lang="ts">
  import PlotlyChart from "../../../components/free/PlotlyChart.svelte";
  import ReturnHistogram from "../../../components/free/btc/ReturnHistogram.svelte";
  import { BTC_COLOR, SPY_COLOR, cumulativeSpec } from "$lib/free/charts";
  import { dateLabel } from "$lib/free/etf";
  import {
    BTC_LEGEND,
    BTC_VS_SPY_METHOD,
    BTC_VS_SPY_RANGES,
    BTC_VS_SPY_SCALES,
    DEFAULT_RANGE,
    SPY_FOOTNOTE,
    SPY_LEGEND,
    defaultScale,
    rebaseReturns,
    summaryLine,
    type AlignedClose,
    type BtcVsSpyPageData,
    type BtcVsSpyRange,
    type BtcVsSpyScale,
  } from "$lib/free/btcVsSpy";

  export let data: BtcVsSpyPageData;

  let range: BtcVsSpyRange = DEFAULT_RANGE;
  let scale: BtcVsSpyScale = defaultScale(DEFAULT_RANGE);

  /** A new range opens on its own default scale. */
  function chooseRange(next: BtcVsSpyRange): void {
    range = next;
    scale = defaultScale(next);
  }

  $: aligned = data.ok
    ? data.data.rows.map(
        ([date, btc, spy]): AlignedClose => ({ date, btc, spy })
      )
    : [];
  $: section = data.ok ? rebaseReturns(aligned, range, data.data.asOf) : data;
  $: points = section.ok ? section.data : [];
  $: spec = points.length ? cumulativeSpec(points, scale) : null;
  $: first = points.length ? points[0].date : "";
  $: last = points.length ? points[points.length - 1].date : "";
  $: label = points.length
    ? `${BTC_LEGEND} and ${SPY_LEGEND}, ${range}, ${scale} scale: ${dateLabel(
        first
      )} to ${dateLabel(last)}. ${summaryLine(points, range)}`
    : "";
</script>

<svelte:head>
  <title>Bitcoin vs the S&P 500 · Free data explorer · Fintekkers</title>
</svelte:head>

<!-- 1. Narrative, the controls and the summary line -->
<article class="card narrative" aria-labelledby="btc-title">
  <h2 id="btc-title" class="section-title">Bitcoin vs the S&P 500</h2>
  <p>
    How has Bitcoin done against the stock market? Both lines show cumulative
    price return from the first US business day of the chosen range: BTCUSD
    (Bitcoin in US dollars) and SPY (the SPDR S&P 500 ETF Trust). Only US
    business days are plotted.
  </p>

  {#if !data.ok}
    <p class="status" data-testid="btc-vs-spy-status">{data.message}</p>
  {:else}
    <div class="controls">
      <div class="group" role="group" aria-label="Range">
        {#each BTC_VS_SPY_RANGES as r}
          <button
            type="button"
            class="toggle"
            aria-pressed={r === range}
            on:click={() => chooseRange(r)}>{r}</button
          >
        {/each}
      </div>
      <div class="group" role="group" aria-label="Scale">
        {#each BTC_VS_SPY_SCALES as s (s.id)}
          <button
            type="button"
            class="toggle"
            aria-pressed={s.id === scale}
            on:click={() => (scale = s.id)}>{s.label}</button
          >
        {/each}
      </div>
    </div>

    {#if !section.ok}
      <p class="status" data-testid="btc-vs-spy-status">{section.message}</p>
    {:else if points.length}
      <p class="summary" data-testid="btc-vs-spy-summary">
        {summaryLine(points, range)}
      </p>
    {/if}
  {/if}
</article>

<!-- 2. The chart, its legend and the SPY footnote -->
{#if spec}
  <section aria-labelledby="btc-chart-title" class="card block">
    <h2 id="btc-chart-title" class="panel-title">
      Cumulative price return, {range}
    </h2>
    <ul class="legend" aria-label="Legend">
      <li>
        <span class="swatch" style="background: {BTC_COLOR}" />{BTC_LEGEND}
      </li>
      <li>
        <span class="swatch" style="background: {SPY_COLOR}" />{SPY_LEGEND}
      </li>
    </ul>
    <PlotlyChart {spec} {label} testid="btc-vs-spy-chart" />
    <p class="caption">
      US business days, {dateLabel(first)} to {dateLabel(last)}.
    </p>
    <p class="caption" data-testid="btc-vs-spy-footnote">
      {SPY_FOOTNOTE.text}
      <a href={SPY_FOOTNOTE.href}>{SPY_FOOTNOTE.linkLabel}</a>.
    </p>
  </section>
{/if}

<!-- 3. US-374: buy-to-today return histogram, from the same payload and
     (US-379) over the same range as the chart -->
<ReturnHistogram {data} {range} />

<!-- 4. Method note -->
<section aria-labelledby="btc-note-title" class="card block">
  <h2 id="btc-note-title" class="panel-title">Method</h2>
  <div class="note" data-testid="btc-vs-spy-note">
    {#each BTC_VS_SPY_METHOD as paragraph}
      <p>{paragraph}</p>
    {/each}
  </div>
</section>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
    overflow-wrap: anywhere;
  }
  .narrative {
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .narrative p {
    margin: 0;
    max-width: 72ch;
    font-size: 17px;
    line-height: 1.65;
    color: #33404f;
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 56px;
    padding: 8px 14px;
    border: 0;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    cursor: pointer;
  }
  .toggle:last-child {
    border-right: 0;
  }
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .narrative .summary {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .narrative .status {
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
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
    width: 16px;
    height: 3px;
    border-radius: 2px;
  }
  .caption {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .caption a {
    color: var(--accent);
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
</style>
