<!-- /free/btc-vs-spy (US-373): Bitcoin's and the S&P 500's cumulative price
     return, inside the Free data explorer shell (../+layout.svelte). The
     server load (./+page.server.ts) reads BTCUSD's and SPY's closes through
     the broker and aligns them on the dates both have; the range and scale
     buttons only recompute from that one payload, with no request.
     US-382: a two-handle slider and From/To fields pick any custom window,
     kept in ?from=&to= (written with history.replaceState, so no load runs);
     the presets set the same window and clear those params. -->
<script lang="ts">
  import { page } from "$app/stores";
  import PlotlyChart from "../../../components/free/PlotlyChart.svelte";
  import DateRangeSlider from "../../../components/free/btc/DateRangeSlider.svelte";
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
    matchingPreset,
    parseWindow,
    presetWindow,
    rebaseReturns,
    summaryLine,
    windowIndices,
    windowLabel,
    type AlignedClose,
    type BtcVsSpyPageData,
    type BtcVsSpyRange,
    type BtcVsSpyScale,
    type DateWindow,
  } from "$lib/free/btcVsSpy";

  export let data: BtcVsSpyPageData;

  const toAligned = (rows: [string, number, number][]) =>
    rows.map(([date, btc, spy]): AlignedClose => ({ date, btc, spy }));

  // A shared link's ?from=&to= is read once, here, so the server render
  // shows the same window. A bad one opens the default view, with a note.
  const asOf = data.ok ? data.data.asOf : "";
  const loaded = data.ok ? toAligned(data.data.rows) : [];
  const linked = parseWindow(
    $page.url.searchParams.get("from"),
    $page.url.searchParams.get("to"),
    loaded.map((p) => p.date)
  );
  let linkNote =
    data.ok &&
    !linked &&
    ($page.url.searchParams.has("from") || $page.url.searchParams.has("to"));

  // An unavailable load has no window: nothing below reads it.
  let dateWindow: DateWindow =
    linked ??
    (data.ok ? presetWindow(asOf, DEFAULT_RANGE) : { from: "", to: "" });
  let scale: BtcVsSpyScale = data.ok ? scaleFor(dateWindow, loaded) : "log";
  let fieldError = "";

  /** A window's default scale: its preset's when it is one. */
  function scaleFor(w: DateWindow, points: AlignedClose[]): BtcVsSpyScale {
    const p = matchingPreset(w, points, asOf);
    return defaultScale(p ? presetWindow(asOf, p) : w);
  }

  /** A new window opens on its own default scale. */
  function setWindow(next: DateWindow): void {
    dateWindow = next;
    scale = scaleFor(next, aligned);
    fieldError = "";
  }

  /** Rewrites ?from=&to= in place: no navigation, so no load request. */
  function writeUrl(w: DateWindow | null): void {
    const url = new URL(window.location.href);
    if (w) {
      url.searchParams.set("from", w.from);
      url.searchParams.set("to", w.to);
    } else if (url.searchParams.has("from") || url.searchParams.has("to")) {
      url.searchParams.delete("from");
      url.searchParams.delete("to");
    } else {
      return;
    }
    // Keep history.state: SvelteKit's router keeps its index there.
    window.history.replaceState(window.history.state, "", url);
  }

  /** A preset is its window; it clears any custom range from the URL. */
  function choosePreset(r: BtcVsSpyRange): void {
    setWindow(presetWindow(asOf, r));
    writeUrl(null);
  }

  function chooseCustom(w: DateWindow): void {
    setWindow(w);
    writeUrl(w);
  }

  function onSlide(e: CustomEvent<{ fromIndex: number; toIndex: number }>) {
    chooseCustom({
      from: dates[e.detail.fromIndex],
      to: dates[e.detail.toIndex],
    });
  }

  /** A typed From/To: kept to the history's bounds, applied only when it
   * makes a window; otherwise the field says why and nothing changes. */
  function onField(which: "from" | "to", e: Event): void {
    const value = (e.currentTarget as HTMLInputElement).value;
    const clamp = (d: string) =>
      d < dates[0] ? dates[0] : d > dates[last] ? dates[last] : d;
    const from = which === "from" ? value : dates[fromIndex];
    const to = which === "to" ? value : dates[toIndex];
    if (!from || !to) return;
    if (from >= to) {
      fieldError = `To must be after From. Pick a To date after ${dateLabel(
        from
      )}.`;
      return;
    }
    const w = parseWindow(clamp(from), clamp(to), dates);
    if (!w) {
      fieldError = "Pick a range with at least 2 US business days.";
      return;
    }
    chooseCustom(w);
  }

  $: aligned = data.ok ? toAligned(data.data.rows) : [];
  $: dates = aligned.map((p) => p.date);
  $: last = dates.length - 1;
  $: [fromIndex, toIndex] =
    dates.length >= 2 ? windowIndices(dates, dateWindow) : [0, 0];
  $: preset = data.ok ? matchingPreset(dateWindow, aligned, asOf) : null;
  $: name = data.ok ? windowLabel(dateWindow, preset) : "";
  $: section = data.ok ? rebaseReturns(aligned, dateWindow) : data;
  $: points = section.ok ? section.data : [];
  $: spec = points.length ? cumulativeSpec(points, scale) : null;
  $: first = points.length ? points[0].date : "";
  $: lastDate = points.length ? points[points.length - 1].date : "";
  $: label = points.length
    ? `${BTC_LEGEND} and ${SPY_LEGEND}, ${name}, ${scale} scale: ${dateLabel(
        first
      )} to ${dateLabel(lastDate)}. ${summaryLine(points, name)}`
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
    {#if linkNote}
      <div class="link-note" role="status" data-testid="btc-link-note">
        <p>
          That link's dates couldn't be used, so this shows the default {DEFAULT_RANGE}
          range.
        </p>
        <button
          type="button"
          aria-label="Dismiss"
          on:click={() => (linkNote = false)}>×</button
        >
      </div>
    {/if}
    <div class="controls">
      <div class="presets">
        <div class="group" role="group" aria-label="Range">
          {#each BTC_VS_SPY_RANGES as r}
            <button
              type="button"
              class="toggle"
              aria-pressed={r === preset}
              on:click={() => choosePreset(r)}>{r}</button
            >
          {/each}
        </div>
        {#if !preset}
          <span class="chip" data-testid="btc-custom-chip">Custom</span>
        {/if}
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
      {#if dates.length >= 2}
        <div class="fields">
          <div class="dates">
            <label>
              From
              <input
                type="date"
                min={dates[0]}
                max={dates[last]}
                value={dates[fromIndex]}
                aria-invalid={fieldError ? "true" : undefined}
                aria-describedby={fieldError ? "btc-field-error" : undefined}
                on:change={(e) => onField("from", e)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                min={dates[0]}
                max={dates[last]}
                value={dates[toIndex]}
                aria-invalid={fieldError ? "true" : undefined}
                aria-describedby={fieldError ? "btc-field-error" : undefined}
                on:change={(e) => onField("to", e)}
              />
            </label>
          </div>
          <p class="field-error" id="btc-field-error" aria-live="polite">
            {fieldError}
          </p>
        </div>
      {/if}
    </div>
    {#if dates.length >= 2}
      <DateRangeSlider {dates} {fromIndex} {toIndex} on:change={onSlide} />
    {/if}

    {#if !section.ok}
      <p class="status" data-testid="btc-vs-spy-status">{section.message}</p>
    {:else if points.length}
      <p class="summary" data-testid="btc-vs-spy-summary">
        {summaryLine(points, name)}
      </p>
    {/if}
  {/if}
</article>

<!-- 2. The chart, its legend and the SPY footnote -->
{#if spec}
  <section aria-labelledby="btc-chart-title" class="card block">
    <h2 id="btc-chart-title" class="panel-title">
      Cumulative price return, {name}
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
      US business days, {dateLabel(first)} to {dateLabel(lastDate)}.
    </p>
    <p class="caption" data-testid="btc-vs-spy-footnote">
      {SPY_FOOTNOTE.text}
      <a href={SPY_FOOTNOTE.href}>{SPY_FOOTNOTE.linkLabel}</a>.
    </p>
  </section>
{/if}

<!-- 3. US-374: buy-to-today return histogram, from the same payload and
     (US-379) over the same window as the chart -->
<ReturnHistogram {data} {dateWindow} label={name} />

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
    align-items: flex-start;
    gap: 12px 24px;
  }
  .presets {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
  }
  .chip {
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
    background: #f0f2f5;
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 2px 10px;
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .dates {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .dates label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--muted);
  }
  .dates input {
    min-width: 0;
    padding: 6px 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  .dates input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  .dates input[aria-invalid="true"] {
    border-color: #b42318;
  }
  .narrative .field-error {
    margin: 0;
    font-size: 13px;
    line-height: 1.4;
    color: #b42318;
    overflow-wrap: anywhere;
  }
  .narrative .field-error:empty {
    display: none;
  }
  .link-note {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    padding: 8px 10px 8px 12px;
    border: 1px solid #fcd34d;
    border-radius: 8px;
    background: #fffbeb;
  }
  .narrative .link-note p {
    flex: 1;
    font-size: 14px;
    line-height: 1.5;
    color: var(--ink);
  }
  .link-note button {
    padding: 0 4px;
    border: 0;
    border-radius: 4px;
    background: none;
    font-size: 18px;
    line-height: 1.2;
    color: var(--ink);
    cursor: pointer;
  }
  .link-note button:focus-visible {
    outline: 2px solid var(--accent);
  }
  /* 375 px: presets fill the row, From/To sit side by side. */
  @media (max-width: 640px) {
    .controls,
    .presets,
    .fields {
      width: 100%;
    }
    .presets .group {
      flex: 1;
    }
    .presets .toggle {
      flex: 1;
      min-width: 0;
    }
    .dates {
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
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
