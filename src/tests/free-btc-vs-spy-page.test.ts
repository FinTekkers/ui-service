/**
 * US-373 metrics 1, 4 and 5 and the guardrails: /free/btc-vs-spy's route
 * load and page, with the broker fetch (fetchClosesByTicker) mocked. One
 * load reads BTCUSD and SPY once each, at most 10 years back; a missing or
 * incomplete series makes the page "Unavailable:" with no chart; the range
 * and scale buttons recompute in the browser with no request.
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchClosesByTicker: vi.fn(),
  react: vi.fn(),
  relayout: vi.fn(),
  purge: vi.fn(),
}));

// Keep the real PriceHistoryIncompleteError; mock only the broker fetch.
vi.mock("$lib/server/closes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/closes")>()),
  fetchClosesByTicker: mocks.fetchClosesByTicker,
}));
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

import { PriceHistoryIncompleteError } from "$lib/server/closes";
import { load } from "../routes/free/btc-vs-spy/+page.server";
import Page from "../routes/free/btc-vs-spy/+page.svelte";
import {
  BTC_LEGEND,
  LM_493_URL,
  SPY_LEGEND,
  type BtcVsSpyPageData,
  type Close,
} from "$lib/free/btcVsSpy";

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

function byTicker(fixture: Record<string, Close[]>) {
  return async (ticker: string) => fixture[ticker] ?? [];
}

async function loaded(): Promise<BtcVsSpyPageData> {
  return load();
}

function renderPage(data: BtcVsSpyPageData) {
  return render(Page, { props: { data } });
}

const rangeButton = (name: string) =>
  within(screen.getByRole("group", { name: "Range" })).getByRole("button", {
    name,
  });
const scaleButton = (name: string) =>
  within(screen.getByRole("group", { name: "Scale" })).getByRole("button", {
    name,
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${TODAY}T15:00:00Z`));
  process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
  mocks.fetchClosesByTicker.mockReset();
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
  const TEN_YEARS_MS = 10 * 365.25 * DAY;

  test.each([
    ["today", TODAY],
    ["a leap day", "2028-02-29"],
  ])(
    "on %s: one BTCUSD read and one SPY read, each at most 10 years",
    async (_name, asOf) => {
      vi.setSystemTime(new Date(`${asOf}T15:00:00Z`));
      mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(3)));

      await loaded();

      const calls = mocks.fetchClosesByTicker.mock.calls;
      expect(calls).toHaveLength(2);
      expect(calls.map((c) => c[0]).sort()).toEqual(["BTCUSD", "SPY"]);
      for (const [, key, range] of calls) {
        expect(key).toBe(SENTINEL);
        expect(range.end).toBe(asOf);
        const span = Date.parse(range.end) - Date.parse(range.start);
        expect(span).toBeGreaterThan(0);
        expect(span).toBeLessThanOrEqual(TEN_YEARS_MS);
        const y = Number(asOf.slice(0, 4)) - 10;
        expect(range.start >= `${y}${asOf.slice(4)}`).toBe(true);
      }
    }
  );

  test("the payload is aligned rows, never the key", async () => {
    mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(1)));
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
    expect(mocks.fetchClosesByTicker).not.toHaveBeenCalled();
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
    mocks.fetchClosesByTicker.mockImplementation(impl);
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
    mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(3)));
    const { container } = renderPage(await loaded());
    const chart = () =>
      container.querySelector('[data-testid="btc-vs-spy-chart"]');

    // 10Y is the default range.
    expect(rangeButton("10Y")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(
      /^Unavailable: /
    );
    expect(chart()).toBeNull();

    await fireEvent.click(rangeButton("1Y"));
    expect(chart()).not.toBeNull();
    expect(screen.queryByTestId("btc-vs-spy-status")).toBeNull();

    await fireEvent.click(rangeButton("10Y"));
    expect(screen.getByTestId("btc-vs-spy-status")).toHaveTextContent(
      /^Unavailable: /
    );
    expect(chart()).toBeNull();

    await fireEvent.click(rangeButton("1Y"));
    expect(chart()).not.toBeNull();
  });
});

describe("the chart (metric 5, guardrail 2)", () => {
  test("legend, traces and footnote say 'price return'; the footnote links LM-493", async () => {
    mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(11)));
    renderPage(await loaded());

    const legend = screen.getByRole("list", { name: "Legend" });
    expect(legend).toHaveTextContent(BTC_LEGEND);
    expect(legend).toHaveTextContent(SPY_LEGEND);
    const footnote = screen.getByTestId("btc-vs-spy-footnote");
    expect(footnote).toHaveTextContent("Yahoo");
    expect(
      within(footnote).getByRole("link", { name: "LM-493" })
    ).toHaveAttribute("href", LM_493_URL);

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
    for (const t of linear) expect(t.name).toContain("price return");
  });

  test("every range and scale button recomputes with no request", async () => {
    mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(11)));
    const data = await loaded();
    const reads = mocks.fetchClosesByTicker.mock.calls.length;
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
      for (const s of ["Linear", "Log"]) {
        await fireEvent.click(scaleButton(s));
        expect(scaleButton(s)).toHaveAttribute("aria-pressed", "true");
      }
    }
    expect(new Set(summaries).size).toBe(4);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mocks.fetchClosesByTicker).toHaveBeenCalledTimes(reads);
  });
});

// US-374: the histogram card below the chart. The page has two
// PlotlyCharts, and Vitest draws only the first, so these assert through
// the DOM; src/tests/free-btc-histogram.test.ts renders the card alone.
describe("US-374: the return histogram (metrics 4 and 5)", () => {
  test("BTCUSD unavailable: the histogram slot shows the chart's message, and no histogram", async () => {
    mocks.fetchClosesByTicker.mockImplementation(
      byTicker({ SPY: closes(3).SPY })
    );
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
    mocks.fetchClosesByTicker.mockImplementation(byTicker(closes(11)));
    const { container } = renderPage(await loaded());
    const card = screen.getByRole("region", {
      name: "If you had bought on any day: return to today",
    });
    const caption = within(card).getByTestId("btc-hist-caption");
    expect(caption).toHaveTextContent(
      /buying at one .*close.*holding to the latest close, Dec 4, 2026\.$/i
    );
    expect(
      container.querySelector('[data-testid="btc-spy-hist-plot"]')
    ).not.toBeNull();
    expect(screen.queryByTestId("btc-hist-unavailable")).toBeNull();
  });
});
