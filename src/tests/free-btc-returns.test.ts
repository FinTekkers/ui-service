/**
 * US-374 metrics 1–3: /free/btc-vs-spy's buy-to-today readings, their
 * shared log-spaced buckets and the histogram's Plotly spec. Each expected
 * reading is worked out here from the fixture's closes, not from the code
 * under test. US-379: the readings follow the page's selected range, on
 * the chart's window (rangeWindow).
 */
import { describe, expect, test } from "vitest";
import {
  BTC_VS_SPY_RANGES,
  alignBtcSpy,
  presetWindow,
  rebaseReturns,
  windowStart,
  type AlignedClose,
  type Close,
} from "$lib/free/btcVsSpy";
import { BEAR_FILL, histogramSpec } from "$lib/free/charts";
import {
  HISTOGRAM_Y_TITLE,
  bucketReturns,
  buyToTodayReturns,
  edgeAt,
  histogramBuckets,
  logEdges,
  returnSummary,
  type BuyToToday,
} from "$lib/free/returns";

// Latest close Mon 2026-12-07, so the 10Y cutoff is Wed 2016-12-07.
const LATEST = "2026-12-07";
const BTC_LATEST = 90_000;
const SPY_LATEST = 600;

const BTC: Close[] = [
  { date: "2016-12-06", close: 750 }, // one day before the cutoff
  { date: "2016-12-07", close: 760 }, // exactly on the cutoff
  { date: "2020-03-14", close: 5_200 }, // a Saturday: no SPY close
  { date: "2020-03-16", close: 5_000 }, // SPY has a gap here
  { date: "2020-03-17", close: NaN }, // non-finite BTCUSD close
  { date: "2020-03-18", close: 5_300 },
  { date: "2021-11-10", close: 120_000 }, // a loss: above the latest
  { date: "2024-01-10", close: 46_000 },
  { date: LATEST, close: BTC_LATEST },
];
const SPY: Close[] = [
  { date: "2016-12-06", close: 221 },
  { date: "2016-12-07", close: 224 },
  { date: "2020-03-17", close: 252 },
  { date: "2020-03-18", close: 0 }, // a close of 0
  { date: "2021-11-10", close: 465 },
  { date: "2024-01-10", close: 476 },
  { date: LATEST, close: SPY_LATEST },
];

const KEPT: [string, number, number][] = [
  ["2016-12-07", 760, 224],
  ["2021-11-10", 120_000, 465],
  ["2024-01-10", 46_000, 476],
  [LATEST, BTC_LATEST, SPY_LATEST],
];

/** The readings, or a failed test with the unavailable message. */
function ok<T>(s: { ok: true; data: T } | { ok: false; message: string }): T {
  if (!s.ok) throw new Error(s.message);
  return s.data;
}

describe("buyToTodayReturns (metric 1)", () => {
  const r = ok(
    buyToTodayReturns(alignBtcSpy(BTC, SPY), presetWindow(LATEST, "10Y"))
  );

  test("one reading per aligned business day in the 10Y window, the cutoff day included", () => {
    expect(r.latest).toBe(LATEST);
    expect(r.dates).toEqual(KEPT.map(([d]) => d));
    expect(r.btc).toHaveLength(KEPT.length);
    expect(r.spy).toHaveLength(KEPT.length);
  });

  test("each reading is latest/close - 1 within 1e-9; the latest day reads exactly 0", () => {
    KEPT.forEach(([, btc, spy], i) => {
      expect(Math.abs(r.btc[i] - (BTC_LATEST / btc - 1))).toBeLessThan(1e-9);
      expect(Math.abs(r.spy[i] - (SPY_LATEST / spy - 1))).toBeLessThan(1e-9);
    });
    expect(r.btc.at(-1)).toBe(0);
    expect(r.spy.at(-1)).toBe(0);
  });

  test("no shared date: unavailable, and no throw", () => {
    const none = buyToTodayReturns(
      alignBtcSpy(
        [{ date: "2026-12-05", close: 1 }],
        [{ date: "2026-12-04", close: 1 }]
      ),
      presetWindow(LATEST, "1Y")
    );
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.message).toMatch(/^Unavailable: /);
  });
});

// US-379: 11 years of daily closes to a Sunday, so the latest shared
// close is Friday's. BTCUSD rises to a peak 18 months back, then falls;
// SPY rises throughout. Thanksgiving, Thu 2026-11-26, has no SPY close.
const AS_OF = "2026-12-06";
const DAY = 86_400_000;
const HOLIDAY = "2026-11-26";
const PEAK = Date.parse("2025-06-06T00:00:00Z");

function peaked(): AlignedClose[] {
  const last = Date.parse(`${AS_OF}T00:00:00Z`);
  const first = Date.parse("2015-12-01T00:00:00Z");
  const btc: Close[] = [];
  const spy: Close[] = [];
  for (let ms = first, i = 0; ms <= last; ms += DAY, i++) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const close =
      ms <= PEAK
        ? 1_000 * 100 ** ((ms - first) / (PEAK - first))
        : 100_000 - (70_000 * (ms - PEAK)) / (last - PEAK);
    btc.push({ date, close });
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6 && date !== HOLIDAY) {
      spy.push({ date, close: 200 + 0.1 * i });
    }
  }
  return alignBtcSpy(btc, spy);
}

/** Weekdays from `start` to `end`, both included, less HOLIDAY: counted
 * from the calendar, not from the code under test. */
function businessDays(start: string, end: string): string[] {
  const out: string[] = [];
  for (
    let ms = Date.parse(`${start}T00:00:00Z`);
    ms <= Date.parse(`${end}T00:00:00Z`);
    ms += DAY
  ) {
    const date = new Date(ms).toISOString().slice(0, 10);
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6 && date !== HOLIDAY) out.push(date);
  }
  return out;
}

describe("US-379: the histogram counts the selected range (metric 1)", () => {
  const points = peaked();

  test.each(BTC_VS_SPY_RANGES)(
    "%s: one reading per US business day from the range's start to the latest close",
    (range) => {
      const r = ok(buyToTodayReturns(points, presetWindow(AS_OF, range)));
      const days = businessDays(windowStart(AS_OF, range), "2026-12-04");
      expect(r.dates).toHaveLength(days.length);
      expect(r.dates).toEqual(days);
      expect(r.dates).not.toContain(HOLIDAY);
      expect(r.btc).toHaveLength(days.length);
      expect(r.spy).toHaveLength(days.length);
      expect(r.latest).toBe("2026-12-04");
    }
  );

  test.each(BTC_VS_SPY_RANGES)(
    "%s: the first reading is the chart's first date",
    (range) => {
      const r = ok(buyToTodayReturns(points, presetWindow(AS_OF, range)));
      const chart = ok(rebaseReturns(points, presetWindow(AS_OF, range)));
      expect(r.dates[0]).toBe(chart[0].date);
      expect(r.dates.at(-1)).toBe(chart.at(-1)?.date);
    }
  );

  test("a range the chart calls unavailable is unavailable, with its message", () => {
    const short = points.filter((p) => p.date >= "2023-06-01");
    const r = buyToTodayReturns(short, presetWindow(AS_OF, "10Y"));
    expect(r).toEqual(rebaseReturns(short, presetWindow(AS_OF, "10Y")));
    expect(r.ok).toBe(false);
  });
});

describe("US-382: a custom window (metrics 1 and 2, guardrail 1)", () => {
  const points = peaked();
  // Sat 11-21 to Sun 12-06: two BTC-only weekends and Thanksgiving
  // (Thu 11-26, BTC only) are inside it.
  const W = { from: "2026-11-21", to: "2026-12-06" };
  const COMMON = businessDays("2026-11-23", "2026-12-04");

  test("the histogram counts only the common business days, and its buckets sum to that", () => {
    expect(COMMON).toHaveLength(9);
    const r = ok(buyToTodayReturns(points, W));
    expect(r.dates).toEqual(COMMON);
    expect(r.latest).toBe("2026-12-04");
    const hist = histogramBuckets(r);
    const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
    expect(sum(hist.btc)).toBe(COMMON.length);
    expect(sum(hist.spy)).toBe(COMMON.length);
  });

  test("the chart and the histogram read one window: the same first and last date", () => {
    for (const w of [W, { from: "2020-03-01", to: "2026-12-05" }]) {
      const r = ok(buyToTodayReturns(points, w));
      const chart = ok(rebaseReturns(points, w));
      expect(r.dates[0]).toBe(chart[0].date);
      expect(r.latest).toBe(chart.at(-1)?.date);
      expect(r.dates).toEqual(chart.map((p) => p.date));
    }
  });

  test("a custom window on 3Y's first and last days counts the same buckets as 3Y", () => {
    const preset = ok(buyToTodayReturns(points, presetWindow(AS_OF, "3Y")));
    const custom = ok(
      buyToTodayReturns(points, {
        from: preset.dates[0],
        to: preset.latest,
      })
    );
    expect(custom).toEqual(preset);
    expect(histogramBuckets(custom)).toEqual(histogramBuckets(preset));
  });
});

describe("US-379: each range gets its own ×1.41 edges (metric 4)", () => {
  const points = peaked();
  const edgesOf = (range: "1Y" | "10Y") => {
    const r = ok(buyToTodayReturns(points, presetWindow(AS_OF, range)));
    const all = [...r.btc, ...r.spy];
    return {
      edges: histogramBuckets(r).edges,
      min: Math.min(...all),
      max: Math.max(...all),
    };
  };
  const short = edgesOf("1Y");
  const long = edgesOf("10Y");

  test.each([
    ["1Y", short],
    ["10Y", long],
  ])(
    "%s: consecutive edges ×1.41 apart; its own min in the first bucket, max in the last",
    (_range, { edges, min, max }) => {
      for (let i = 1; i < edges.length; i++) {
        const ratio = (1 + edges[i]) / (1 + edges[i - 1]);
        expect(Math.abs(ratio - 1.41)).toBeLessThanOrEqual(0.01);
      }
      expect(edges[0]).toBeLessThanOrEqual(min);
      expect(min).toBeLessThan(edges[1]);
      expect(edges[edges.length - 2]).toBeLessThanOrEqual(max);
      expect(max).toBeLessThan(edges[edges.length - 1]);
    }
  );

  test("1Y's edges sit strictly inside 10Y's: the 10-year span is not reused", () => {
    expect(short.min).toBeGreaterThan(long.min);
    expect(short.max).toBeLessThan(long.max);
    expect(short.edges[0]).toBeGreaterThan(long.edges[0]);
    const top = (e: number[]) => e[e.length - 1];
    expect(top(short.edges)).toBeLessThan(top(long.edges));
  });
});

const readings = (btc: number[], spy: number[]): BuyToToday => ({
  latest: LATEST,
  dates: btc.map((_, i) => `d${i}`),
  btc,
  spy,
});

describe("bucketReturns and histogramBuckets (metric 2)", () => {
  test("both assets on one edge array; counts sum to each reading count, a deep loss and a big gain included", () => {
    const r = readings([-0.8, 50, 3.2, 0], [-0.1, 0.05, 0.2, 0]);
    const h = histogramBuckets(r);
    expect(h.btc).toHaveLength(h.edges.length - 1);
    expect(h.spy).toHaveLength(h.edges.length - 1);
    expect(h.edges[0]).toBeLessThanOrEqual(-0.8);
    expect(h.edges.at(-1)).toBeGreaterThan(50);
    const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
    expect(sum(h.btc)).toBe(r.btc.length);
    expect(sum(h.spy)).toBe(r.spy.length);
    // ×√2 apart, with 0 an edge.
    for (let i = 1; i < h.edges.length; i++) {
      expect((1 + h.edges[i]) / (1 + h.edges[i - 1])).toBeCloseTo(
        Math.SQRT2,
        12
      );
    }
    expect(h.edges).toContain(0);
  });

  test("a loss in the fixture fills a bucket whose upper edge is ≤ 0", () => {
    const h = histogramBuckets(
      ok(buyToTodayReturns(alignBtcSpy(BTC, SPY), presetWindow(LATEST, "10Y")))
    );
    const lossBuckets = h.edges
      .slice(1)
      .map((hi, i) => (hi <= 0 ? h.btc[i] : 0));
    expect(lossBuckets.some((n) => n > 0)).toBe(true);
  });

  test("0 goes to [0, …), an on-edge reading to the bucket above, the maximum to the last bucket", () => {
    const onEdge = edgeAt(1); // √2 − 1
    const exactMax = edgeAt(4); // +300%, an exact power of √2
    const { edges } = logEdges([-0.05, 0, onEdge, exactMax]);
    const zeroAt = edges.indexOf(0);
    const counts = (r: number) => bucketReturns([r], edges);
    expect(counts(0)[zeroAt]).toBe(1);
    expect(counts(-1e-12)[zeroAt - 1]).toBe(1);
    expect(counts(onEdge)[edges.indexOf(onEdge)]).toBe(1);
    expect(counts(exactMax).at(-1)).toBe(1);
    expect(edges.at(-1)).toBeGreaterThan(exactMax);
  });

  test.each([
    ["a single reading of 0", [0]],
    ["all readings equal", [0.1, 0.1, 0.1]],
    ["all readings negative", [-0.2, -0.2]],
    ["no readings", []],
  ])("%s: at least one bucket, and 0 is an edge", (_name, rs) => {
    const { edges } = logEdges(rs);
    expect(edges.length).toBeGreaterThanOrEqual(2);
    expect(edges).toContain(0);
    const counts = bucketReturns(rs, edges);
    expect(counts.reduce((s, n) => s + n, 0)).toBe(rs.length);
  });

  test("returnSummary: down counts only readings below 0, not the latest day's 0", () => {
    expect(returnSummary([-0.3, -0.1, 0, 0.2, 1.5])).toEqual({
      count: 5,
      down: 2,
      median: 0,
      min: -0.3,
      max: 1.5,
    });
    expect(returnSummary([0.1, 0.3])?.median).toBeCloseTo(0.2, 12);
    expect(returnSummary([])).toBeNull();
  });
});

describe("histogramSpec (metric 3)", () => {
  const h = histogramBuckets(readings([-0.8, 50, 3.2, 0], [-0.1, 0.2, 0]));
  const spec = histogramSpec(h);

  test("two bar traces, SPY and BTCUSD, on the same buckets", () => {
    expect(spec.data.map((t) => t.name)).toEqual(["SPY", "BTCUSD"]);
    for (const t of spec.data) {
      expect(t.type).toBe("bar");
      expect(t.y).toHaveLength(h.edges.length - 1);
    }
    expect(spec.data[0].x).toEqual(spec.data[1].x);
    expect(spec.data[0].y).toEqual(h.spy);
    expect(spec.data[1].y).toEqual(h.btc);
  });

  test("x ticks are % returns on the edges; the y-axis is a count", () => {
    const { xaxis, yaxis } = spec.layout;
    expect(xaxis.ticktext.length).toBeGreaterThan(0);
    for (const t of xaxis.ticktext) expect(t).toMatch(/%$/);
    expect(xaxis.ticktext).toContain("0%");
    expect(xaxis.ticktext).toContain("−50%"); // U+2212
    expect(xaxis.ticktext.join(" ")).not.toContain("-");
    expect(yaxis.title.text).toBe(HISTOGRAM_Y_TITLE);
    expect(HISTOGRAM_Y_TITLE).toBe("Readings (business days)");
    expect(yaxis.tickformat).toBe("d");
  });

  test("each pair of bars sits inside its bucket; losses are shaded up to 0%", () => {
    const [spy, btc] = spec.data as Record<string, any>[];
    const bucket = spy.x[1] - spy.x[0];
    expect(spy.offset).toBeLessThan(0);
    expect(btc.offset).toBeGreaterThan(0);
    expect(spy.offset + spy.width).toBeLessThanOrEqual(btc.offset);
    expect(-spy.offset).toBeLessThanOrEqual(bucket / 2);
    expect(btc.offset + btc.width).toBeLessThanOrEqual(bucket / 2);
    const [shade] = spec.layout.shapes;
    expect(shade.x1).toBe(0);
    expect(shade.fillcolor).toBe(BEAR_FILL);
  });

  test("no loss: no shading", () => {
    const up = histogramSpec(histogramBuckets(readings([0, 1], [0, 0.1])));
    expect(up.layout.shapes).toEqual([]);
  });
});
