<script lang="ts">
  import { onMount } from "svelte";
  import IdentifierFilter from "../../../../components/filters/IdentifierFilter.svelte";
  import PriceEventsLegend from "../../../../components/prices/PriceEventsLegend.svelte";
  import PriceEventsTable from "../../../../components/prices/PriceEventsTable.svelte";
  import type { PriceEvent, PriceEvents } from "$lib/priceEvents";
  export let data: import("./$types").PageData;

  type PriceEntry = { date: string; price: number };
  type UniverseEntry = {
    identifier: string;
    identifierType: string;
    description: string;
    uuidHex: string;
    assetClass: string;
  };

  $: prices = (data.prices ?? []) as PriceEntry[];
  $: selectedIdentifier = (data.selectedIdentifier ?? "") as string;
  $: securityDescription = (data.securityDescription ?? "") as string;
  $: priceError = (data.priceError ?? "") as string;
  // US-450: a stock's view ("split-adjusted" | "as-traded"); null for
  // securities with no switch, which keep today's labels and format.
  $: view = (data.view ?? null) as "split-adjusted" | "as-traded" | null;

  /** This security's prices in `asTraded` or split-adjusted view. */
  function viewHref(asTraded: boolean): string {
    const params = new URLSearchParams({
      type: data.selectedIdentifierType ?? "",
      id: data.selectedIdentifier ?? "",
    });
    if (asTraded) params.set("view", "as-traded");
    return `/data/prices?${params}`;
  }

  // Phase 2 of second-brain#226: identifier UX moved to <IdentifierFilter>.
  // Internal state is the proto enum name — the page-server
  // still expects/emits short URL keys (?type=cusip|ticker|isin|series),
  // so we translate at the URL boundary in `navigateTo` and on initial
  // load below. Keeping the URL convention preserves existing bookmarks.
  const PROTO_TO_URL: Record<string, string> = {
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    CUSIP: 'cusip',
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    EXCH_TICKER: 'ticker',
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    ISIN: 'isin',
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    SERIES_ID: 'series',
    // Not currently surfaced on /data/prices but defined for completeness;
    // supportedTypes prop below restricts the dropdown to the four above.
    OSI: "osi",
    FIGI: "figi",
    INDEX_NAME: "index",
    CASH: "cash",
  };
  function urlKeyToProto(urlKey: string | undefined | null): string {
    switch ((urlKey ?? "").toLowerCase()) {
      case "ticker":
        return "EXCH_TICKER";
      case "isin":
        return "ISIN";
      case "series":
        return "SERIES_ID";
      default:
        return "CUSIP";
    }
  }

  // UI state — initialized from the URL on every load
  let identifierType: string = urlKeyToProto(data.selectedIdentifierType);
  let identifierInput: string = data.selectedIdentifier ?? "";
  let showSuggestions = false;
  let selectedSuggestionIndex = -1;

  // Order matters in the dropdown — keep CUSIP first so legacy users on
  // the default "no params" landing don't get a surprise type change.
  // Source text asserted by src/tests/prices-default-10y.test.ts.
  // prettier-ignore
  const PRICES_SUPPORTED_TYPES: readonly string[] = [
    'CUSIP',
    'EXCH_TICKER',
    'ISIN',
    'SERIES_ID',
  ] as const;

  function filterUniverse(
    universe: UniverseEntry[],
    type: string,
    input: string
  ): UniverseEntry[] {
    const q = input.toUpperCase();
    return universe
      .filter((s) => s.identifierType === type)
      .filter(
        (s) =>
          q === "" ||
          s.identifier.toUpperCase().startsWith(q) ||
          s.description.toUpperCase().includes(q)
      )
      .slice(0, 10);
  }

  function navigateTo(type: string, id: string) {
    const u = new URL("/data/prices", window.location.origin);
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    u.searchParams.set('type', PROTO_TO_URL[type]);
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    u.searchParams.set('id', id);
    // US-450: a new security keeps the chosen view.
    if (view === "as-traded") u.searchParams.set("view", "as-traded");
    window.location.href = u.pathname + u.search;
  }

  function selectSuggestion(entry: UniverseEntry) {
    identifierInput = entry.identifier;
    showSuggestions = false;
    navigateTo(identifierType, entry.identifier);
  }

  function handleSearch() {
    const v = identifierInput.trim();
    if (v) navigateTo(identifierType, v);
  }

  function handleTypeChange() {
    // IdentifierFilter has already cleared identifierInput via clearOnTypeChange.
    // We just need to dismiss any in-flight autocomplete UI.
    selectedSuggestionIndex = -1;
    showSuggestions = false;
  }

  function handleKeydown(e: KeyboardEvent, filtered: UniverseEntry[]) {
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearch();
      return;
    }
    if (!showSuggestions || filtered.length === 0) return;
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedSuggestionIndex = Math.min(
        selectedSuggestionIndex + 1,
        filtered.length - 1
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedSuggestionIndex = Math.max(selectedSuggestionIndex - 1, 0);
    } else if (e.key === 'Escape') {
      showSuggestions = false;
    }
  }

  function handleBlur() {
    setTimeout(() => {
      showSuggestions = false;
    }, 150);
  }

  // ---- Plotly chart ----
  // Ascending date order — plotly treats x as a time axis.
  $: chartPrices = [...prices].reverse();

  let chartEl: HTMLDivElement;

  // Loaded dynamically in onMount because plotly.js-dist is ~1MB and SSR-hostile.
  // Identifier changes trigger a full page navigation (window.location.href in
  // navigateTo), so onMount fires fresh on every visit — no need to react to
  // chartPrices changes after initial render.
  onMount(async () => {
    if (chartPrices.length === 0 || !chartEl) return;
    // Source text asserted by src/tests/prices-default-10y.test.ts.
    // prettier-ignore
    const Plotly: any =
      ((await import('plotly.js-dist')) as any).default ??
      (await import('plotly.js-dist'));
    const trace = {
      x: chartPrices.map((p) => p.date),
      y: chartPrices.map((p) => p.price),
      mode: "lines",
      line: { color: "#7cd2ba", width: 1.5 },
      hovertemplate: "%{x}<br>%{y:.4f}<extra></extra>",
      name: selectedIdentifier,
    };
    const layout = {
      paper_bgcolor: "#0c3a46",
      plot_bgcolor: "#0c3a46",
      font: { color: "#a0adb7", size: 11 },
      margin: { t: 30, r: 20, b: 50, l: 60 },
      hovermode: "x unified",
      xaxis: {
        gridcolor: "#164e63",
        rangeslider: { visible: true, bgcolor: "#0a2e38", thickness: 0.05 },
        rangeselector: {
          // Source text asserted by src/tests/prices-default-10y.test.ts.
          // prettier-ignore
          buttons: [
            { count: 1, label: '1M', step: 'month', stepmode: 'backward' },
            { count: 3, label: '3M', step: 'month', stepmode: 'backward' },
            { count: 6, label: '6M', step: 'month', stepmode: 'backward' },
            { count: 1, label: '1Y', step: 'year', stepmode: 'backward' },
            { count: 5, label: '5Y', step: 'year', stepmode: 'backward' },
            { step: 'all', label: 'All' },
          ],
          bgcolor: "#0c3a46",
          activecolor: "#7cd2ba",
          font: { color: "#a0adb7" },
          x: 0,
          y: 1.15,
        },
      },
      yaxis: {
        gridcolor: "#164e63",
        title: { text: "Price", font: { color: "#a0adb7" } },
      },
    };
    Plotly.newPlot(chartEl, [trace], layout, {
      responsive: true,
      displayModeBar: false,
    });
    // US-460: the events arrive after the prices; the line is drawn first.
    const pending = data.streamed?.events as Promise<PriceEvents | null> | null;
    const events = await pending;
    if (events) await drawEvents(Plotly, events);
  });

  // ---- US-460: event markers ----
  // "Show events": on by default; hides the marker trace and split lines.
  let showEvents = true;
  let plotly: any = null;
  // The marker trace's index, as addTraces placed it; -1 until drawn.
  let eventsTrace = -1;
  let splitLines: object[] = [];

  /** The events with something to draw, or null. */
  function shownEvents(
    ev: PriceEvents | null
  ): Extract<PriceEvents, { status: "ok" }> | null {
    return ev && ev.status === "ok" && ev.events.length > 0 ? ev : null;
  }

  // Markers sit on a hidden overlay axis fixed to [0, 1], at its floor:
  // within the ~5% Plotly pads under the lowest close, so under the line.
  // The price axis, its range and the price trace are left as drawn.
  async function drawEvents(Plotly: any, ev: PriceEvents) {
    const shown = shownEvents(ev);
    if (!shown || !chartEl) return;
    const list: PriceEvent[] = shown.events;
    const colour = (e: PriceEvent) =>
      e.kind === "S" ? "whitesmoke" : "#7cd2ba";
    splitLines = list
      .filter((e) => e.kind === "S")
      .map((e) => ({
        type: "line",
        xref: "x",
        yref: "paper",
        x0: e.date,
        x1: e.date,
        y0: 0,
        y1: 1,
        opacity: 0.55,
        line: { color: "whitesmoke", width: 1, dash: "dot" },
        visible: showEvents,
      }));
    // Markers pad the x autorange; clip it to the prices' own dates so the
    // line, "All" and the range slider span what they did before.
    await Plotly.relayout(chartEl, {
      "xaxis.autorangeoptions.clipmin": chartPrices[0].date,
      "xaxis.autorangeoptions.clipmax":
        chartPrices[chartPrices.length - 1].date,
      // A second trace would turn Plotly's legend on; the chart had none.
      showlegend: false,
      yaxis2: {
        overlaying: "y",
        range: [0, 1],
        visible: false,
        fixedrange: true,
      },
      shapes: splitLines,
    });
    await Plotly.addTraces(chartEl, {
      type: "scatter",
      x: list.map((e) => e.date),
      y: list.map(() => 0.02),
      yaxis: "y2",
      mode: "markers+text",
      text: list.map((e) => e.kind),
      textposition: "middle center",
      textfont: { color: list.map(colour), size: 8 },
      cliponaxis: false,
      marker: {
        symbol: "circle",
        size: 13,
        color: "#0c3a46",
        line: { color: list.map(colour), width: 1.5 },
      },
      customdata: list.map((e) => e.hover),
      hovertemplate: "%{customdata}<extra></extra>",
      name: "Events",
      showlegend: false,
      visible: showEvents,
    });
    eventsTrace = (chartEl as any).data.length - 1;
    plotly = Plotly;
  }

  function applyShowEvents(show: boolean) {
    if (!plotly || eventsTrace < 0) return;
    plotly.restyle(chartEl, { visible: show }, [eventsTrace]);
    // Each line's visible flag, not an emptied list: Plotly 2.30 keeps the
    // axis's old shape indices, and "All" then fails on the missing shape.
    if (splitLines.length) {
      plotly.relayout(
        chartEl,
        Object.fromEntries(
          splitLines.map((_, i) => [`shapes[${i}].visible`, show])
        )
      );
    }
  }
  $: applyShowEvents(showEvents);
</script>

<div class="portfolio_container px-10 py-7">
  <h2 class="text-3xl font-extrabold my-3">Price History</h2>

  <!-- Identifier type + value selector. Universe-driven autocomplete
           lives in the default slot below the input — IdentifierFilter
           positions it relative to the value input via a `position:
           relative` wrapper. The {#await} branches each render a different
           hint inside the slot; the input itself is rendered by
           IdentifierFilter so layout stays consistent. -->
  <div class="selector-row">
    {#await data.universe}
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        supportedTypes={PRICES_SUPPORTED_TYPES}
        selectClass="type-select"
        inputClass="cusip-input"
        on:typeChange={handleTypeChange}
        on:keydown={(e) => handleKeydown(e, [])}
      >
        <span class="loading-hint">Loading suggestions…</span>
      </IdentifierFilter>
    {:then universe}
      {@const filtered = filterUniverse(
        universe,
        identifierType,
        identifierInput
      )}
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        supportedTypes={PRICES_SUPPORTED_TYPES}
        selectClass="type-select"
        inputClass="cusip-input"
        on:typeChange={handleTypeChange}
        on:focus={() => {
          showSuggestions = true;
          selectedSuggestionIndex = -1;
        }}
        on:blur={handleBlur}
        on:keydown={(e) => handleKeydown(e, filtered)}
        on:input={() => {
          showSuggestions = true;
          selectedSuggestionIndex = -1;
        }}
      >
        {#if showSuggestions && filtered.length > 0}
          <ul class="suggestions">
            {#each filtered as entry, i}
              <li
                class:selected={i === selectedSuggestionIndex}
                on:mousedown|preventDefault={() => selectSuggestion(entry)}
              >
                <span class="suggestion-cusip">{entry.identifier}</span>
                <span class="suggestion-desc">{entry.description}</span>
              </li>
            {/each}
          </ul>
        {/if}
      </IdentifierFilter>
    {:catch}
      <IdentifierFilter
        bind:identifierType
        bind:identifier={identifierInput}
        supportedTypes={PRICES_SUPPORTED_TYPES}
        selectClass="type-select"
        inputClass="cusip-input"
        on:typeChange={handleTypeChange}
        on:keydown={(e) => handleKeydown(e, [])}
      >
        <span class="loading-hint error">Suggestions unavailable</span>
      </IdentifierFilter>
    {/await}

    <button class="search-btn" on:click={handleSearch}>View Prices</button>

    {#if data.viewSwitch}
      <!-- Full page loads, as navigateTo does: the loader reads the view
           from request.url, and the chart draws only in onMount. -->
      <div class="view-switch" role="group" aria-label="Price view">
        <a
          data-sveltekit-reload
          href={viewHref(false)}
          aria-current={view === "split-adjusted" ? "true" : undefined}
          >Split-adjusted</a
        >
        <a
          data-sveltekit-reload
          href={viewHref(true)}
          aria-current={view === "as-traded" ? "true" : undefined}>As traded</a
        >
      </div>
    {/if}
  </div>

  {#if priceError}
    <div class="error-banner">{priceError}</div>
  {/if}

  {#if selectedIdentifier && securityDescription}
    <p class="security-desc">{securityDescription}</p>
  {/if}

  {#if prices.length > 0 && selectedIdentifier}
    <!-- Chart -->
    <div class="chart-box">
      <h3 class="chart-title">Price Chart — {selectedIdentifier}</h3>
      {#if view}
        <p class="as-of">
          Showing <b>{view} closes</b> · {prices.length.toLocaleString("en-US")}
          days
        </p>
      {/if}
      {#if data.streamed?.events}
        {#await data.streamed.events then ev}
          {@const shown = shownEvents(ev)}
          {#if ev?.status === "error"}
            <p class="events-note events-error">{ev.message}</p>
          {:else}
            {#if shown}
              <PriceEventsLegend
                kinds={shown.events.map((e) => e.kind)}
                bind:showEvents
              />
            {/if}
            {#if ev?.status === "ok" && ev.nextCoupon}
              <p class="events-note">{ev.nextCoupon}</p>
            {/if}
          {/if}
        {/await}
      {/if}
      <div bind:this={chartEl} class="price-chart" />
      {#if data.streamed?.events}
        {#await data.streamed.events then ev}
          {@const shown = shownEvents(ev)}
          {#if shown}
            <PriceEventsTable family={shown.family} events={shown.events} />
          {/if}
        {/await}
      {/if}
    </div>

    <!-- Table -->
    <div class="table-wrapper">
      {#if view}
        <h3 class="table-title">
          Daily closes · {view === "as-traded" ? "as traded" : view}
        </h3>
      {/if}
      <table class="text-left">
        <thead class="border-b border-slate-400">
          <tr>
            <th class="text-semibold px-4 py-2">Date</th>
            <th class="text-semibold px-4 py-2">{view ? "Close" : "Price"}</th>
          </tr>
        </thead>
        <tbody>
          {#each prices as p}
            <tr class="table-row border-b border-slate-400">
              <td class="table-cell px-4 py-2">{p.date}</td>
              <td class="table-cell px-4 py-2 price-val"
                >{view ? p.price.toFixed(2) : p.price.toFixed(6)}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else if selectedIdentifier && !priceError}
    <p class="empty-msg">No price history found for {selectedIdentifier}.</p>
  {/if}
</div>

<style lang="scss">
  @import "../../../../styles/grid-table";

  .selector-row {
    display: flex;
    flex-wrap: wrap; // US-450: the view switch wraps on narrow screens
    gap: 12px;
    margin-bottom: 16px;
    align-items: flex-start;
  }

  // .type-select and .cusip-input are passed as `selectClass` / `inputClass`
  // props down into IdentifierFilter, so they end up on nodes in a child
  // component's scope. Svelte's scoped CSS would otherwise drop them as
  // unused; :global keeps them applying. Limited blast radius: these are
  // page-local class names not used elsewhere.
  :global(.type-select) {
    padding: 6px 10px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 0.85rem;
    background-color: white;
    color: #05192a;
    height: 38px;
    box-sizing: border-box;
    cursor: pointer;
  }

  :global(.cusip-input) {
    width: 100%;
    padding: 6px 12px;
    border: 1px solid #ddd;
    border-radius: 4px;
    font-size: 0.85rem;
    background-color: white;
    color: #05192a;
    height: 38px;
    box-sizing: border-box;
  }
  :global(.cusip-input::placeholder) {
    color: #86929c;
  }
  :global(.cusip-input:disabled) {
    background-color: #f3f4f6;
    color: #86929c;
    cursor: not-allowed;
  }

  .loading-hint {
    position: absolute;
    top: 100%;
    left: 0;
    margin-top: 4px;
    font-size: 0.7rem;
    color: #a0adb7;
    font-style: italic;

    &.error {
      color: #fecaca;
    }
  }

  .suggestions {
    position: absolute;
    top: 100%;
    left: 0;
    right: 0;
    z-index: 10;
    background: white;
    border: 1px solid #ddd;
    border-radius: 0 0 4px 4px;
    max-height: 240px;
    overflow-y: auto;
    margin: 0;
    padding: 0;
    list-style: none;
    box-shadow: 0 4px 8px rgba(0, 0, 0, 0.2);

    li {
      padding: 6px 10px;
      cursor: pointer;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.8rem;
      color: #05192a;

      &:hover,
      &.selected {
        background-color: #e0f2fe;
      }
    }

    .suggestion-cusip {
      font-weight: 600;
    }
    .suggestion-desc {
      color: #86929c;
      font-size: 0.75rem;
      max-width: 250px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .search-btn {
    padding: 8px 20px;
    background-color: #7cd2ba;
    color: #0c3a46;
    border: none;
    border-radius: 4px;
    font-size: 0.85rem;
    font-weight: 700;
    cursor: pointer;
    height: 38px;
    white-space: nowrap;

    &:hover {
      background-color: #6bc0a8;
    }
  }

  // US-450: two links, the current view filled like .search-btn.
  .view-switch {
    display: inline-flex;
    height: 38px;
    border: 1px solid #7cd2ba;
    border-radius: 4px;
    overflow: hidden;

    a {
      display: flex;
      align-items: center;
      padding: 0 14px;
      font-size: 0.85rem;
      color: #7cd2ba;
      white-space: nowrap;
      text-decoration: none;

      & + a {
        border-left: 1px solid #7cd2ba;
      }

      &:hover {
        background-color: #0c3a46;
      }

      &:focus-visible {
        outline: 2px solid whitesmoke;
        outline-offset: -2px;
      }

      &[aria-current="true"] {
        background-color: #7cd2ba;
        color: #0c3a46;
        font-weight: 700;
      }
    }
  }

  .error-banner {
    background-color: #7f1d1d;
    color: #fecaca;
    padding: 8px 16px;
    border-radius: 4px;
    font-size: 0.8rem;
    margin-bottom: 12px;
  }

  .security-desc {
    font-size: 0.85rem;
    color: #a0adb7;
    margin-bottom: 16px;
  }

  .chart-box {
    background-color: #0c3a46;
    border-radius: 6px;
    padding: 20px;
    margin-bottom: 16px;
  }

  .chart-title {
    font-size: 1rem;
    font-weight: 700;
    color: whitesmoke;
    margin-bottom: 12px;
  }

  .as-of {
    font-size: 0.8rem;
    color: #a0adb7;
    margin: -8px 0 12px;

    b {
      color: whitesmoke;
      font-weight: 600;
    }
  }

  .table-title {
    font-size: 1rem;
    font-weight: 700;
    color: whitesmoke;
    margin-bottom: 8px;
  }

  // US-460: the next-coupon line, or the events error, above the chart.
  .events-note {
    font-size: 0.8rem;
    color: whitesmoke;
    margin: 0 0 8px;

    &.events-error {
      color: #a0adb7;
    }
  }

  .price-chart {
    width: 100%;
    min-height: 420px; // chart + range slider + range selector
  }

  // No overflow-x here: page-level wrapper owns scrolling (second-brain#223).
  .table-wrapper {
    width: 100%;
  }

  .price-val {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: #7cd2ba;
  }

  .empty-msg {
    color: #a0adb7;
    font-size: 0.875rem;
    padding: 2rem 0;
    text-align: center;
  }
</style>
