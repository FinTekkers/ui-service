/**
 * US-367 metrics 3 and 4: /free/sigma-moves's "How choppy is the market?"
 * panel. The real route load reads SPY once for both the sigma chart and
 * the panel and sends per-week values only; the panel's own 1Y / 5Y / All
 * switch (US-369: default All, kept in ?chop=, independent of the sigma
 * chart's range) draws only that range's weeks; the Latest line and the three
 * cards show values from the series; a failed SPY read makes the panel
 * unavailable while the sigma chart still draws (TQQQ); the note renders
 * the basis sentence (US-396: the page's Price / Total return toggle picks
 * the panel's basis; free-sigma-page.test.ts covers the switch).
 */
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import chopFixture from "./fixtures/chop-spy-adjusted-2026-11-28.json";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  fetchPriceSeries: vi.fn(),
  goto: vi.fn(),
  react: vi.fn(),
  relayout: vi.fn(),
  purge: vi.fn(),
}));

// The GetPriceSeries read; the per-request memo stays real.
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
import { load } from "../routes/free/sigma-moves/+page.server";
import Page from "../routes/free/sigma-moves/+page.svelte";
import { dateLabel } from "$lib/free/etf";
import type { Close, SigmaPageData } from "$lib/free/sigma";
import { seriesBasis, type ByBasis } from "$lib/free/basis";
import {
  CHOP_BEAR,
  CHOP_MOVE,
  CHOP_STREAK,
  CHOP_TITLE,
  type ChopData,
  type ChopSection,
  type ChopWeek,
} from "$lib/free/chop";

const SENTINEL = "sentinel-chop-key";
const page = appPage as unknown as Writable<{ url: URL }>;

const fixture = chopFixture as unknown as { closes: [string, number][] };
const SPY: Close[] = fixture.closes.map(([date, close]) => ({ date, close }));
// TQQQ only needs enough closes for its sigma chart.
const TQQQ: Close[] = SPY.slice(-400);

function plus(from: string, n: number): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Fridays 2019-01-04 … 2026-11-27. Counts cycle 0–9; the week ending
 * 2022-10-14 peaks at 11; 2022 is a bear; the last three weeks are the
 * streak (−2.7%, +2.6%, −8.6%), and the latest count is 5.
 */
function handWeeks(streak = true): ChopWeek[] {
  const out: ChopWeek[] = [];
  let i = 0;
  for (let d = "2019-01-04"; d <= "2026-11-27"; d = plus(d, 7), i++) {
    const count = d === "2022-10-14" ? 11 : i % 10;
    out.push([d, count, d.startsWith("2022-") ? CHOP_BEAR : 0, 0.004]);
  }
  const tail: [number, number][] = [
    [-0.027, 3],
    [0.0259, 4],
    [-0.0861, 5],
  ];
  tail.forEach(([ret, count], k) => {
    const w = out[out.length - 3 + k];
    out[out.length - 3 + k] = [
      w[0],
      count,
      CHOP_MOVE | (streak ? CHOP_STREAK : 0),
      ret,
    ];
  });
  if (!streak) out[out.length - 1] = [out[out.length - 1][0], 5, 0, 0.004];
  return out;
}

const NOW = { high: "2026-10-06", fall: 0.0652 };
const okChop = (weeks = handWeeks()): ChopSection => ({
  ok: true,
  data: { weeks, now: NOW } satisfies ChopData,
});

/** One series as both bases. */
const both = (closes: Close[]): ByBasis<Close[]> => ({
  price: closes,
  total: closes,
});

/** A single chop section is shown under both bases. */
function renderPage(
  data: SigmaPageData & { chop?: ChopSection | ByBasis<ChopSection> }
) {
  const chop =
    data.chop && "ok" in data.chop
      ? { price: data.chop, total: data.chop }
      : data.chop;
  return render(Page, { props: { data: { ...data, chop } } });
}

/** The chop panel's title, with any basis after it. */
const CHOP_REGION = new RegExp(`^${CHOP_TITLE.replace(/[?]/g, "\\?")}`);

/** The figure the chop chart's last Plotly.react call drew. */
function chopPlot() {
  const call = mocks.react.mock.calls
    .filter(([el]) => el?.dataset?.testid === "chop-spy-plot")
    .at(-1);
  if (!call) throw new Error("the chop chart was not drawn");
  const [, traces, layout] = call;
  return { traces, layout };
}

const ms = (v: string) => Date.parse(`${v.replace(" ", "T")}Z`);

beforeEach(() => {
  vi.clearAllMocks();
  page.set({ url: new URL("http://localhost/free/sigma-moves") });
  // goto moves the page store, as SvelteKit's does.
  mocks.goto.mockImplementation(async (href: string) => {
    page.set({ url: new URL(href, "http://localhost") });
  });
  mocks.react.mockImplementation(async (el: { on?: unknown }) => {
    el.on = vi.fn();
  });
});

afterEach(() => {
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe("the route load (guardrails 1 and 2)", () => {
  test("SPY is read once for both the sigma chart and the panel; TQQQ once", async () => {
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    mocks.fetchPriceSeries.mockImplementation(async (t: string) =>
      both(t === "SPY" ? SPY : TQQQ)
    );
    const data = await load();
    expect(mocks.fetchPriceSeries.mock.calls).toEqual([
      ["SPY", SENTINEL, undefined],
      ["TQQQ", SENTINEL, undefined],
    ]);
    expect(data.chop.price.ok).toBe(true);
    expect(data.chop.total.ok).toBe(true);
    expect(data.funds.every((f) => f.series.price.ewma.ok)).toBe(true);
  });

  test("the browser gets weeks of [date, count, flag, return] and `now` only, no closes", async () => {
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    mocks.fetchPriceSeries.mockImplementation(async (t: string) =>
      both(t === "SPY" ? SPY : TQQQ)
    );
    const chop = (await load()).chop.price;
    if (!chop.ok) throw new Error(chop.message);
    expect(Object.keys(chop.data)).toEqual(["weeks", "now"]);
    expect(Object.keys(chop.data.now)).toEqual(["high", "fall"]);
    expect(chop.data.weeks.length).toBeLessThan(SPY.length / 4);
    for (const w of chop.data.weeks) {
      expect(w).toHaveLength(4);
      expect(w[0]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Number.isInteger(w[1])).toBe(true);
      expect(Number.isInteger(w[2])).toBe(true);
      expect(typeof w[3]).toBe("number");
    }
    expect(chop.data.weeks.at(-1)).toEqual(["2026-11-27", 4, 3, 0.0558]);
    const json = JSON.stringify(chop);
    expect(json).not.toContain('"close"');
    expect(json).not.toContain(SENTINEL);
  });

  test("an unset key makes the panel unavailable with the sigma chart's wording", async () => {
    mocks.fetchPriceSeries.mockResolvedValue(both(SPY));
    const chop = (await load()).chop.price;
    expect(chop).toEqual({
      ok: false,
      message: "Unavailable: price data is not configured on this server.",
    });
    expect(mocks.fetchPriceSeries).not.toHaveBeenCalled();
  });
});

describe("metric 3: a failed SPY read", () => {
  test("the panel is unavailable, SPY's sigma panel gives its reason, and TQQQ's sigma chart draws", async () => {
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    mocks.fetchPriceSeries.mockImplementation(async (t: string) => {
      if (t === "SPY") throw new Error("14 UNAVAILABLE: broker down");
      return both(TQQQ);
    });
    const data = await load();
    const reason =
      "Unavailable: the price service could not be read (14 UNAVAILABLE: broker down).";
    expect(data.chop.price).toEqual({ ok: false, message: reason });
    expect(data.chop.total).toEqual({ ok: false, message: reason });
    expect(data.funds.map((f) => f.ticker)).toEqual(["SPY", "TQQQ"]);

    renderPage(data);
    const panel = screen.getByRole("region", { name: CHOP_REGION });
    expect(within(panel).getByText(reason)).toBeInTheDocument();
    expect(screen.queryByTestId("chop-latest")).toBeNull();
    expect(screen.queryByTestId("chop-cards")).toBeNull();
    expect(screen.queryByTestId("chop-spy-plot")).toBeNull();

    const spy = screen.getByRole("region", {
      name: /^SPDR S&P 500 ETF Trust \(SPY\) — /,
    });
    expect(within(spy).getByText(reason)).toBeInTheDocument();
    // The panel sits below the sigma chart, outside its section.
    expect(
      spy.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(spy.contains(panel)).toBe(false);

    await fireEvent.click(screen.getByRole("button", { name: "TQQQ" }));
    const tqqq = screen.getByRole("region", {
      name: /^ProShares UltraPro QQQ \(TQQQ\) — /,
    });
    expect(within(tqqq).getByRole("img")).toHaveAttribute(
      "data-testid",
      "sigma-tqqq-plot"
    );
    await waitFor(() =>
      expect(
        mocks.react.mock.calls.some(
          ([el]) => el?.dataset?.testid === "sigma-tqqq-plot"
        )
      ).toBe(true)
    );
  });

  test("with no chop section in the data, no panel is drawn", () => {
    renderPage({ funds: [] });
    expect(screen.queryByRole("region", { name: CHOP_REGION })).toBeNull();
  });
});

/** The panel's own range buttons (US-369). */
const chopGroup = () => screen.getByRole("group", { name: "Chop range" });
const chopButton = (name: string) =>
  within(chopGroup()).getByRole("button", { name });
const sigmaButton = (name: string) =>
  within(screen.getByRole("group", { name: "Range" })).getByRole("button", {
    name,
  });

describe("metric 3: the 1Y / 5Y / All switch", () => {
  test("each range draws only its weeks, with the shading inside them", async () => {
    const weeks = handWeeks();
    renderPage({ funds: [], chop: okChop(weeks) });
    await waitFor(() => chopPlot());
    const expected = {
      "1Y": weeks.filter(([d]) => d > "2025-11-27"),
      "5Y": weeks.filter(([d]) => d > "2021-11-27"),
      All: weeks,
    };
    expect(expected["1Y"]).toHaveLength(53);

    for (const range of ["5Y", "All", "1Y"] as const) {
      await fireEvent.click(chopButton(range));
      await waitFor(() =>
        expect(chopPlot().traces[0].x).toEqual(expected[range].map(([d]) => d))
      );
      const { traces, layout } = chopPlot();
      expect(traces[0]).toMatchObject({ type: "bar" });
      expect(traces[0].y).toEqual(expected[range].map(([, c]) => c));
      const first = ms(`${expected[range][0][0]} 00:00:00`);
      for (const s of layout.shapes) {
        expect(ms(s.x0)).toBeGreaterThanOrEqual(first - 3.5 * 86_400_000);
      }
      // 2022's bear: shaded at 5Y and All, outside 1Y.
      expect(layout.shapes).toHaveLength(range === "1Y" ? 0 : 1);
      expect(layout.yaxis.range).toEqual([0, 12]);
      expect(
        screen.getByRole("img", { name: new RegExp(`, ${range}: `) })
      ).toHaveAttribute("data-testid", "chop-spy-plot");
    }
  });

  test("each bar's tooltip gives its return and its count of 13", async () => {
    renderPage({ funds: [], chop: okChop() });
    await waitFor(() => chopPlot());
    const bar = chopPlot().traces[0];
    expect(bar.customdata.at(-1)).toEqual(["−8.6%"]);
    expect(bar.hovertemplate).toContain("Return: %{customdata[0]}");
    expect(bar.hovertemplate).toContain("%{y} of 13 weeks moved 2.5%+");
  });
});

describe("US-369 metric 1: the panel's own 1Y / 5Y / All buttons", () => {
  test("sit in the panel's header, default to All, and each shows its weeks", async () => {
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    mocks.fetchPriceSeries.mockImplementation(async (t: string) =>
      both(t === "SPY" ? SPY : TQQQ)
    );
    const chop = (await load()).chop.price;
    if (!chop.ok) throw new Error(chop.message);
    const weeks = chop.data.weeks;
    // The panel alone: with the sigma chart too, Vitest hands the second
    // PlotlyChart's import() the real plotly.js-dist. Metric 2 covers both.
    renderPage({ funds: [], chop });

    const panel = screen.getByRole("region", { name: CHOP_REGION });
    expect(panel.contains(chopGroup())).toBe(true);
    const buttons = within(chopGroup()).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["1Y", "5Y", "All"]);
    expect(chopButton("All")).toHaveAttribute("aria-pressed", "true");
    expect(chopButton("1Y")).toHaveAttribute("aria-pressed", "false");
    expect(chopButton("5Y")).toHaveAttribute("aria-pressed", "false");
    // Styled like the sigma chart's range buttons.
    for (const b of buttons) expect(b).toHaveClass("toggle");
    expect(chopGroup()).toHaveClass("group");

    // All: every week since the first full 13-week window.
    await waitFor(() =>
      expect(chopPlot().traces[0].x).toEqual(weeks.map(([d]) => d))
    );
    const last = weeks[weeks.length - 1][0];
    expect(last).toBe("2026-11-27");
    expect(screen.getByText(/^Weekly, /)).toHaveTextContent(
      `Weekly, ${dateLabel(weeks[0][0])} to Nov 27, 2026.`
    );

    const counts: Record<string, number> = {};
    for (const range of ["1Y", "5Y", "All"] as const) {
      await fireEvent.click(chopButton(range));
      await waitFor(() =>
        expect(chopButton(range)).toHaveAttribute("aria-pressed", "true")
      );
      const x: string[] = chopPlot().traces[0].x;
      counts[range] = x.length;
      expect(x.at(-1)).toBe(last);
    }
    // About 52 and 261 weeks; All is the whole series.
    expect(counts["1Y"]).toBeGreaterThanOrEqual(52);
    expect(counts["1Y"]).toBeLessThanOrEqual(53);
    expect(counts["5Y"]).toBeGreaterThanOrEqual(260);
    expect(counts["5Y"]).toBeLessThanOrEqual(262);
    expect(counts.All).toBe(weeks.length);
  });

  test("choosing a range keeps it in ?chop=, and All drops the parameter", async () => {
    page.set({ url: new URL("http://localhost/free/sigma-moves?method=100d") });
    renderPage({ funds: [], chop: okChop() });
    await fireEvent.click(chopButton("5Y"));
    expect(mocks.goto).toHaveBeenLastCalledWith(
      "/free/sigma-moves?method=100d&chop=5y",
      { keepFocus: true, noScroll: true, replaceState: true }
    );
    await fireEvent.click(chopButton("All"));
    expect(mocks.goto).toHaveBeenLastCalledWith(
      "/free/sigma-moves?method=100d",
      { keepFocus: true, noScroll: true, replaceState: true }
    );
  });
});

describe("US-369 metric 2: the two range switches are independent", () => {
  // With both charts on the page, Vitest gives the second PlotlyChart the
  // real plotly.js-dist, so the panel is read from its caption, Latest line
  // and buttons; the sigma chart from its Plotly.react calls.
  test("the sigma range leaves the panel unchanged, and the panel's range leaves the sigma chart unchanged", async () => {
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    mocks.fetchPriceSeries.mockImplementation(async (t: string) =>
      both(t === "SPY" ? SPY : TQQQ)
    );
    const data = await load();
    if (!data.chop.price.ok) throw new Error(data.chop.price.message);
    const weeks = data.chop.price.data.weeks;
    renderPage(data);
    const sigmaCalls = () =>
      mocks.react.mock.calls.filter(
        ([el]) => el?.dataset?.testid === "sigma-spy-plot"
      );
    const sigmaX = (): string[] => sigmaCalls().at(-1)?.[1][0].x ?? [];
    const caption = () =>
      screen.getByText(/^Weekly, /).textContent?.match(/^Weekly, [^.]*\./)?.[0];
    const latest = () => screen.getByTestId("chop-latest").textContent;
    await waitFor(() => expect(sigmaX().length).toBeGreaterThan(0));
    const allCaption = `Weekly, ${dateLabel(weeks[0][0])} to Nov 27, 2026.`;
    expect(caption()).toBe(allCaption);
    const chopLatest = latest();

    // The sigma chart's 5Y moves the sigma chart only.
    const sigma1Y = sigmaX();
    await fireEvent.click(sigmaButton("5Y"));
    await waitFor(() =>
      expect(sigmaX().length).toBeGreaterThan(sigma1Y.length)
    );
    expect(sigmaButton("5Y")).toHaveAttribute("aria-pressed", "true");
    expect(chopButton("All")).toHaveAttribute("aria-pressed", "true");
    expect(chopButton("5Y")).toHaveAttribute("aria-pressed", "false");
    expect(caption()).toBe(allCaption);
    expect(latest()).toBe(chopLatest);
    expect(mocks.goto).not.toHaveBeenCalled();

    // The panel's 1Y moves the panel only.
    const sigma5Y = sigmaX();
    const drawn = sigmaCalls().length;
    const summary = screen.getByTestId("sigma-summary").textContent;
    await fireEvent.click(chopButton("1Y"));
    await waitFor(() =>
      expect(chopButton("1Y")).toHaveAttribute("aria-pressed", "true")
    );
    const year = weeks.filter(([d]) => d > "2025-11-27");
    expect(caption()).toBe(`Weekly, ${dateLabel(year[0][0])} to Nov 27, 2026.`);
    expect(latest()).toBe(chopLatest);
    expect(sigmaCalls()).toHaveLength(drawn);
    expect(sigmaX()).toEqual(sigma5Y);
    expect(sigmaButton("5Y")).toHaveAttribute("aria-pressed", "true");
    expect(sigmaButton("1Y")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByTestId("sigma-summary").textContent).toBe(summary);
  });
});

describe("US-369 metric 3: ?chop= opens the panel's range", () => {
  test("?chop=1y opens on 1Y", async () => {
    page.set({ url: new URL("http://localhost/free/sigma-moves?chop=1y") });
    const weeks = handWeeks();
    renderPage({ funds: [], chop: okChop(weeks) });
    expect(chopButton("1Y")).toHaveAttribute("aria-pressed", "true");
    expect(chopButton("All")).toHaveAttribute("aria-pressed", "false");
    await waitFor(() =>
      expect(chopPlot().traces[0].x).toEqual(
        weeks.filter(([d]) => d > "2025-11-27").map(([d]) => d)
      )
    );
  });

  test("?chop=5y opens on 5Y", () => {
    page.set({ url: new URL("http://localhost/free/sigma-moves?chop=5y") });
    renderPage({ funds: [], chop: okChop() });
    expect(chopButton("5Y")).toHaveAttribute("aria-pressed", "true");
  });

  test.each(["bogus", "", "10y", "1Y", "ALL"])(
    "?chop=%s falls back to All",
    async (raw) => {
      page.set({
        url: new URL(`http://localhost/free/sigma-moves?chop=${raw}`),
      });
      const weeks = handWeeks();
      renderPage({ funds: [], chop: okChop(weeks) });
      expect(chopButton("All")).toHaveAttribute("aria-pressed", "true");
      await waitFor(() =>
        expect(chopPlot().traces[0].x).toEqual(weeks.map(([d]) => d))
      );
    }
  );
});

describe("metric 4: the Latest line and the three cards", () => {
  test("show the computed values, the same in every range", async () => {
    renderPage({ funds: [], chop: okChop() });
    for (const range of ["1Y", "5Y", "All"]) {
      await fireEvent.click(chopButton(range));
      expect(screen.getByTestId("chop-latest")).toHaveTextContent(
        "Latest: 5 of the last 13 weeks moved 2.5% or more (week ending Nov 27, 2026)."
      );
      const cards = within(screen.getByTestId("chop-cards")).getAllByRole(
        "listitem"
      );
      expect(cards).toHaveLength(3);
      const streak = screen.getByTestId("chop-card-streak");
      expect(within(streak).getByRole("heading")).toHaveTextContent(
        "Current streak"
      );
      expect(streak).toHaveTextContent("3 weeks");
      expect(streak).toHaveTextContent("−2.7%, +2.6%, −8.6%");
      const peak = screen.getByTestId("chop-card-peak");
      expect(within(peak).getByRole("heading")).toHaveTextContent("2022 peak");
      expect(peak).toHaveTextContent("11 of 13 weeks");
      expect(peak).toHaveTextContent("Week ending Oct 14, 2022.");
      const bear = screen.getByTestId("chop-card-bear");
      expect(within(bear).getByRole("heading")).toHaveTextContent(
        "Now vs the 20% bear threshold"
      );
      expect(bear).toHaveTextContent("6.5% below the high");
      expect(bear).toHaveTextContent(
        "The high was Oct 6, 2026; a bear market is a 20% fall."
      );
    }
  });

  test("with no current streak, the card says so and lists no moves", () => {
    renderPage({ funds: [], chop: okChop(handWeeks(false)) });
    const streak = screen.getByTestId("chop-card-streak");
    expect(streak).toHaveTextContent("No current streak");
    expect(streak).toHaveTextContent("The latest week moved less than 2.5%.");
    expect(streak.textContent).not.toMatch(/[−+]\d/);
  });

  test("with no 2022 weeks, the peak card says so", () => {
    const weeks = handWeeks().filter(([d]) => d >= "2023-01-01");
    renderPage({ funds: [], chop: okChop(weeks) });
    expect(screen.getByTestId("chop-card-peak")).toHaveTextContent(
      "No 2022 weeks"
    );
  });
});

describe("guardrail 4: the method note's price basis", () => {
  test("renders the basis sentence from seriesBasis, under a heading without 'Method'", () => {
    renderPage({ funds: [], chop: okChop() });
    const note = screen.getByTestId("chop-note");
    expect(note).toHaveTextContent(seriesBasis("price"));
    expect(note).toHaveTextContent(
      "Series: price from the Fintekkers valuation service: daily closes adjusted for splits, with no dividends."
    );
    expect(note).toHaveTextContent("2.5% or more, up or down");
    expect(note).toHaveTextContent("trailing 13");
    expect(note).toHaveTextContent("20% or more from a high, on daily closes");
    expect(within(note).getByRole("heading")).toHaveTextContent(
      "How this panel is counted"
    );
    expect(note.closest("[role=region], section")).not.toHaveAccessibleName(
      /method/i
    );
  });

  test("the panel's sources never copy the price-basis wording", () => {
    for (const file of [
      "src/components/free/sigma/ChopPanel.svelte",
      "src/lib/free/chop.ts",
      "src/lib/server/free-chop.ts",
    ]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /adjusted for dividends/i
      );
    }
  });
});
