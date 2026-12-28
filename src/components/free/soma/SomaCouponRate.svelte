<!-- US-505: the SOMA average coupon, the one chart card on
     /free/soma-coupon (moved from /free/soma's What the Fed's notes pay,
     US-500). The face-weighted average coupon on the Fed's Treasury
     notes, bonds and inflation-protected securities since January 2019,
     against the funds target's upper bound and all US government debt.
     The server load streams it from its own search: `coupon` is null
     while it loads. On a narrow plot the lines' end labels keep the
     value only, and the key under the chart names them. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_COUPON_EFFR_COLOR,
    SOMA_COUPON_FED_COLOR,
    SOMA_COUPON_GOVDEBT_COLOR,
    SOMA_COUPON_NARROW_PX,
    somaCouponSpec,
  } from "$lib/free/charts";
  import {
    SOMA_COUPON_LINE_NAMES,
    SOMA_COUPON_NOTE,
    SOMA_COUPON_SCOPE,
    SOMA_COUPON_SOURCES,
    monthLabel,
    somaCouponLeftOut,
    somaTrillions,
    weekLabel,
    type Section,
    type SomaCouponView,
  } from "$lib/free/soma";

  export let coupon: Section<SomaCouponView> | null;
  export let asOfLabel: string;

  let plotWidth: number | undefined = undefined;

  $: view = coupon && coupon.ok ? coupon.data : null;
  $: spec = view ? somaCouponSpec(view, plotWidth) : null;
  $: narrow = plotWidth !== undefined && plotWidth < SOMA_COUPON_NARROW_PX;
  $: latest = view ? view.fed[view.fed.length - 1] : null;
  $: keyEntries = view
    ? [
        { name: SOMA_COUPON_LINE_NAMES.fed, color: SOMA_COUPON_FED_COLOR },
        ...(view.effr.length
          ? [
              {
                name: SOMA_COUPON_LINE_NAMES.effr,
                color: SOMA_COUPON_EFFR_COLOR,
              },
            ]
          : []),
        ...(view.govDebt.length
          ? [
              {
                name: SOMA_COUPON_LINE_NAMES.govDebt,
                color: SOMA_COUPON_GOVDEBT_COLOR,
              },
            ]
          : []),
      ]
    : [];
  $: label =
    view && latest
      ? `What the Fed's Treasury debt pays, January 2019 to ${asOfLabel}: ` +
        `SOMA Treasury debt from ${view.fed[0].pct.toFixed(2)}% to ` +
        `${latest.pct.toFixed(2)}%, lowest ${view.low.pct.toFixed(2)}% on ` +
        `${weekLabel(view.low.date)}` +
        (view.effr.length
          ? `; ${SOMA_COUPON_LINE_NAMES.effr} ends ` +
            `${view.effr[view.effr.length - 1].pct.toFixed(2)}%`
          : "") +
        (view.govDebt.length
          ? `; ${SOMA_COUPON_LINE_NAMES.govDebt} ends ` +
            `${view.govDebt[view.govDebt.length - 1].pct.toFixed(2)}%`
          : "")
      : "";
</script>

<section aria-labelledby="coupon-title" class="coupon">
  <h2 id="coupon-title" class="panel-title">
    What the Fed's Treasury debt pays
  </h2>
  {#if !coupon}
    <p class="status">Loading the SOMA average coupon for {asOfLabel}…</p>
  {:else if !coupon.ok}
    <p class="status">{coupon.message}</p>
  {:else if view && spec && latest}
    <div class="headline-grid">
      <div class="headline">
        <span class="figure">{latest.pct.toFixed(2)}%</span>
        <p>average coupon on SOMA Treasury debt</p>
      </div>
      <div class="headline">
        <span class="figure">{view.risingMonths}</span>
        <p>months in a row the average has risen</p>
      </div>
      <div class="headline">
        <span class="figure">{view.low.pct.toFixed(2)}%</span>
        <p>lowest month, {monthLabel(view.low.date)}</p>
      </div>
      <div class="headline">
        <span class="figure">{somaTrillions(view.faceNow)}</span>
        <p>of SOMA Treasury debt counted</p>
      </div>
    </div>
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
    <p class="caption">{somaCouponLeftOut(view.leftOut)}</p>
    <p class="caption">{SOMA_COUPON_SCOPE}</p>
    <p class="caption">{SOMA_COUPON_NOTE}</p>
    <p class="caption sources-title">Where each line comes from:</p>
    <ul class="sources">
      {#each SOMA_COUPON_SOURCES as source}
        <li><a href={source.href}>{source.line}</a>: {source.text}.</li>
      {/each}
    </ul>
  {/if}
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
