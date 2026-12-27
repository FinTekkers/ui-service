<!-- US-500: What the Fed's notes pay, below Maturity mix over time on
     /free/soma. The face-weighted average coupon on the Fed's Treasury
     notes since January 2019, against the funds target's upper bound and
     all Treasury notes. The server load streams it from its own search:
     `notes` is null while it loads. On a narrow plot the lines' end
     labels keep the value only, and the key under the chart names them. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_NOTES_EFFR_COLOR,
    SOMA_NOTES_FED_COLOR,
    SOMA_NOTES_FISCAL_COLOR,
    SOMA_NOTES_NARROW_PX,
    somaNotesSpec,
  } from "$lib/free/charts";
  import {
    SOMA_NOTES_LINE_NAMES,
    SOMA_NOTES_NOTE,
    SOMA_NOTES_SOURCES,
    somaTrillions,
    weekLabel,
    type Section,
    type SomaNotesView,
  } from "$lib/free/soma";

  export let notes: Section<SomaNotesView> | null;
  export let asOfLabel: string;

  let plotWidth: number | undefined = undefined;

  $: view = notes && notes.ok ? notes.data : null;
  $: spec = view ? somaNotesSpec(view, plotWidth) : null;
  $: narrow = plotWidth !== undefined && plotWidth < SOMA_NOTES_NARROW_PX;
  $: latest = view ? view.fed[view.fed.length - 1] : null;
  $: peakLine =
    view && !view.peakIsNow
      ? `of notes held now, down from ${somaTrillions(view.peak.face)} in ${
          view.peak.month
        }`
      : "of notes held now, the most held";
  $: keyEntries = view
    ? [
        { name: SOMA_NOTES_LINE_NAMES.fed, color: SOMA_NOTES_FED_COLOR },
        ...(view.effr.length
          ? [{ name: SOMA_NOTES_LINE_NAMES.effr, color: SOMA_NOTES_EFFR_COLOR }]
          : []),
        ...(view.fiscal.length
          ? [
              {
                name: SOMA_NOTES_LINE_NAMES.fiscal,
                color: SOMA_NOTES_FISCAL_COLOR,
              },
            ]
          : []),
      ]
    : [];
  $: label =
    view && latest
      ? `What the Fed's notes pay, January 2019 to ${asOfLabel}: ` +
        `the Fed's notes from ${view.fed[0].pct.toFixed(2)}% to ` +
        `${latest.pct.toFixed(2)}%, lowest ${view.low.pct.toFixed(2)}% on ` +
        `${weekLabel(view.low.date)}` +
        (view.effr.length
          ? `; ${SOMA_NOTES_LINE_NAMES.effr} ends ` +
            `${view.effr[view.effr.length - 1].pct.toFixed(2)}%`
          : "") +
        (view.fiscal.length
          ? `; ${SOMA_NOTES_LINE_NAMES.fiscal} ends ` +
            `${view.fiscal[view.fiscal.length - 1].pct.toFixed(2)}%`
          : "")
      : "";
</script>

<section aria-labelledby="notes-title" class="notes">
  <h2 id="notes-title" class="panel-title">What the Fed's notes pay</h2>
  {#if !notes}
    <p class="status">Loading the Fed's notes rate for {asOfLabel}…</p>
  {:else if !notes.ok}
    <p class="status">{notes.message}</p>
  {:else if view && spec && latest}
    <div class="headline-grid">
      <div class="headline">
        <span class="figure">{view.risingMonths}</span>
        <p>months in a row the Fed's average has risen</p>
      </div>
      <div class="headline">
        <span class="figure">{somaTrillions(view.faceNow)}</span>
        <p>{peakLine}</p>
      </div>
    </div>
    <PlotlyChart
      {spec}
      {label}
      testid="notes-plot"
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
    <p class="caption">
      {SOMA_NOTES_NOTE} Sources:{" "}
      {#each SOMA_NOTES_SOURCES as source, i}
        {#if i > 0}{" · "}{/if}<a href={source.href}>{source.name}</a>
      {/each}.
    </p>
  {/if}
</section>

<style>
  .notes {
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
</style>
