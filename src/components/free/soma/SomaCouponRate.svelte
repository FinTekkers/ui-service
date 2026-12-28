<!-- US-507: the SOMA book yield, the one chart card on
     /free/treasury-book-yield (US-505's average coupon, swapped for the yield at
     the price paid). The face-weighted book yield on the Fed's Treasury
     bills, notes and bonds since January 2019, against the funds
     target's upper bound and Treasury marketable debt. The server load
     streams it from its own search: `bookYield` is null while it loads.
     On a narrow plot the lines' end labels keep the value only, and the
     key under the chart names them. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_BOOK_YIELD_EFFR_COLOR,
    SOMA_BOOK_YIELD_FED_COLOR,
    SOMA_BOOK_YIELD_MARKETABLE_COLOR,
    SOMA_BOOK_YIELD_NARROW_PX,
    somaBookYieldSpec,
  } from "$lib/free/charts";
  import {
    SOMA_BOOK_YIELD_LINE_NAMES,
    SOMA_BOOK_YIELD_SOURCES,
    bookYieldGapText,
    monthLabel,
    somaBookYieldCovered,
    somaBookYieldLeftOut,
    somaTrillions,
    weekLabel,
    type Section,
    type SomaBookYieldView,
  } from "$lib/free/soma";

  export let bookYield: Section<SomaBookYieldView> | null;
  export let asOfLabel: string;

  let plotWidth: number | undefined = undefined;

  $: view = bookYield && bookYield.ok ? bookYield.data : null;
  $: spec = view ? somaBookYieldSpec(view, plotWidth) : null;
  $: narrow = plotWidth !== undefined && plotWidth < SOMA_BOOK_YIELD_NARROW_PX;
  $: latest = view ? view.fed[view.fed.length - 1] : null;
  $: keyEntries = view
    ? [
        {
          name: SOMA_BOOK_YIELD_LINE_NAMES.fed,
          color: SOMA_BOOK_YIELD_FED_COLOR,
        },
        ...(view.effr.length
          ? [
              {
                name: SOMA_BOOK_YIELD_LINE_NAMES.effr,
                color: SOMA_BOOK_YIELD_EFFR_COLOR,
              },
            ]
          : []),
        ...(view.marketable.length
          ? [
              {
                name: SOMA_BOOK_YIELD_LINE_NAMES.marketable,
                color: SOMA_BOOK_YIELD_MARKETABLE_COLOR,
              },
            ]
          : []),
      ]
    : [];
  $: label =
    view && latest
      ? `The Fed's book yield and the Treasury's marketable rate, January 2019 to ${asOfLabel}: ` +
        `Fed's book yield from ${view.fed[0].pct.toFixed(2)}% to ` +
        `${latest.pct.toFixed(2)}%, lowest ${view.low.pct.toFixed(2)}% on ` +
        `${weekLabel(view.low.date)}` +
        (view.effr.length
          ? `; ${SOMA_BOOK_YIELD_LINE_NAMES.effr} ends ` +
            `${view.effr[view.effr.length - 1].pct.toFixed(2)}%`
          : "") +
        (view.marketableNow
          ? `; ${SOMA_BOOK_YIELD_LINE_NAMES.marketable} ends ` +
            `${view.marketableNow.pct.toFixed(2)}%`
          : "")
      : "";
</script>

<section aria-labelledby="coupon-title" class="coupon">
  <h2 id="coupon-title" class="panel-title">
    The Fed's book yield and the Treasury's marketable rate
  </h2>
  {#if !bookYield}
    <p class="status">Loading the SOMA book yield for {asOfLabel}…</p>
  {:else if !bookYield.ok}
    <p class="status">{bookYield.message}</p>
  {:else if view && spec && latest}
    <div class="headline-grid">
      <div class="headline">
        <span class="figure">{latest.pct.toFixed(2)}%</span>
        <p>average book yield on SOMA bills, notes and bonds</p>
      </div>
      {#if view.marketableNow}
        <div class="headline">
          <span class="figure">{view.marketableNow.pct.toFixed(2)}%</span>
          <p>
            Treasury marketable debt, {monthLabel(view.marketableNow.date)}
          </p>
        </div>
      {/if}
      <div class="headline">
        <span class="figure">{view.low.pct.toFixed(2)}%</span>
        <p>lowest month, {monthLabel(view.low.date)}</p>
      </div>
      <div class="headline">
        <span class="figure">{somaTrillions(view.faceNow)}</span>
        <p>
          of SOMA bills, notes and bonds counted, {view.coveredPctNow.toFixed(
            1
          )}% of face covered
        </p>
      </div>
    </div>
    {#if view.marketableNow}
      <p class="gap">
        {bookYieldGapText(
          latest.pct,
          view.marketableNow.pct,
          monthLabel(view.marketableNow.date)
        )}
      </p>
    {/if}
    <PlotlyChart
      {spec}
      {label}
      testid="coupon-plot"
      onPlotWidth={(w) => (plotWidth = w)}
    />
    {#if narrow}
      <ul class="legend">
        {#each keyEntries as entry}
          <li>
            <span class="swatch" style="background: {entry.color}" />
            {entry.name}
          </li>
        {/each}
      </ul>
    {/if}
    {#each view.missing as line}
      <p class="missing">{line}</p>
    {/each}
    <p class="caption">{somaBookYieldCovered(view.coveredPctNow)}</p>
    <p class="caption">{somaBookYieldLeftOut(view.leftOut)}</p>
  {/if}
  <p class="caption sources-title">Where each line comes from:</p>
  <ul class="sources">
    {#each SOMA_BOOK_YIELD_SOURCES as source}
      <li><a href={source.href}>{source.line}</a>: {source.text}.</li>
    {/each}
  </ul>
</section>

<style>
  .coupon {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .status,
  .caption,
  .gap,
  .missing {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .status {
    font-family: var(--mono);
    overflow-wrap: anywhere;
  }
  .headline-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 16px;
  }
  .headline {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .figure {
    font-family: var(--mono);
    font-size: 24px;
    font-weight: 500;
    color: var(--accent);
    overflow-wrap: anywhere;
  }
  .headline p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
  .legend {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    font-size: 14px;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .swatch {
    width: 12px;
    height: 12px;
    border-radius: 3px;
  }
  .caption a {
    color: var(--accent);
    text-decoration: underline;
  }
  .sources-title {
    margin-bottom: -8px;
  }
  .sources {
    margin: 0;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .sources a {
    color: var(--accent);
    text-decoration: underline;
  }
</style>
