/**
 * US-373 metrics 1, 4 and 5 and the guardrails: /free/btc-vs-spy's route
 * load and page, with the broker fetch (US-396: fetchPriceSeries) mocked. One
 * load reads BTCUSD and SPY once each, from HISTORY_START (US-382); a missing or
 * incomplete series makes the page "Unavailable:" with no chart; the range
 * and scale buttons recompute in the browser with no request.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchPriceSeries: vi.fn(),
  goto: vi.fn(),
  react: vi.fn(),
  relayout: vi.fn(),
  purge: vi.fn(),
}));

// Mock only the GetPriceSeries read (US-396).
vi.mock("$lib/server/price-series", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/price-series")>()),
  fetchPriceSeries: mocks.fetchPriceSeries,
}));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));
// Under Vitest, `svelte` resolves to its SSR build, whose onMount is a
// no-op; PlotlyChart loads Plotly in onMount, so use the real hooks.
vi.mock("svelte", async (importOriginal) => {
  const internal = await import("svelte/internal");
  return {
    ...(await importOriginal<typeof import("svelte")>()),
    onMount: internal.onMount,
    onDestroy: internal.onDestroy,
  };
});
vi.mock("plotly.js-dist", () => ({
  default: {
    react: mocks.react,
    relayout: mocks.relayout,
    purge: mocks.purge,
  },
}));

import type { Writable } from "svelte/store";
import { page as appPage } from "$app/stores";
import { PriceHistoryIncompleteError } from "$lib/server/closes";
import { load } from "../routes/free/btc-vs-spy/+page.server";
import Page from "../routes/free/btc-vs-spy/+page.svelte";
import {
  BTC_VS_SPY_RANGES,
  DEFAULT_RANGE,
  GROWTH_START,
  HISTORY_START,
  alignBtcSpy,
  growthNote,
  usdLabel,
  windowStart,
  type BtcVsSpyPageData,
  type Close,
} from "$lib/free/btcVsSpy";
import { HISTOGRAM_TITLE } from "$lib/free/returns";
import {
  legendFor,
  seriesBasis,
  type ByBasis,
  type PriceBasis,
} from "$lib/free/basis";

const BTC_LEGEND = legendFor("BTCUSD", "price");
const SPY_LEGEND = legendFor("SPY", "price");

const SENTINEL = "sentinel-btc-vs-spy-key";
const TODAY = "2026-12-04";
const DAY = 86_400_000;

/** Daily BTC and weekday SPY closes for the `years` before TODAY. */
function closes(years: number): { BTCUSD: Close[]; SPY: Close[] } {
  const last = Date.parse(`${TODAY}T00:00:00Z`);
  const first = last - Math.round(years * 365.25) * DAY;
  const BTCUSD: Close[] = [];
  const SPY: Close[] = [];
  for (let ms = first, i = 0; ms <= last; ms += DAY, i++) {
    const date = new Date(ms).toISOString().slice(0, 10);
    BTCUSD.push({ date, close: 20_000 + 50 * i });
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6) SPY.push({ date, close: 400 + 0.1 * i });
  }
  return { BTCUSD, SPY };
}

/** Both bases of each ticker (US-396); total defaults to the price. */
function byTicker(
  fixture: Record<string, Close[]>,
  total: Record<string, Close[]> = fixture
) {
  return async (ticker: string): Promise<ByBasis<Close[]>> => ({
    price: fixture[ticker] ?? [],
    total: total[ticker] ?? [],
  });
}

/** The route load's price basis. */
async function loaded(): Promise<BtcVsSpyPageData> {
  return (await load()).price;
}

/** One basis's data is shown under both, unless both are given. */
function renderPage(data: BtcVsSpyPageData | ByBasis<BtcVsSpyPageData>) {
  const both = "ok" in data ? { price: data, total: data } : data;
  return render(Page, { props: { data: both } });
}

const rangeButton = (name: string) =>
  within(screen.getByRole("group", { name: "Range" })).getByRole("button", {
    name,
  });
const scaleButton = (name: string) =>
  within(screen.getByRole("group", { name: "Scale" })).getByRole("button", {
    name,
  });

const ROUTE = "/free/btc-vs-spy";
// The test stub ($app/stores in vitest.config.js) is a writable.
const page = appPage as unknown as Writable<{ url: URL }>;
/** Opens the page at `search`: the `$app/stores` stand-in and jsdom's
 * address bar both, as a shared link would. */
function atUrl(search = ""): void {
  page.set({ url: new URL(`http://localhost${ROUTE}${search}`) });
  window.history.replaceState(null, "", `${ROUTE}${search}`);
}

beforeEach(() => {
  atUrl();
  mocks.goto.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
  process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
  mocks.fetchPriceSeries.mockReset();
  // Plotly.react gives the element its event emitter.
  mocks.react.mockReset().mockImplementation(async (el: { on?: unknown }) => {
    el.on = vi.fn();
  });
  mocks.relayout.mockReset();
  mocks.purge.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe("the route load (metric 1, guardrail 1)", () => {
  test.each([
    ["today", TODAY],
    ["a leap day", "2028-02-29"],
  ])(
    "on %s: one BTCUSD read and one SPY read, each from HISTORY_START (US-382)",
    async (_name, asOf) => {
      vi.setSystemTime(new Date(`${asOf}T15:00:00Z`));
      mocks.fetchPriceSeries.mockImplementation(byTicker(closes(3)));

      await loaded();

      const calls = mocks.fetchPriceSeries.mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls.map((c) => c[0]).sort()).toEqual(["BTCUSD", "SPY"]);
      for (const [, key, range] of calls) {
        expect(key).toBe(SENTINEL);
        expect(range.end).toBe(asOf);
        expect(range.start).toBe(HISTORY_START);
      }
    }
  );

  test("the payload is aligned rows, never the key", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker(closes(1)));
    const data = await loaded();
    if (!data.ok) throw new Error(data.message);
    expect(data.data.asOf).toBe(TODAY);
    expect(data.data.rows[0]).toEqual([
      expect.any(String),
      expect.any(Number),
      expect.any(Number),
    ]);
    expect(JSON.stringify(data)).not.toContain(SENTINEL);
  });

  test("no key: unavailable, and no read", async () => {
    delete process.env.FT_HOMEPAGE_API_KEY;
    const data = await loaded();
    expect(data).toEqual({
      ok: false,
      message: "Unavailable: price data is not configured on this server.",
    });
    expect(mocks.fetchPriceSeries).not.toHaveBeenCalled();
  });

  test("US-383: btcRows are BTCUSD's own closes from the same read, weekends in; rows are unchanged", async () => {
    // Sat 2026-11-28 and Sun 11-29 have BTCUSD closes only; 11-30 repeats.
    const BTCUSD: Close[] = [
      { date: "2016-11-30", close: 700 }, // before HISTORY_START
      { date: "2026-11-27", close: 91_234.567 },
      { date: "2026-11-28", close: 92_000.1234 },
      { date: "2026-11-29", close: Number.NaN },
      { date: "2026-11-30", close: 93_000 },
      { date: "2026-11-30", close: 93_456.789 },
      { date: "2026-12-01", close: 0 },
      { date: "2026-12-02", close: 94_000.04 },
      { date: "2026-12-05", close: 95_000 }, // after asOf
    ];
    const SPY: Close[] = [
      { date: "2026-11-27", close: 600.1234 },
      { date: "2026-11-30", close: 601.5 },
      { date: "2026-12-01", close: 602 },
      { date: "2026-12-02", close: 603.25 },
    ];
    mocks.fetchPriceSeries.mockImplementation(byTicker({ BTCUSD, SPY }));
    const data = await loaded();
    if (!data.ok) throw new Error(data.message);

    expect(mocks.fetchPriceSeries).toHaveBeenCalledTimes(2);
    expect(data.data.btcRows).toEqual([
      ["2026-11-27", 91_234.6],
      ["2026-11-28", 92_000.1],
      ["2026-11-30", 93_456.8],
      ["2026-12-02", 94_000],
    ]);
    const round = (n: number) => Number(n.toPrecision(6));
    expect(data.data.rows).toEqual(
      alignBtcSpy(BTCUSD, SPY).map((p) => [p.date, round(p.btc), round(p.spy)])
    );
  });
});

describe("unavailable (metric 4)", () => {
  const full = closes(3);
  test.each([
    [
      "BTCUSD missing",
      byTicker({ SPY: full.SPY }),
      "Unavailable: no closes are stored for BTCUSD.",
    ],
    [
      "SPY missing",
      byTicker({ BTCUSD: full.BTCUSD }),
      "Unavailable: no closes are stored for SPY.",
    ],
    [
      "a PriceHistoryIncompleteError",
      async () => {
        throw new PriceHistoryIncompleteError(
          "Price search returned an error or warning: Results limited to 1000 records"
        );
      },
      "Unavailable: the price service could not be read (Price search returned an error or warning: Results limited to 1000 records).",
    ],
  ])("%s: 'Unavailable:' and no chart", async (_name, impl, message) => {
    mocks.fetchPriceSeries.mockImplementation(impl);
    const data = await loaded();
    expect(data).toEqual({ ok: false, message });

    const { container } = renderPage(data);
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(message);
    expect(container.textContent).toContain("Unavailable:");
    expect(
      container.querySelector('[data-testid="btc-vs-spy-chart"]')
    ).toBeNull();
    expect(container.innerHTML).not.toContain(SENTINEL);
  });

  test("3 years of history: 1Y charts, 10Y is unavailable, 1Y charts again", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker(closes(3)));
    const { container } = renderPage(await loaded());
    const chart = () =>
      container.querySelector('[data-testid="btc-vs-spy-chart"]');

    // US-379: the histogram follows the range, and its availability.
    const histUnavailable = () => {
      const status = screen.getByTestId("btc-vs-spy-status").textContent;
      expect(screen.getByTestId("btc-hist-unavailable")).toHaveTextContent(
        status?.trim() ?? "-"
      );
      expect(screen.queryByTestId("btc-hist-caption")).toBeNull();
      expect(screen.queryByTestId("btc-hist-summary-BTCUSD")).toBeNull();
    };

    // 10Y is the default range.
    expect(rangeButton("10Y")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(
      /^Unavailable: /
    );
    expect(chart()).toBeNull();
    histUnavailable();

    await fireEvent.click(rangeButton("1Y"));
    expect(chart()).not.toBeNull();
    expect(screen.queryByTestId("btc-vs-spy-status")).toBeNull();
    expect(screen.queryByTestId("btc-hist-unavailable")).toBeNull();
    expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent("(1Y)");

    await fireEvent.click(rangeButton("10Y"));
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(
      /^Unavailable: /
    );
    expect(chart()).toBeNull();
    histUnavailable();

    await fireEvent.click(rangeButton("1Y"));
    expect(chart()).not.toBeNull();
  });
});

describe("the chart (metric 5, guardrail 2)", () => {
  test("legend and traces name the basis; no footnote, the method states the basis", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker(closes(11)));
    renderPage(await loaded());

    const legend = screen.getByRole("list", { name: "Legend" });
    expect(legend).toHaveTextContent(BTC_LEGEND);
    expect(legend).toHaveTextContent(SPY_LEGEND);
    // US-396: no footnote under the chart; the Method card names the basis.
    expect(screen.queryByTestId("btc-vs-spy-footnote")).toBeNull();
    expect(screen.getByTestId("btc-vs-spy-note")).toHaveTextContent(
      seriesBasis("price")
    );
    expect(document.body).not.toHaveTextContent(/LM-493|price return/);

    await waitFor(() => expect(mocks.react).toHaveBeenCalled());
    const [, traces, layout] = mocks.react.mock.calls.at(-1)!;
    expect(traces.map((t: { name: string }) => t.name)).toEqual([
      BTC_LEGEND,
      SPY_LEGEND,
    ]);
    // 10Y opens on log.
    expect(layout.yaxis.type).toBe("log");

    await fireEvent.click(scaleButton("Linear"));
    await waitFor(() =>
      expect(mocks.react.mock.calls.at(-1)![2].yaxis.type).toBeUndefined()
    );
    const [, linear] = mocks.react.mock.calls.at(-1)!;
    for (const t of linear) expect(t.name).not.toContain("price return");
  });

  test("every range and scale button recomputes with no request", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker(closes(11)));
    const data = await loaded();
    const reads = mocks.fetchPriceSeries.mock.calls.length;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    renderPage(data);

    const summaries: string[] = [];
    for (const r of ["1Y", "3Y", "5Y", "10Y"]) {
      await fireEvent.click(rangeButton(r));
      expect(rangeButton(r)).toHaveAttribute("aria-pressed", "true");
      // A new range opens on its default scale.
      expect(
        scaleButton(r === "1Y" || r === "3Y" ? "Linear" : "Log")
      ).toHaveAttribute("aria-pressed", "true");
      summaries.push(
        screen.getByTestId("btc-vs-spy-summary").textContent ?? ""
      );
      // US-379: the histogram recomputed for this range, from the same rows.
      expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent(
        `in the selected range (${r})`
      );
      for (const s of ["Linear", "Log"]) {
        await fireEvent.click(scaleButton(s));
        expect(scaleButton(s)).toHaveAttribute("aria-pressed", "true");
      }
    }
    expect(new Set(summaries).size).toBe(4);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.fetchPriceSeries).toHaveBeenCalledTimes(reads);
  });
});

// US-374: the histogram card below the chart. The page has two
// PlotlyCharts, and Vitest draws only the first, so these assert through
// the DOM; src/tests/free-btc-histogram.test.ts renders the card alone.
describe("US-374: the return histogram (metrics 4 and 5)", () => {
  test("BTCUSD unavailable: the histogram slot shows the chart's message, and no histogram", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker({ SPY: closes(3).SPY }));
    const { container } = renderPage(await loaded());
    const message = "Unavailable: no closes are stored for BTCUSD.";
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(message);
    expect(screen.getByTestId("btc-hist-unavailable")).toHaveTextContent(
      message
    );
    expect(
      container.querySelector('[data-testid="btc-spy-hist-plot"]')
    ).toBeNull();
    expect(screen.queryByTestId("btc-hist-caption")).toBeNull();
  });

  test("the caption says one reading is a buy at one day's close held to the latest close", async () => {
    // A Sunday: the latest shared close is Friday's, not today.
    vi.setSystemTime(new Date("2026-12-06T15:00:00Z"));
    mocks.fetchPriceSeries.mockImplementation(byTicker(closes(11)));
    const { container } = renderPage(await loaded());
    const card = screen.getByRole("region", {
      name: "If you had bought on any day: return to today — price",
    });
    const caption = within(card).getByTestId("btc-hist-caption");
    expect(caption).toHaveTextContent(
      /buying at one .*close.*holding to the latest close, Dec 4, 2026\. Basis: price\.$/i
    );
    expect(
      container.querySelector('[data-testid="btc-spy-hist-plot"]')
    ).not.toBeNull();
    expect(screen.queryByTestId("btc-hist-unavailable")).toBeNull();
  });
});

// US-379: the histogram counts the page's selected range. BTCUSD rises to
// a peak 18 months back, then falls, so a 1Y buyer is down far more often
// than a 10Y one; SPY rises throughout.
function peaked(): { BTCUSD: Close[]; SPY: Close[] } {
  const last = Date.parse(`${TODAY}T00:00:00Z`);
  const first = last - Math.round(11 * 365.25) * DAY;
  const peak = last - Math.round(1.5 * 365.25) * DAY;
  const BTCUSD: Close[] = [];
  const SPY: Close[] = [];
  for (let ms = first, i = 0; ms <= last; ms += DAY, i++) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const close =
      ms <= peak
        ? 1_000 * 100 ** ((ms - first) / (peak - first))
        : 100_000 - (70_000 * (ms - peak)) / (last - peak);
    BTCUSD.push({ date, close });
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6) SPY.push({ date, close: 400 + 0.1 * i });
  }
  return { BTCUSD, SPY };
}

describe("US-379: the histogram follows the range selector (metric 2)", () => {
  test("first load counts the chart's default range; 1Y changes the counts, the 'Down today' share and the text", async () => {
    mocks.fetchPriceSeries.mockImplementation(byTicker(peaked()));
    const { container } = renderPage(await loaded());
    const card = () =>
      screen.getByRole("region", {
        name: `${HISTOGRAM_TITLE} — price`,
      });
    const intro = () => within(card()).getByText(/^How often would a buyer/);
    const caption = () => within(card()).getByTestId("btc-hist-caption");
    const btc = () => within(card()).getByTestId("btc-hist-summary-BTCUSD");
    const downShare = () =>
      within(btc())
        .getByText("Buy days down today")
        .nextElementSibling?.textContent?.trim() ?? "";

    // The histogram's range is whichever range button is pressed.
    const pressed = within(screen.getByRole("group", { name: "Range" }))
      .getAllByRole("button")
      .find((b) => b.getAttribute("aria-pressed") === "true");
    const first = pressed?.textContent?.trim() ?? "";
    expect(first).toBe(DEFAULT_RANGE);
    expect(intro()).toHaveTextContent(`in the selected range (${first})`);
    expect(caption()).toHaveTextContent(`in the selected range (${first})`);
    expect(container.innerHTML).not.toContain("last 10 years");
    const firstSummary = btc().textContent;
    const firstShare = downShare();
    expect(firstShare).toMatch(/^\d+ of \d+ \(\d+%\)$/);

    await fireEvent.click(rangeButton("1Y"));
    expect(btc().textContent).not.toBe(firstSummary);
    expect(downShare()).toMatch(/^\d+ of \d+ \(\d+%\)$/);
    expect(downShare()).not.toBe(firstShare);
    expect(intro()).toHaveTextContent("in the selected range (1Y)");
    expect(caption()).toHaveTextContent("in the selected range (1Y)");
    expect(
      within(card()).getByTestId("btc-spy-hist-plot")
    ).toHaveAccessibleName(/in the 1Y range/);

    for (const r of BTC_VS_SPY_RANGES) {
      await fireEvent.click(rangeButton(r));
      expect(intro()).toHaveTextContent(`(${r})`);
      expect(caption()).toHaveTextContent(`(${r})`);
      expect(container.innerHTML).not.toContain("last 10 years");
    }
  });
});

// US-382: the custom date range. The history starts on Thu 2016-12-01, as
// BTCUSD's aligned history does on the host; SPY trades on weekdays.
function since(start: string, end = TODAY): { BTCUSD: Close[]; SPY: Close[] } {
  const BTCUSD: Close[] = [];
  const SPY: Close[] = [];
  const last = Date.parse(`${end}T00:00:00Z`);
  for (
    let ms = Date.parse(`${start}T00:00:00Z`), i = 0;
    ms <= last;
    ms += DAY, i++
  ) {
    const date = new Date(ms).toISOString().slice(0, 10);
    // A wave on a rising line, so every window's returns differ.
    BTCUSD.push({ date, close: 1_000 + 20 * i + 400 * Math.sin(i / 40) });
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6) {
      SPY.push({ date, close: 200 + 0.1 * i + 10 * Math.cos(i / 90) });
    }
  }
  return { BTCUSD, SPY };
}

async function full(): Promise<{ data: BtcVsSpyPageData; dates: string[] }> {
  mocks.fetchPriceSeries.mockImplementation(byTicker(since("2016-12-01")));
  const data = await loaded();
  if (!data.ok) throw new Error(data.message);
  return { data, dates: data.data.rows.map(([d]) => d) };
}

const startHandle = () => screen.getByRole("slider", { name: "Start date" });
const endHandle = () => screen.getByRole("slider", { name: "End date" });
const summary = () =>
  screen.getByTestId("btc-vs-spy-summary").textContent?.trim();
const pressedRange = () =>
  within(screen.getByRole("group", { name: "Range" }))
    .getAllByRole("button")
    .filter((b) => b.getAttribute("aria-pressed") === "true")
    .map((b) => b.textContent?.trim());

/** Drags `handle` to index `value` and lets go. */
async function slide(handle: HTMLElement, value: number) {
  await fireEvent.input(handle, { target: { value: String(value) } });
  await fireEvent.change(handle);
}

describe("US-382: the date-range slider (metric 3)", () => {
  test("its bounds are the first aligned close (Dec 2016) and the latest; each preset moves both handles to its window", async () => {
    const { data, dates } = await full();
    expect(dates[0]).toBe("2016-12-01");
    expect(dates.at(-1)).toBe(TODAY);
    renderPage(data);

    for (const handle of [startHandle(), endHandle()]) {
      expect(handle).toHaveAttribute("min", "0");
      expect(handle).toHaveAttribute("max", String(dates.length - 1));
    }
    const ends = screen.getByTestId("btc-date-range");
    expect(ends).toHaveTextContent("Dec 1, 2016");
    expect(ends).toHaveTextContent("Dec 4, 2026");

    // The default 10Y window starts Sun 2016-12-04, so on Monday's close:
    // its start handle is not on the slider's first date.
    expect(pressedRange()).toEqual([DEFAULT_RANGE]);
    expect(startHandle()).toHaveValue(String(dates.indexOf("2016-12-05")));

    for (const r of BTC_VS_SPY_RANGES) {
      await fireEvent.click(rangeButton(r));
      const first = dates.findIndex((d) => d >= windowStart(TODAY, r));
      expect(startHandle()).toHaveValue(String(first));
      expect(endHandle()).toHaveValue(String(dates.length - 1));
      expect(endHandle()).toHaveAttribute("aria-valuetext", "Dec 4, 2026");
      expect(pressedRange()).toEqual([r]);
      expect(screen.queryByTestId("btc-custom-chip")).toBeNull();
    }
  });

  test.each([
    ["no rows", []],
    ["one row", [[TODAY, 90_000, 600]]],
  ] as const)("%s: no slider, 'Unavailable:', and no throw", (_name, rows) => {
    const { container } = renderPage({
      ok: true,
      data: {
        asOf: TODAY,
        rows: rows.map((r) => [...r]) as [string, number, number][],
      },
    });
    expect(screen.queryAllByRole("slider")).toEqual([]);
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(
      /^Unavailable: /
    );
    expect(
      container.querySelector('[data-testid="btc-vs-spy-chart"]')
    ).toBeNull();
  });
});

describe("US-382: the range in the URL (metric 4, guardrails 2 and 4)", () => {
  test("moving a handle writes ?from=&to= with no request; that URL opens on the same range", async () => {
    const { data, dates } = await full();
    const reads = mocks.fetchPriceSeries.mock.calls.length;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const replace = vi.spyOn(window.history, "replaceState");
    const { unmount } = renderPage(data);

    await slide(startHandle(), 800);
    const from = dates[800];
    expect(replace).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe(`?from=${from}&to=${TODAY}`);
    expect(window.location.search).toMatch(
      /^\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/
    );
    // A custom range: no preset pressed, the Custom chip, and the window's
    // dates name it in the summary, the chart title and the histogram.
    expect(pressedRange()).toEqual([]);
    expect(screen.getByTestId("btc-custom-chip")).toBeInTheDocument();
    const custom = summary();
    expect(custom).toMatch(
      /^[A-Z][a-z]{2} \d{1,2}, \d{4} – Dec 4, 2026: BTCUSD /
    );
    const name = custom?.split(":")[0] ?? "-";
    expect(
      screen.getByRole("heading", {
        name: `Cumulative return, ${name} — price`,
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent(
      `in the selected range (${name})`
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.goto).not.toHaveBeenCalled();
    expect(mocks.fetchPriceSeries).toHaveBeenCalledTimes(reads);
    replace.mockRestore();
    unmount();

    atUrl(`?from=${from}&to=${TODAY}`);
    renderPage(data);
    expect(summary()).toBe(custom);
    expect(startHandle()).toHaveValue("800");
    expect(startHandle()).toHaveAttribute(
      "aria-valuetext",
      name.split(" – ")[0]
    );
    expect(pressedRange()).toEqual([]);
    expect(screen.queryByTestId("btc-link-note")).toBeNull();
  });

  test("a Saturday from opens on the Monday after, with no Unavailable message", async () => {
    const { data } = await full();
    atUrl(`?from=2020-02-29&to=${TODAY}`);
    renderPage(data);
    expect(screen.queryByTestId("btc-vs-spy-status")).toBeNull();
    expect(screen.queryByTestId("btc-link-note")).toBeNull();
    expect(summary()).toMatch(/^Mar 2, 2020 – Dec 4, 2026: /);
    expect(startHandle()).toHaveAttribute("aria-valuetext", "Mar 2, 2020");
  });

  test.each([
    ["month 13", "?from=2020-13-01&to=2026-12-04"],
    ["30 February", "?from=2026-02-30&to=2026-06-30"],
    ["reversed", "?from=2026-06-01&to=2020-03-02"],
    ["from = to", "?from=2024-06-03&to=2024-06-03"],
    ["before the history", "?from=2010-01-01&to=2026-12-04"],
    ["after the latest close", "?from=2020-03-02&to=2027-01-04"],
    ["from only", "?from=2020-03-02"],
    ["to only", "?to=2024-06-03"],
    ["an empty from", "?from=&to=2024-06-03"],
    ["Saturday to Sunday", "?from=2024-06-01&to=2024-06-02"],
  ])(
    "%s: the default 10Y view, a dismissible note, and no throw",
    async (_name, search) => {
      const { data } = await full();
      renderPage(data);
      const bare = summary();
      cleanup();

      atUrl(search);
      expect(() => renderPage(data)).not.toThrow();
      expect(summary()).toBe(bare);
      expect(summary()).toMatch(/^10Y: /);
      expect(pressedRange()).toEqual(["10Y"]);
      const note = screen.getByTestId("btc-link-note");
      expect(note).toHaveTextContent("couldn't be used");
      await fireEvent.click(
        within(note).getByRole("button", { name: "Dismiss" })
      );
      expect(screen.queryByTestId("btc-link-note")).toBeNull();
    }
  );

  test("a custom range on 3Y's days, from a link, equals a bare URL and a 3Y click", async () => {
    // A Sunday: 3Y runs Wed 2023-12-06 to Friday's close, 2026-12-04.
    vi.setSystemTime(new Date("2026-12-06T15:00:00Z"));
    mocks.fetchPriceSeries.mockImplementation(
      byTicker(since("2016-12-01", "2026-12-06"))
    );
    const data = await loaded();
    if (!data.ok) throw new Error(data.message);

    const capture = async () => {
      await waitFor(() => expect(mocks.react).toHaveBeenCalled());
      const [, traces] = mocks.react.mock.calls.at(-1)!;
      return {
        pressed: pressedRange(),
        summary: summary(),
        chart: traces.map((t: { x: unknown; y: unknown }) => [t.x, t.y]),
        hist: screen
          .getByTestId("btc-spy-hist-plot")
          .getAttribute("aria-label"),
        btc: screen.getByTestId("btc-hist-summary-BTCUSD").textContent,
        spy: screen.getByTestId("btc-hist-summary-SPY").textContent,
      };
    };

    atUrl("?from=2023-12-06&to=2026-12-04");
    renderPage(data);
    const linked = await capture();
    cleanup();
    mocks.react.mockClear();

    atUrl();
    renderPage(data);
    await fireEvent.click(rangeButton("3Y"));
    const clicked = await capture();

    expect(linked.pressed).toEqual(["3Y"]);
    expect(linked.summary).toMatch(/^3Y: /);
    expect(linked.hist).toContain("in the 3Y range");
    expect(linked).toEqual(clicked);
  });

  test("a preset click clears ?from=&to=, leaving the bare path; with none, it leaves the URL alone", async () => {
    const { data, dates } = await full();
    atUrl(`?from=${dates[800]}&to=${dates[1500]}`);
    renderPage(data);
    expect(pressedRange()).toEqual([]);

    await fireEvent.click(rangeButton("3Y"));
    expect(window.location.search).toBe("");
    expect(pressedRange()).toEqual(["3Y"]);
    await fireEvent.click(rangeButton("10Y"));
    expect(window.location.pathname).toBe(ROUTE);
    expect(window.location.search).toBe("");
    expect(pressedRange()).toEqual(["10Y"]);

    const replace = vi.spyOn(window.history, "replaceState");
    await fireEvent.click(rangeButton("1Y"));
    expect(replace).not.toHaveBeenCalled();
    replace.mockRestore();
  });

  test("a typed To before From is refused with a message; a valid date applies", async () => {
    const { data } = await full();
    renderPage(data);
    const bare = summary();
    const to = screen.getByLabelText("To");
    await fireEvent.change(to, { target: { value: "2016-12-02" } });
    expect(to).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText(/To must be after From/)).toBeInTheDocument();
    expect(summary()).toBe(bare);
    expect(window.location.search).toBe("");

    await fireEvent.change(screen.getByLabelText("From"), {
      target: { value: "2020-02-29" },
    });
    expect(screen.getByLabelText("To")).not.toHaveAttribute("aria-invalid");
    expect(summary()).toMatch(/^Mar 2, 2020 – Dec 4, 2026: /);
    expect(window.location.search).toBe(`?from=2020-03-02&to=${TODAY}`);
  });
});

// US-383: the "$10k grows to" view. One PlotlyChart serves both views, so
// the mocked Plotly.react's last call is the chart on screen.
const viewButton = (name: string) =>
  within(screen.getByRole("group", { name: "View" })).getByRole("button", {
    name,
  });
type Trace = { name: string; x: string[]; y: number[] };
const lastTraces = (): Trace[] => mocks.react.mock.calls.at(-1)![1];
/** Waits until the chart's last draw is the `view` the page shows: the
 * $10k view's first point is exactly GROWTH_START, a return's is 0% (US-396:
 * both views name their traces with the basis). */
async function drawn(view: "growth" | "return"): Promise<Trace[]> {
  await waitFor(() =>
    expect(lastTraces()?.[0]?.y?.[0] === GROWTH_START).toBe(view === "growth")
  );
  return lastTraces();
}
const card = (ticker: string) =>
  screen.getByTestId(`btc-vs-spy-growth-${ticker}`);

/** The page's own closes in [from, to]: BTCUSD's btcRows, SPY's rows. */
function inWindow(data: BtcVsSpyPageData, from: string, to: string) {
  if (!data.ok) throw new Error(data.message);
  const keep = ([d]: [string, ...number[]]) => d >= from && d <= to;
  return {
    BTCUSD: (data.data.btcRows ?? []).filter(keep),
    SPY: data.data.rows.filter(keep).map(([d, , spy]) => [d, spy] as const),
  };
}

describe("US-383: growth of $10,000 (metrics 1-4, guardrails 2 and 4)", () => {
  test("metric 1: each headline and each line's last point is 10,000 × last ÷ first close in range", async () => {
    const { data } = await full();
    renderPage(data);
    await fireEvent.click(viewButton("$10k grows to"));
    expect(viewButton("$10k grows to")).toHaveAttribute("aria-pressed", "true");
    const traces = await drawn("growth");

    const own = inWindow(data, windowStart(TODAY, DEFAULT_RANGE), TODAY);
    for (const [i, ticker] of (["BTCUSD", "SPY"] as const).entries()) {
      const closes = own[ticker];
      const expected = (10_000 * closes[closes.length - 1][1]) / closes[0][1];
      expect(card(ticker)).toHaveTextContent(usdLabel(expected));
      const y = traces[i].y;
      expect(Math.abs(y[y.length - 1] - expected)).toBeLessThan(0.01);
      expect(y[0]).toBe(10_000);
      expect(traces[i].x).toEqual(closes.map(([d]) => d));
    }
  });

  test("metric 2: a range from a Saturday starts BTCUSD that day and SPY on Monday, each card with its own date", async () => {
    // 1Y before Sun 2025-03-02 is Sat 2024-03-02.
    vi.setSystemTime(new Date("2025-03-02T15:00:00Z"));
    mocks.fetchPriceSeries.mockImplementation(
      byTicker(since("2016-12-01", "2025-03-02"))
    );
    renderPage(await loaded());
    await fireEvent.click(rangeButton("1Y"));
    await fireEvent.click(viewButton("$10k grows to"));
    const traces = await drawn("growth");

    expect(card("BTCUSD")).toHaveTextContent("$10,000 on Sat Mar 2, 2024");
    expect(card("BTCUSD")).not.toHaveTextContent("No BTCUSD close");
    expect(card("SPY")).toHaveTextContent("$10,000 on Mon Mar 4, 2024");
    expect(card("SPY")).toHaveTextContent(
      "No SPY close on Sat Mar 2, 2024. Starts at the next close."
    );
    expect(traces[0].x[0]).toBe("2024-03-02");
    expect(traces[1].x[0]).toBe("2024-03-04");
  });

  test("metric 3: a range change in the $10k view moves both cards and both lines; % return keeps the range", async () => {
    const { data } = await full();
    const reads = mocks.fetchPriceSeries.mock.calls.length;
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    renderPage(data);
    await fireEvent.click(viewButton("$10k grows to"));
    await drawn("growth");
    const before = [card("BTCUSD").textContent, card("SPY").textContent];

    await fireEvent.click(rangeButton("1Y"));
    // 1Y before Fri 2026-12-04 is Thu 2025-12-04: both trade that day.
    const start = windowStart(TODAY, "1Y");
    await waitFor(() => expect(lastTraces()[0].x[0]).toBe(start));
    const traces = lastTraces();
    expect(traces[1].x[0]).toBe(start);
    for (const t of traces) expect(t.y[0]).toBe(10_000);
    expect(card("BTCUSD").textContent).not.toBe(before[0]);
    expect(card("SPY").textContent).not.toBe(before[1]);
    expect(card("BTCUSD")).toHaveTextContent("$10,000 on Thu Dec 4, 2025");
    expect(card("SPY")).toHaveTextContent("$10,000 on Thu Dec 4, 2025");

    await fireEvent.click(viewButton("% return"));
    expect(rangeButton("1Y")).toHaveAttribute("aria-pressed", "true");
    const pct = await drawn("return");
    expect(pct[0].x[0]).toBe(start);
    expect(pct[0].y[0]).toBe(0);
    expect(screen.queryByTestId("btc-vs-spy-growth")).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.fetchPriceSeries).toHaveBeenCalledTimes(reads);
  });

  test("guardrail 2: % return → $10k → % return redraws the same % traces", async () => {
    const { data } = await full();
    renderPage(data);
    const original = JSON.parse(JSON.stringify(await drawn("return")));
    await fireEvent.click(viewButton("$10k grows to"));
    await drawn("growth");
    await fireEvent.click(viewButton("% return"));
    expect(JSON.parse(JSON.stringify(await drawn("return")))).toEqual(original);
  });

  test("guardrail 4: in the $10k view the histogram still follows the range", async () => {
    const { data } = await full();
    renderPage(data);
    await fireEvent.click(viewButton("$10k grows to"));
    await fireEvent.click(rangeButton("3Y"));
    expect(viewButton("$10k grows to")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent(
      "in the selected range (3Y)"
    );
  });

  test("metric 4: the $10k view's note says before fees and taxes and names the SPY series", async () => {
    const { data } = await full();
    renderPage(data);
    expect(screen.queryByTestId("btc-vs-spy-growth-note")).toBeNull();
    await fireEvent.click(viewButton("$10k grows to"));
    const note = screen.getByTestId("btc-vs-spy-growth-note");
    expect(note).toHaveTextContent(/before fees and taxes/i);
    expect(note).toHaveTextContent(SPY_LEGEND);
    expect(note).toHaveTextContent(growthNote("price"));
  });
});

// US-396: the Price / Total return toggle. Four US business days, hand
// numbers: SPY's total return series carries a dividend from Dec 3, so its
// total line ends at +4.0% where price ends at +3.0%. BTCUSD pays none, so
// both its series are the same.
describe("US-396 basis toggle", () => {
  const DATES = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"];
  const series = (values: number[]): Close[] =>
    values.map((close, i) => ({ date: DATES[i], close }));
  const BTCUSD = series([90_000, 91_800, 90_000, 99_000]);
  const PRICE = { BTCUSD, SPY: series([600, 606, 612, 618]) };
  const TOTAL = { BTCUSD, SPY: series([600, 606, 615, 624]) };
  const WINDOW = `?from=${DATES[0]}&to=${DATES[3]}`;

  const totalButton = () =>
    within(screen.getByRole("group", { name: "Show" })).getByRole("button", {
      name: "Total return",
    });
  /** The main chart's last draw (the histogram draws too). */
  const chartTraces = (): Trace[] =>
    mocks.react.mock.calls
      .filter(([el]) => el?.dataset?.testid === "btc-vs-spy-chart")
      .at(-1)?.[1] ?? [];
  const spyY = () => chartTraces()[1]?.y ?? [];
  /** The SPY line equals `want`, a literal array, to 9 dp. */
  const expectSpyY = (want: number[]) => {
    const got = spyY();
    expect(got).toHaveLength(want.length);
    want.forEach((v, i) => expect(got[i]).toBeCloseTo(v, 9));
  };

  async function both(): Promise<ByBasis<BtcVsSpyPageData>> {
    mocks.fetchPriceSeries.mockImplementation(byTicker(PRICE, TOTAL));
    return load();
  }

  beforeEach(() => atUrl(WINDOW));

  test("metric 1: on total, the SPY line is the stubbed total return series and the legend says so", async () => {
    renderPage(await both());
    await waitFor(() => expect(spyY()).toHaveLength(4));
    // Price: 606, 612, 618 over 600, linear scale, in %.
    expectSpyY([0, 1, 2, 3]);

    await fireEvent.click(totalButton());

    // Total: 606, 615, 624 over 600.
    await waitFor(() => expectSpyY([0, 1, 2.5, 4]));
    expect(chartTraces().map((t) => t.name)).toEqual([
      "BTCUSD total return",
      "SPY total return",
    ]);
    const legend = screen.getByRole("list", { name: "Legend" });
    expect(legend).toHaveTextContent("SPY total return");
    expect(legend).toHaveTextContent("BTCUSD total return");
    expect(legend).not.toHaveTextContent(/price/);
  });

  test("metric 2: one click switches the chart, the histogram and every label together", async () => {
    renderPage(await both());
    const name = "Dec 1, 2026 – Dec 4, 2026";
    expect(screen.getByTestId("btc-vs-spy-summary")).toHaveTextContent(
      `${name}: BTCUSD +10.0%, SPY +3.0%.`
    );
    const spyHist = () => screen.getByTestId("btc-hist-summary-SPY");
    // Bought Dec 1 at 600, SPY is up 3.0% (price) to Dec 4's 618.
    expect(spyHist()).toHaveTextContent("+3.0%");

    await fireEvent.click(totalButton());

    expect(totalButton()).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("heading", {
        name: `Cumulative return, ${name} — total return`,
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("btc-vs-spy-summary")).toHaveTextContent(
      `${name}: BTCUSD +10.0%, SPY +4.0%.`
    );
    expect(screen.getByTestId("btc-vs-spy-chart")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("BTCUSD total return and SPY total return")
    );
    // The histogram: its title, chart label and caption, and its bars and
    // figures from the total series.
    expect(
      screen.getByRole("region", {
        name: `${HISTOGRAM_TITLE} — total return`,
      })
    ).toBeInTheDocument();
    expect(screen.getByTestId("btc-spy-hist-plot")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Buy-to-today returns (total return)")
    );
    expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent(
      "Basis: total return."
    );
    expect(spyHist()).toHaveTextContent("+4.0%");
    expect(screen.getByTestId("btc-vs-spy-note")).toHaveTextContent(
      seriesBasis("total")
    );
    expect(document.body.textContent).not.toMatch(/— price|Basis: price/);

    // The $10k view on total names the same basis.
    await fireEvent.click(viewButton("$10k grows to"));
    const note = screen.getByTestId("btc-vs-spy-growth-note");
    expect(note).toHaveTextContent(growthNote("total"));
    await waitFor(() =>
      expect(chartTraces().map((t) => t.name)).toEqual([
        "BTCUSD total return",
        "SPY total return",
      ])
    );
    expect(card("SPY")).toHaveTextContent("$10,400.00");
  });

  test("metric 2: the toggle keeps the date range, the URL and the view", async () => {
    renderPage(await both());
    await fireEvent.click(viewButton("$10k grows to"));
    await fireEvent.click(totalButton());
    expect(window.location.search).toBe(WINDOW);
    expect(screen.getByTestId("btc-custom-chip")).toBeInTheDocument();
    expect(viewButton("$10k grows to")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("btc-vs-spy-summary")).toHaveTextContent(
      /^Dec 1, 2026 – Dec 4, 2026: /
    );
  });

  test("metric 4: no LM-493 footnote on either basis", async () => {
    renderPage(await both());
    expect(screen.queryByText(/LM-493/)).toBeNull();
    expect(screen.queryByTestId("btc-vs-spy-footnote")).toBeNull();
    await fireEvent.click(totalButton());
    expect(screen.queryByText(/LM-493/)).toBeNull();
    expect(screen.queryByTestId("btc-vs-spy-footnote")).toBeNull();
  });

  test("guardrail 1: total unavailable shows its reason, never the price series", async () => {
    const data = await both();
    const message =
      "Unavailable: the price service could not be read (12 UNIMPLEMENTED).";
    const { container } = renderPage({
      price: data.price,
      total: { ok: false, message },
    });
    await fireEvent.click(totalButton());
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(message);
    expect(screen.getByTestId("btc-hist-unavailable")).toHaveTextContent(
      message
    );
    expect(
      container.querySelector('[data-testid="btc-vs-spy-chart"]')
    ).toBeNull();
    expect(screen.queryByRole("list", { name: "Legend" })).toBeNull();
    expect(screen.queryByTestId("btc-vs-spy-summary")).toBeNull();
  });
});
