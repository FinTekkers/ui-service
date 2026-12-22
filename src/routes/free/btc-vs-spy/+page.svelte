<!-- /free/btc-vs-spy (US-373): Bitcoin's and the S&P 500's cumulative price
     return, inside the Free data explorer shell (../+layout.svelte). The
     server load (./+page.server.ts) reads BTCUSD's and SPY's closes through
     the broker and aligns them on the dates both have; the range and scale
     buttons only recompute from that one payload, with no request.
     US-382: a two-handle slider and From/To fields pick any custom window,
     kept in ?from=&to= (written with history.replaceState, so no load runs);
     the presets set the same window and clear those params.
     US-383: a "% return" / "$10k grows to" toggle redraws the chart as each
     series' $10,000 from its own first close in the same window.
     US-396: the series come from Security.GetPriceSeries in both bases. One
     Price / Total return toggle picks the basis for both charts, every
     legend, title and note; the window, scale and view stay as they are. -->
<script lang="ts">
  import { page } from "$app/stores";
  import PlotlyChart from "../../../components/free/PlotlyChart.svelte";
  import DateRangeSlider from "../../../components/free/btc/DateRangeSlider.svelte";
  import ReturnHistogram from "../../../components/free/btc/ReturnHistogram.svelte";
  import BasisToggle from "../../../components/free/BasisToggle.svelte";
  import FreeCodeCard from "../../../components/free/FreeCodeCard.svelte";
  import {
    DEFAULT_BASIS,
    basisLabel,
    legendFor,
    type ByBasis,
    type PriceBasis,
  } from "$lib/free/basis";
  import {
    BTC_COLOR,
    SPY_COLOR,
    cumulativeSpec,
    growthSpec,
  } from "$lib/free/charts";
  import { dateLabel } from "$lib/free/etf";
  import {
    BTC_TICKER,
    BTC_VS_SPY_CODE_NOTE,
    BTC_VS_SPY_RANGES,
    BTC_VS_SPY_SCALES,
    BTC_VS_SPY_VIEWS,
    DEFAULT_RANGE,
    GROWTH_START,
    GROWTH_START_LABEL,
    SPY_TICKER,
    dayLabel,
    btcVsSpyMethod,
    defaultScale,
    growthEnd,
    growthHeadline,
    growthNote,
    growthSeries,
    matchingPreset,
    parseWindow,
    presetWindow,
    rebaseReturns,
    returnLabel,
    startFlag,
    summaryLine,
    usdLabel,
    windowIndices,
    windowLabel,
    type AlignedClose,
    type BtcVsSpyPageData,
    type BtcVsSpyRange,
    type BtcVsSpyScale,
    type BtcVsSpyView,
    type Close,
    type DateWindow,
  } from "$lib/free/btcVsSpy";
  import pySample from "$lib/free/samples/btc-vs-spy.py?raw";
  import tsSample from "$lib/free/samples/btc-vs-spy.ts?raw";

  export let data: ByBasis<BtcVsSpyPageData>;

  // US-396: the basis every series, legend and title shows.
  let basis: PriceBasis = DEFAULT_BASIS;
  $: shown = data[basis];

  const toAligned = (rows: [string, number, number][]) =>
    rows.map(([date, btc, spy]): AlignedClose => ({ date, btc, spy }));

  // A shared link's ?from=&to= is read once, here, so the server render
  // shows the same window. A bad one opens the default view, with a note.
  // Both bases share the dates: the window comes from the default basis,
  // or the other one when only it loaded.
  const initial = data[DEFAULT_BASIS].ok ? data[DEFAULT_BASIS] : data.total;
  const asOf = initial.ok ? initial.data.asOf : "";
  const loaded = initial.ok ? toAligned(initial.data.rows) : [];
  const linked = parseWindow(
    $page.url.searchParams.get("from"),
    $page.url.searchParams.get("to"),
    loaded.map((p) => p.date)
  );
  let linkNote =
    initial.ok &&
    !linked &&
    ($page.url.searchParams.has("from") || $page.url.searchParams.has("to"));

  // An unavailable load has no window: nothing below reads it.
  let dateWindow: DateWindow =
    linked ??
    (initial.ok ? presetWindow(asOf, DEFAULT_RANGE) : { from: "", to: "" });
  let scale: BtcVsSpyScale = initial.ok ? scaleFor(dateWindow, loaded) : "log";
  let fieldError = "";
  // US-383: which view the chart shows. Switching it never touches the
  // window or the scale.
  let view: BtcVsSpyView = "return";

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

  $: aligned = shown.ok ? toAligned(shown.data.rows) : [];
  $: dates = aligned.map((p) => p.date);
  $: last = dates.length - 1;
  $: [fromIndex, toIndex] =
    dates.length >= 2 ? windowIndices(dates, dateWindow) : [0, 0];
  $: preset = shown.ok ? matchingPreset(dateWindow, aligned, asOf) : null;
  $: name = shown.ok ? windowLabel(dateWindow, preset) : "";
  $: section = shown.ok ? rebaseReturns(aligned, dateWindow) : shown;
  $: points = section.ok ? section.data : [];
  // US-383: each series' $10,000 over the same dateWindow. BTCUSD reads its
  // own closes (weekends too); SPY reads the aligned rows, so a SPY date
  // with no BTCUSD close is skipped (BTCUSD trades every day, so it is rare).
  const toCloses = (rows: [string, number][]) =>
    rows.map(([date, close]): Close => ({ date, close }));
  $: btcCloses = shown.ok ? toCloses(shown.data.btcRows ?? []) : [];
  $: spyCloses = aligned.map(({ date, spy }): Close => ({ date, close: spy }));
  $: growth = shown.ok
    ? [
        { ticker: BTC_TICKER, color: BTC_COLOR, closes: btcCloses },
        { ticker: SPY_TICKER, color: SPY_COLOR, closes: spyCloses },
      ].map(({ ticker, color, closes }) => ({
        ticker,
        color,
        s: growthSeries(closes, dateWindow, ticker),
      }))
    : [];
  $: growthPoints = growth.map(({ s }) => (s.ok ? s.data.points : []));
  $: growthView = view === "growth" && shown.ok;
  $: spec = growthView
    ? growthPoints.some((p) => p.length)
      ? growthSpec(growthPoints[0], growthPoints[1], scale, basis)
      : null
    : points.length
    ? cumulativeSpec(points, scale, basis)
    : null;
  $: first = points.length ? points[0].date : "";
  $: lastDate = points.length ? points[points.length - 1].date : "";
  $: label = points.length
    ? `${legendFor(BTC_TICKER, basis)} and ${legendFor(
        SPY_TICKER,
        basis
      )}, ${name}, ${scale} scale: ${dateLabel(first)} to ${dateLabel(
        lastDate
      )}. ${summaryLine(points, name)}`
    : "";
  $: growthLabel = `Value of ${GROWTH_START_LABEL} in ${BTC_TICKER} and ${SPY_TICKER} (${basisLabel(
    basis
  )}), ${name}, ${scale} scale. ${growth
    .map(({ s }) => (s.ok ? `${growthHeadline(s.data)}.` : s.message))
    .join(" ")}`;
</script>

<svelte:head>
  <title>Bitcoin vs the S&P 500 · Free data explorer · Fintekkers</title>
</svelte:head>

<!-- 1. Narrative, the controls and the summary line -->
<article class="card narrative" aria-labelledby="btc-title">
  <h2 id="btc-title" class="section-title">Bitcoin vs the S&P 500</h2>
  <p>
    How has Bitcoin done against the stock market? Both lines show cumulative
    return from the first US business day of the chosen range: BTCUSD (Bitcoin
    in US dollars) and SPY (the SPDR S&P 500 ETF Trust). Only US business days
    are plotted.
  </p>

  <BasisToggle bind:basis />

  {#if !shown.ok}
    <p class="status" data-testid="btc-vs-spy-status">{shown.message}</p>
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
      <div class="group" role="group" aria-label="View">
        {#each BTC_VS_SPY_VIEWS as v (v.id)}
          <button
            type="button"
            class="toggle"
            aria-pressed={v.id === view}
            on:click={() => (view = v.id)}>{v.label}</button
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

<!-- 2. The chart and its legend; (US-383) in the $10k
     view, one headline card per series above it and the fee note below.
     One PlotlyChart for both views: a toggle redraws it. -->
{#if spec || growthView}
  <section aria-labelledby="btc-chart-title" class="card block">
    <h2 id="btc-chart-title" class="panel-title">
      {#if growthView}
        Value of {GROWTH_START_LABEL} invested at each series' first close, {name}
      {:else}
        Cumulative return, {name}
      {/if}
      <span class="basis" data-testid="btc-vs-spy-basis"
        >— {basisLabel(basis)}</span
      >
    </h2>
    {#if growthView}
      <ul class="growth" data-testid="btc-vs-spy-growth">
        {#each growth as { ticker, color, s } (ticker)}
          <li
            class="growth-card"
            style="border-left-color: {color}"
            data-testid="btc-vs-spy-growth-{ticker}"
          >
            <span class="growth-name">
              <span class="swatch" style="background: {color}" />{ticker}
            </span>
            {#if s.ok}
              <span class="growth-value">
                {usdLabel(growthEnd(s.data))}
                <span class="growth-return"
                  >{returnLabel(growthEnd(s.data) / GROWTH_START - 1)}</span
                >
              </span>
              <span class="growth-dates">
                {GROWTH_START_LABEL} on
                <strong>{dayLabel(s.data.start)}</strong>
                → {dayLabel(s.data.end)}
              </span>
              {#if startFlag(s.data)}
                <span class="growth-flag">{startFlag(s.data)}</span>
              {/if}
            {:else}
              <span class="growth-value" aria-hidden="true">—</span>
              <span class="growth-dates">{s.message}</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if spec}
      <ul class="legend" aria-label="Legend">
        <li>
          <span class="swatch" style="background: {BTC_COLOR}" />{legendFor(
            BTC_TICKER,
            basis
          )}
        </li>
        <li>
          <span class="swatch" style="background: {SPY_COLOR}" />{legendFor(
            SPY_TICKER,
            basis
          )}
        </li>
      </ul>
      <PlotlyChart
        {spec}
        label={growthView ? growthLabel : label}
        testid="btc-vs-spy-chart"
      />
    {/if}
    {#if growthView}
      <p class="caption" data-testid="btc-vs-spy-growth-note">
        {growthNote(basis)}
      </p>
    {:else}
      <p class="caption">
        US business days, {dateLabel(first)} to {dateLabel(lastDate)}.
      </p>
    {/if}
  </section>
{/if}

<!-- 3. US-374: buy-to-today return histogram, from the same payload and
     (US-379) over the same window as the chart -->
<ReturnHistogram data={shown} {basis} {dateWindow} label={name} />

<!-- 4. Method note -->
<section aria-labelledby="btc-note-title" class="card block">
  <h2 id="btc-note-title" class="panel-title">Method</h2>
  <div class="note" data-testid="btc-vs-spy-note">
    {#each btcVsSpyMethod(basis) as paragraph}
      <p>{paragraph}</p>
    {/each}
  </div>
</section>

<!-- 5. US-422: Code -->
<section aria-labelledby="btc-code-title" class="code-section">
  <div class="code-intro">
    <p class="eyebrow-code">Use it in code</p>
    <h2 id="btc-code-title">Pull BTCUSD and SPY from the API</h2>
    <p>
      This page searches each ticker, then makes one
      <code>Security.GetPriceSeries</code> call for it. The samples make the
      same calls and return the points. Put your key in
      <code>$FINTEKKERS_API_KEY</code>.
    </p>
    <a href="https://github.com/FinTekkers/ledger-models"
      >See the ledger-models docs</a
    >
  </div>
  <div class="code-cards">
    <FreeCodeCard
      title="Ticker search and price series"
      lang="TypeScript"
      source={tsSample}
      note={BTC_VS_SPY_CODE_NOTE}
    />
    <FreeCodeCard
      title="Ticker search and price series"
      lang="Python"
      source={pySample}
      note={BTC_VS_SPY_CODE_NOTE}
    />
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
  /* US-396: the basis shown, after the title, as the design canvas has it */
  .basis {
    color: var(--accent);
  }
  .growth {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
    gap: 12px;
  }
  .growth-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-left: 3px solid;
    border-radius: 8px;
  }
  .growth-name {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
  }
  .growth-value {
    font-family: var(--mono);
    font-size: clamp(22px, 3.4vw, 28px);
    font-weight: 700;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .growth-return {
    font-size: 14px;
    font-weight: 600;
  }
  .growth-dates {
    font-size: 14px;
    line-height: 1.5;
    color: #33404f;
    overflow-wrap: anywhere;
  }
  .growth-flag {
    align-self: flex-start;
    padding: 2px 8px;
    border: 1px solid #fcd34d;
    border-radius: 6px;
    background: #fffbeb;
    font-size: 13px;
    line-height: 1.5;
    color: var(--ink);
    overflow-wrap: anywhere;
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

  .code-section {
    background: var(--ink);
    color: #e6eaf0;
    border-radius: 12px;
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
  }
  .code-intro {
    flex: 1 1 280px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .code-intro .eyebrow-code {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #8fb8ff;
  }
  .code-intro h2 {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
    color: #ffffff;
  }
  .code-intro p {
    margin: 0;
    font-size: 16px;
    line-height: 1.6;
    color: #c3ccd8;
  }
  .code-intro code {
    font-family: var(--mono);
    font-size: 14px;
    color: #ffffff;
  }
  .code-intro a {
    color: #8fb8ff;
    font-weight: 600;
  }
  .code-cards {
    flex: 2 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
