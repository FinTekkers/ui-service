<script lang="ts">
  import { onMount } from "svelte";
  import IdentifierFilter from "../../../../components/filters/IdentifierFilter.svelte";
  import PriceEventsLegend from "../../../../components/prices/PriceEventsLegend.svelte";
  import PriceEventsTable from "../../../../components/prices/PriceEventsTable.svelte";
  import ChartKey from "../../../../components/pro/ChartKey.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import ShowMore from "../../../../components/pro/ShowMore.svelte";
  import PlotlyChart from "../../../../components/free/PlotlyChart.svelte";
  import {
    PRICE_RANGES,
    keyFor,
    priceWindow,
    pricesSpec,
    type PriceRangeLabel,
  } from "$lib/pro/charts";
  import {
    ROW_STEP,
    countText,
    showMore,
    windowRows,
  } from "$lib/pro/rowWindow";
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
  // US-525: the price axis unit, e.g. "USD a share" or "per 100 par".
  $: priceUnit = ((data as any).priceUnit ?? "price") as string;
  $: priceDecimals = (view === null ? 6 : 2) as 2 | 6;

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

  // The chart's spec: drawn first with the prices alone (US-460: the
  // events arrive after the prices), rebuilt once when they land. The
  // range buttons and the toggle below drive the chart through relayout
  // and restyle instead, so the zoom stays. Built from `data` (already
  // here), not the reactive values below it (still undefined at init).
  let chart: PlotlyChart;
  let spec = pricesSpec([...((data.prices ?? []) as PriceEntry[])].reverse(), {
    name: "Daily closes",
    unit: ((data as any).priceUnit ?? "price") as string,
    decimals: ((data.view ?? null) === null ? 6 : 2) as 2 | 6,
    events: null,
    showEvents: true,
  });
  $: key = keyFor(spec);

  // ---- Range buttons ----
  // HTML buttons above the chart, replacing the Plotly rangeselector. The
  // default window is All, as before: the spec autoranges over every close.
  let activeRange: PriceRangeLabel = "All";

  async function setRange(label: PriceRangeLabel) {
    activeRange = label;
    if (!chart) return;
    const window = priceWindow(
      chartPrices.map((p) => p.date),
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

  // ---- US-460: event markers ----
  // "Show events": on by default; hides the marker trace and split lines.
  let showEvents = true;
  // True once the spec carries the events: toggles before that are already
  // in the rebuilt spec, so restyle only runs after.
  let eventsApplied = false;
  let splitCount = 0;

  /** The events with something to draw, or null. */
  function shownEvents(
    ev: PriceEvents | null
  ): Extract<PriceEvents, { status: "ok" }> | null {
    return ev && ev.status === "ok" && ev.events.length > 0 ? ev : null;
  }

  // Identifier changes trigger a full page navigation (window.location.href in
  // navigateTo), so onMount fires fresh on every visit.
  onMount(async () => {
    if (chartPrices.length === 0) return;
    // US-460: the events arrive after the prices; the line is drawn first.
    const pending = data.streamed?.events as Promise<PriceEvents | null> | null;
    const events = await pending;
    const shown = shownEvents(events ?? null);
    if (!shown) return;
    splitCount = shown.events.filter((e) => e.kind === "S").length;
    spec = pricesSpec(chartPrices, {
      name: "Daily closes",
      unit: priceUnit,
      decimals: priceDecimals,
      events: shown.events,
      showEvents,
    });
    eventsApplied = true;
  });

  $: if (eventsApplied) applyShowEvents(showEvents);

  async function applyShowEvents(show: boolean) {
    if (!chart) return;
    await chart.restyle({ visible: show }, [1]);
    // Each line's visible flag, not an emptied list: Plotly 2.30 keeps the
    // axis's old shape indices, and "All" then fails on the missing shape.
    if (splitCount > 0) {
      const update: Record<string, boolean> = {};
      for (let i = 0; i < splitCount; i++) {
        update[`shapes[${i}].visible`] = show;
      }
      await chart.relayout(update);
    }
  }

  // The latest 100 closes, newest first as today; "Show 100 more" adds more.
  let shown = ROW_STEP;
  let seen: PriceEntry[] | null = null;
  $: if (prices !== seen) {
    seen = prices;
    shown = ROW_STEP;
  }
  $: visiblePrices = windowRows(prices, shown);
</script>

<ProPageHeader
  group="Reference"
  title="Price History"
  lede={securityDescription}
/>

<!-- Identifier type + value selector. Universe-driven autocomplete
     lives in the default slot below the input — IdentifierFilter
     positions it relative to the value input via a `position:
     relative` wrapper. The {#await} branches each render a different
     hint inside the slot; the input itself is rendered by
     IdentifierFilter so layout stays consistent. -->
<section
  class="pro-card pro-card--pad pro-choices"
  aria-label="Choices"
  data-testid="choices-card"
>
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

    <button class="search-btn ft-btn" on:click={handleSearch}
      >View Prices</button
    >
  </div>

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
</section>

{#if priceError}
  <div class="error-banner">{priceError}</div>
{/if}

{#if prices.length > 0 && selectedIdentifier}
  <ProCard
    title="Price Chart — {selectedIdentifier}"
    count="{priceUnit}, daily closes"
    headingId="prices-chart-title"
    scroll={false}
  >
    {#if view}
      <p class="as-of">
        Showing <b>{view} closes</b> · {prices.length.toLocaleString("en-US")}
        days
      </p>
    {/if}
    <div class="pro-chart-tools">
      <div class="pro-seg" role="group" aria-label="Chart range">
        {#each PRICE_RANGES as r}
          <button
            type="button"
            aria-pressed={r.label === activeRange}
            on:click={() => setRange(r.label)}>{r.label}</button
          >
        {/each}
      </div>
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
    </div>
    <ChartKey items={key} />
    <div class="pro-chart price-chart">
      <PlotlyChart
        {spec}
        label="Daily closes for {selectedIdentifier}"
        testid="prices-plot"
        bind:this={chart}
      />
    </div>
    {#if data.streamed?.events}
      {#await data.streamed.events then ev}
        {@const shown = shownEvents(ev)}
        {#if shown}
          <PriceEventsTable family={shown.family} events={shown.events} />
        {/if}
      {/await}
    {/if}
  </ProCard>

  <ProCard
    title={view
      ? `Daily closes · ${view === "as-traded" ? "as traded" : view}`
      : "Daily closes"}
    count="{countText(
      prices.length,
      'daily close',
      'daily closes'
    )} · {priceUnit}"
    headingId="prices-table-title"
    showFooter={shown < prices.length}
  >
    <table class="pro-table" aria-label="Daily closes">
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col" class="num">{view ? "Close" : "Price"}</th>
        </tr>
      </thead>
      <tbody>
        {#each visiblePrices as p}
          <tr>
            <td>{p.date}</td>
            <td class="price-val num"
              >{view ? p.price.toFixed(2) : p.price.toFixed(6)}</td
            >
          </tr>
        {/each}
      </tbody>
    </table>
    <svelte:fragment slot="footer">
      {#if shown < prices.length}
        <ShowMore
          {shown}
          total={prices.length}
          on:more={() => (shown = showMore(shown, prices.length))}
        />
      {/if}
    </svelte:fragment>
  </ProCard>
{:else if selectedIdentifier && !priceError}
  <p class="empty-msg">No price history found for {selectedIdentifier}.</p>
{/if}

<style lang="scss">
  .selector-row {
    display: flex;
    flex: 1 1 480px;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-start;
    min-width: 0;
  }

  // .type-select and .cusip-input are passed as `selectClass` / `inputClass`
  // props down into IdentifierFilter, so they end up on nodes in a child
  // component's scope. Svelte's scoped CSS would otherwise drop them as
  // unused; :global keeps them applying. Limited blast radius: these are
  // page-local class names not used elsewhere. US-521: the shared control
  // rules in ft-form.css now own their fill, border, height and text; only
  // page-local extras stay here.
  :global(.type-select) {
    cursor: pointer;
  }

  :global(.cusip-input) {
    width: 100%;
  }
  :global(.cusip-input::placeholder) {
    color: var(--muted);
  }
  :global(.cusip-input:disabled) {
    background-color: #f3f4f6;
    color: var(--muted);
    cursor: not-allowed;
  }

  .loading-hint {
    position: absolute;
    top: 100%;
    left: 0;
    margin-top: 4px;
    font-size: 0.7rem;
    color: var(--muted);
    font-style: italic;

    &.error {
      color: var(--error);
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
      color: var(--ink);

      &:hover,
      &.selected {
        background-color: #e0f2fe;
      }
    }

    .suggestion-cusip {
      font-weight: 600;
    }
    .suggestion-desc {
      color: var(--muted);
      font-size: 0.75rem;
      max-width: 250px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  // US-521: the blue primary look comes from .ft-btn (ft-form.css).
  .search-btn {
    white-space: nowrap;
  }

  // US-450: two links, the current view filled.
  .view-switch {
    display: inline-flex;
    height: 44px;
    border: 1px solid var(--control-line);
    border-radius: 8px;
    overflow: hidden;
    background-color: #ffffff;

    a {
      display: flex;
      align-items: center;
      padding: 0 14px;
      font-size: 0.85rem;
      color: var(--body);
      white-space: nowrap;
      text-decoration: none;

      & + a {
        border-left: 1px solid var(--control-line);
      }

      &:hover {
        background-color: #f8f9fb;
      }

      &:focus-visible {
        outline: 2px solid var(--accent);
        outline-offset: -2px;
      }

      &[aria-current="true"] {
        background-color: var(--accent);
        color: #ffffff;
        font-weight: 700;
      }
    }
  }

  .error-banner {
    background-color: var(--error-bg);
    color: var(--error);
    padding: 8px 16px;
    border-radius: 8px;
    font-size: 0.8rem;
    margin-bottom: 24px;
  }

  .as-of {
    margin: 0;
    padding: 0 16px 4px;
    font-size: 0.8rem;
    color: var(--muted);

    b {
      color: var(--ink);
      font-weight: 600;
    }
  }

  // US-460: the next-coupon line, or the events error, above the chart.
  .events-note {
    margin: 0;
    font-size: 0.8rem;
    color: var(--body);

    &.events-error {
      color: var(--muted);
    }
  }

  .price-val {
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  .empty-msg {
    color: var(--muted);
    font-size: 0.875rem;
    padding: 2rem 0;
    text-align: center;
  }
</style>
