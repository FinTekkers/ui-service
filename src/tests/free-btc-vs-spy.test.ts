/**
 * US-373 metrics 2, 3 and 5: /free/btc-vs-spy's pure helpers.
 *
 * The fixture: BTCUSD has a close every calendar day; SPY every weekday
 * except the US market holidays listed below. Closes are formulas of the
 * date, so each expected return is worked out here from the formula, not
 * from the code under test.
 */
import { describe, expect, test } from "vitest";
import {
  BTC_VS_SPY_RANGES,
  GROWTH_START,
  HISTORY_START,
  alignBtcSpy,
  btcVsSpyMethod,
  defaultScale,
  fetchRange,
  growthHeadline,
  growthNote,
  growthOf10k,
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
  windowStart,
  type BtcVsSpyRange,
  type Close,
} from "$lib/free/btcVsSpy";
import { cumulativeSpec } from "$lib/free/charts";
import { PRICE_BASES, legendFor, seriesBasis } from "$lib/free/basis";

const BASES = PRICE_BASES.map((b) => b.id);

/** NYSE closures inside the fixture that the window starts can land on. */
const HOLIDAYS = new Set([
  "2016-07-04",
  "2021-07-05",
  "2023-07-04",
  "2025-07-04",
  "2025-12-25",
  "2026-01-01",
]);

const FIRST = Date.parse("2016-01-01T00:00:00Z");
const LAST = Date.parse("2026-12-31T00:00:00Z");
const DAY = 86_400_000;

const dayIndex = (iso: string) =>
  (Date.parse(`${iso}T00:00:00Z`) - FIRST) / DAY;
const btcClose = (iso: string) => 400 * Math.exp(0.0012 * dayIndex(iso));
const spyClose = (iso: string) => 200 + 0.05 * dayIndex(iso);

function fixture(): { btc: Close[]; spy: Close[] } {
  const btc: Close[] = [];
  const spy: Close[] = [];
  for (let ms = FIRST; ms <= LAST; ms += DAY) {
    const date = new Date(ms).toISOString().slice(0, 10);
    btc.push({ date, close: btcClose(date) });
    const wd = new Date(ms).getUTCDay();
    if (wd !== 0 && wd !== 6 && !HOLIDAYS.has(date)) {
      spy.push({ date, close: spyClose(date) });
    }
  }
  return { btc, spy };
}

const { btc: BTC, spy: SPY } = fixture();
const ALIGNED = alignBtcSpy(BTC, SPY);

describe("rebaseReturns (metric 2)", () => {
  // asOf 2026-12-04, a Friday: 1Y starts Thu 2025-12-04, 3Y Mon 2023-12-04,
  // 5Y Sat 2021-12-04 (→ Mon 12-06), 10Y Sun 2016-12-04 (→ Mon 12-05).
  const ASOF = "2026-12-04";
  const BASES: Record<BtcVsSpyRange, string> = {
    "1Y": "2025-12-04",
    "3Y": "2023-12-04",
    "5Y": "2021-12-06",
    "10Y": "2016-12-05",
  };

  test.each(BTC_VS_SPY_RANGES)(
    "%s: exactly 0 on the first US business day, every other point within 1e-9",
    (range) => {
      const section = rebaseReturns(ALIGNED, presetWindow(ASOF, range));
      if (!section.ok) throw new Error(section.message);
      const points = section.data;
      const base = BASES[range];
      expect(points[0]).toEqual({ date: base, btc: 0, spy: 0 });
      expect(Object.is(points[0].btc, 0)).toBe(true);
      expect(Object.is(points[0].spy, 0)).toBe(true);
      expect(points.at(-1)!.date).toBe(ASOF);
      for (const p of points.slice(1)) {
        expect(
          Math.abs(p.btc - (btcClose(p.date) / btcClose(base) - 1))
        ).toBeLessThan(1e-9);
        expect(
          Math.abs(p.spy - (spyClose(p.date) / spyClose(base) - 1))
        ).toBeLessThan(1e-9);
      }
      // Every SPY day in the window is there, and nothing else.
      expect(points.map((p) => p.date)).toEqual(
        SPY.map((c) => c.date).filter((d) => d >= base && d <= ASOF)
      );
    }
  );

  test.each([
    [
      "a business day: that day",
      "2026-12-04",
      "1Y",
      "2025-12-04",
      "2025-12-04",
    ],
    [
      "a Saturday: the next Monday",
      "2026-12-06",
      "1Y",
      "2025-12-06",
      "2025-12-08",
    ],
    [
      "2025-07-04, a holiday: the next aligned date",
      "2026-07-04",
      "1Y",
      "2025-07-04",
      "2025-07-07",
    ],
    [
      "2023-07-04, a holiday: the next aligned date",
      "2026-07-04",
      "3Y",
      "2023-07-04",
      "2023-07-05",
    ],
    [
      "a Sunday before an observed holiday",
      "2026-07-04",
      "5Y",
      "2021-07-04",
      "2021-07-06",
    ],
  ] as const)(
    "a window that starts on %s",
    (_name, asOf, range, start, base) => {
      expect(windowStart(asOf, range)).toBe(start);
      const section = rebaseReturns(ALIGNED, presetWindow(asOf, range));
      if (!section.ok) throw new Error(section.message);
      expect(section.data[0]).toEqual({ date: base, btc: 0, spy: 0 });
    }
  );

  test("the inclusive start rule is the one the Method card states", () => {
    expect(btcVsSpyMethod("price").join(" ")).toContain(
      "the first date on or after the range's start"
    );
  });

  test("history that starts over 7 days after a range's start: that range only is unavailable", () => {
    const short = ALIGNED.filter((p) => p.date >= "2024-01-02");
    const ten = rebaseReturns(short, presetWindow("2026-12-04", "10Y"));
    expect(ten.ok).toBe(false);
    if (!ten.ok) expect(ten.message).toMatch(/^Unavailable: /);
    expect(rebaseReturns(short, presetWindow("2026-12-04", "1Y")).ok).toBe(
      true
    );
  });

  test("no points, or one, is unavailable", () => {
    expect(rebaseReturns([], presetWindow("2026-12-04", "1Y")).ok).toBe(false);
    expect(
      rebaseReturns(
        [{ date: "2026-12-04", btc: 1, spy: 1 }],
        presetWindow("2026-12-04", "1Y")
      ).ok
    ).toBe(false);
  });

  test("US-382: the server reads the whole history, from HISTORY_START to today", () => {
    expect(fetchRange("2026-12-06")).toEqual({
      start: HISTORY_START,
      end: "2026-12-06",
    });
    // More than 10 years after Dec 2016: the old 10-year cap would start
    // at 2017-06-01 and drop BTCUSD's first closes.
    expect(fetchRange("2027-06-01").start).toBe(HISTORY_START);
    expect(HISTORY_START).toBe("2016-12-01");
  });
});

describe("US-382: custom windows (metrics 1, 2 and 4)", () => {
  const DATES = ALIGNED.map((p) => p.date);

  test("a Saturday from and a Sunday to: 0% on the Monday after, ending the Friday before, and the summary reads that Friday", () => {
    // Sat 2020-02-29 to Sun 2023-07-02.
    const w = { from: "2020-02-29", to: "2023-07-02" };
    const section = rebaseReturns(ALIGNED, w);
    if (!section.ok) throw new Error(section.message);
    const points = section.data;
    expect(points[0]).toEqual({ date: "2020-03-02", btc: 0, spy: 0 });
    const last = points.at(-1)!;
    expect(last.date).toBe("2023-06-30");
    // Every SPY day in between, and nothing else.
    expect(points.map((p) => p.date)).toEqual(
      SPY.map((c) => c.date).filter(
        (d) => d >= "2020-03-02" && d <= "2023-06-30"
      )
    );
    const btc = btcClose("2023-06-30") / btcClose("2020-03-02") - 1;
    const spy = spyClose("2023-06-30") / spyClose("2020-03-02") - 1;
    expect(Math.abs(last.btc - btc)).toBeLessThan(1e-9);
    expect(Math.abs(last.spy - spy)).toBeLessThan(1e-9);
    const label = windowLabel(parseWindow(w.from, w.to, DATES)!, null);
    expect(label).toBe("Mar 2, 2020 – Jun 30, 2023");
    expect(summaryLine(points, label)).toBe(
      `Mar 2, 2020 – Jun 30, 2023: BTCUSD ${returnLabel(
        btc
      )}, SPY ${returnLabel(spy)}.`
    );
  });

  test("a custom window on 3Y's first and last days is 3Y: same series, same name", () => {
    const ASOF = "2026-12-06"; // a Sunday: 3Y runs Wed 2023-12-06 to Fri 2026-12-04
    const preset = rebaseReturns(ALIGNED, presetWindow(ASOF, "3Y"));
    if (!preset.ok) throw new Error(preset.message);
    const custom = {
      from: preset.data[0].date,
      to: preset.data.at(-1)!.date,
    };
    expect(custom).toEqual({ from: "2023-12-06", to: "2026-12-04" });
    expect(rebaseReturns(ALIGNED, custom)).toEqual(preset);
    expect(matchingPreset(custom, ALIGNED, ASOF)).toBe("3Y");
    expect(windowLabel(custom, "3Y")).toBe("3Y");
    // One business day shorter is custom.
    expect(
      matchingPreset({ ...custom, from: "2023-12-07" }, ALIGNED, ASOF)
    ).toBeNull();
  });

  test("each preset's own window matches it, even when its history is too short to chart", () => {
    for (const r of BTC_VS_SPY_RANGES) {
      expect(
        matchingPreset(presetWindow("2026-12-04", r), [], "2026-12-04")
      ).toBe(r);
    }
  });

  test("a window of 5 years or more opens on log, a shorter one on linear", () => {
    expect(defaultScale({ from: "2020-03-02", to: "2026-12-04" })).toBe("log");
    expect(defaultScale({ from: "2023-03-02", to: "2026-12-04" })).toBe(
      "linear"
    );
  });

  test("parseWindow snaps a weekend from/to onto aligned dates", () => {
    expect(parseWindow("2020-02-29", "2023-07-02", DATES)).toEqual({
      from: "2020-03-02",
      to: "2023-06-30",
    });
    expect(parseWindow("2020-03-02", "2023-06-30", DATES)).toEqual({
      from: "2020-03-02",
      to: "2023-06-30",
    });
  });

  test.each([
    ["missing from", null, "2023-06-30"],
    ["missing to", "2020-03-02", null],
    ["empty from", "", "2023-06-30"],
    ["month 13", "2020-13-01", "2023-06-30"],
    ["30 February", "2026-02-30", "2026-06-30"],
    ["not a date", "yesterday", "2023-06-30"],
    ["reversed", "2023-06-30", "2020-03-02"],
    ["from = to", "2023-06-30", "2023-06-30"],
    ["before the history", "2010-01-01", "2023-06-30"],
    ["after the history", "2020-03-02", "2027-06-01"],
    ["a weekend with no business day", "2023-07-01", "2023-07-02"],
  ])("parseWindow: %s is null", (_name, from, to) => {
    expect(parseWindow(from, to, DATES)).toBeNull();
    expect(parseWindow(from, to, [])).toBeNull();
  });

  test("windowIndices: the handles sit on the window's first and last aligned dates", () => {
    const [i, j] = windowIndices(DATES, {
      from: "2020-02-29",
      to: "2023-07-02",
    });
    expect(DATES[i]).toBe("2020-03-02");
    expect(DATES[j]).toBe("2023-06-30");
    // A window past either end keeps both handles on the track, apart.
    expect(windowIndices(["a", "b", "c"], { from: "z", to: "z" })).toEqual([
      1, 2,
    ]);
  });
});

describe("alignBtcSpy (metric 3)", () => {
  // Wed 07-02 is SPY only; Fri 07-04 (Independence Day), Sat 07-05 and
  // Sun 07-06 are BTC only.
  const btc: Close[] = [
    { date: "2025-07-03", close: 109_000 },
    { date: "2025-07-04", close: 108_000 },
    { date: "2025-07-05", close: 108_200 },
    { date: "2025-07-06", close: 109_200 },
    { date: "2025-07-07", close: 108_100 },
  ];
  const spy: Close[] = [
    { date: "2025-07-02", close: 617.6 },
    { date: "2025-07-03", close: 625.3 },
    { date: "2025-07-07", close: 620.7 },
  ];

  test("only dates in both inputs, in order, with both closes", () => {
    expect(alignBtcSpy(btc, spy)).toEqual([
      { date: "2025-07-03", btc: 109_000, spy: 625.3 },
      { date: "2025-07-07", btc: 108_100, spy: 620.7 },
    ]);
  });

  test("the fixture's ten years: the exact intersection, no weekend or holiday", () => {
    const spyDates = new Set(SPY.map((c) => c.date));
    const expected = BTC.map((c) => c.date).filter((d) => spyDates.has(d));
    expect(ALIGNED.map((p) => p.date)).toEqual(expected);
    for (const { date } of ALIGNED) {
      const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
      expect(wd, date).not.toBe(0);
      expect(wd, date).not.toBe(6);
      expect(HOLIDAYS.has(date), date).toBe(false);
    }
  });

  test("a weekend SPY close is still dropped", () => {
    expect(
      alignBtcSpy(
        [{ date: "2025-07-05", close: 108_200 }],
        [{ date: "2025-07-05", close: 620 }]
      )
    ).toEqual([]);
  });
});

describe("copy (metric 5)", () => {
  test("US-396: legends, the basis sentence and the method name the basis shown", () => {
    expect(legendFor("BTCUSD", "price")).toBe("BTCUSD price");
    expect(legendFor("SPY", "total")).toBe("SPY total return");
    expect(seriesBasis("price")).toBe(
      "Series: price from the Fintekkers valuation service: daily closes adjusted for splits, with no dividends."
    );
    expect(seriesBasis("total")).toBe(
      "Series: total return from the Fintekkers valuation service: daily closes adjusted for splits, with each dividend reinvested at its ex-date close, before tax."
    );
    expect(btcVsSpyMethod("total")[0]).toMatch(
      /^Cumulative return \(total return\) = /
    );
    expect(btcVsSpyMethod("total")).toContain(seriesBasis("total"));
    expect(btcVsSpyMethod("price")).toContain(seriesBasis("price"));
    // US-395: nothing on the page calls a series unadjusted; LM-493 is gone.
    for (const b of BASES) {
      for (const copy of [
        legendFor("BTCUSD", b),
        legendFor("SPY", b),
        seriesBasis(b),
        growthNote(b),
        ...btcVsSpyMethod(b),
      ]) {
        expect(copy).not.toMatch(/price return|unadjusted|LM-493/i);
      }
    }
  });

  test.each(["linear", "log"] as const)(
    "the %s chart's two traces are named with their basis",
    (scale) => {
      const section = rebaseReturns(ALIGNED, presetWindow("2026-12-04", "1Y"));
      if (!section.ok) throw new Error(section.message);
      for (const b of BASES) {
        const spec = cumulativeSpec(section.data, scale, b);
        const names = spec.data.map((t) => t.name as string);
        expect(names).toEqual([legendFor("BTCUSD", b), legendFor("SPY", b)]);
        for (const name of names) expect(name).not.toContain("price return");
      }
    }
  );
});

describe("scale", () => {
  test("5Y and 10Y open on log, 1Y and 3Y on linear", () => {
    expect(
      BTC_VS_SPY_RANGES.map((r) => defaultScale(presetWindow("2026-12-04", r)))
    ).toEqual(["linear", "linear", "log", "log"]);
  });

  test("log plots 1 + return on a log axis, labelled as returns", () => {
    const section = rebaseReturns(ALIGNED, presetWindow("2026-12-04", "10Y"));
    if (!section.ok) throw new Error(section.message);
    const spec = cumulativeSpec(section.data, "log");
    expect(spec.layout.yaxis.type).toBe("log");
    expect((spec.data[0].y as number[])[0]).toBe(1);
    const vals = spec.layout.yaxis.tickvals as number[];
    const text = spec.layout.yaxis.ticktext as string[];
    expect(text[vals.indexOf(1)]).toBe("0%");
    for (const t of text) expect(t).toMatch(/%$/);
    const linear = cumulativeSpec(section.data, "linear");
    expect(linear.layout.yaxis.type).toBeUndefined();
    expect((linear.data[0].y as number[])[0]).toBe(0);
  });
});

// US-383: the "$10k grows to" view's pure helpers. Expected values are
// worked out here from the fixture closes, not from the code under test.
describe("US-383: growth of $10,000 (metrics 1, 2 and 4)", () => {
  // 6-significant-digit closes, as the load sends them, rising 13.7×.
  const BTC: Close[] = [
    { date: "2024-02-29", close: 6000.01 }, // before the window
    { date: "2024-03-01", close: 7193.6 },
    { date: "2024-03-02", close: 8250.75 },
    { date: "2024-03-03", close: 12345.7 },
    { date: "2024-03-04", close: 54321.9 },
    { date: "2024-03-05", close: 98765.4 },
    { date: "2024-03-06", close: 1.23457e5 }, // after the window
  ];

  test("metric 1: every point is 10,000 × close ÷ the first close in range, within $0.01; the first is exactly 10,000", () => {
    const s = growthSeries(
      BTC,
      { from: "2024-03-01", to: "2024-03-05" },
      "BTCUSD"
    );
    if (!s.ok) throw new Error(s.message);
    const inRange = BTC.slice(1, 6);
    expect(s.data.points.map((p) => p.date)).toEqual(
      inRange.map((c) => c.date)
    );
    expect(s.data.points[0].value).toBe(GROWTH_START);
    inRange.forEach((c, i) => {
      expect(
        Math.abs(s.data.points[i].value - (10_000 * c.close) / 7193.6)
      ).toBeLessThan(0.01);
    });
    // 10,000 × 98765.4 ÷ 7193.6 = 137,296.2077…
    expect(growthHeadline(s.data)).toBe(
      "$10,000 in BTCUSD on Fri Mar 1, 2024 → $137,296.21 on Tue Mar 5, 2024"
    );
    expect(growthHeadline(s.data)).toContain(
      usdLabel(s.data.points[s.data.points.length - 1].value)
    );
    expect(growthOf10k(BTC.slice(1, 3))[0].value).toBe(10_000);
  });

  test("metric 2: a range from a Saturday starts BTCUSD that day and SPY at its next close, each with its own date", () => {
    const SPY: Close[] = [
      { date: "2024-03-01", close: 512.85 },
      { date: "2024-03-04", close: 512.3 },
      { date: "2024-03-05", close: 507.18 },
    ];
    const w = { from: "2024-03-02", to: "2024-03-05" };
    const btc = growthSeries(BTC, w, "BTCUSD");
    const spy = growthSeries(SPY, w, "SPY");
    if (!btc.ok || !spy.ok) throw new Error("unavailable");
    expect(btc.data.start).toBe("2024-03-02");
    expect(spy.data.start).toBe("2024-03-04");
    expect(growthHeadline(btc.data)).toContain("on Sat Mar 2, 2024");
    expect(growthHeadline(spy.data)).toContain("on Mon Mar 4, 2024");
    expect(spy.data.points[1].value).toBeCloseTo((10_000 * 507.18) / 512.3, 2);
    expect(startFlag(btc.data)).toBeNull();
    expect(startFlag(spy.data)).toBe(
      "No SPY close on Sat Mar 2, 2024. Starts at the next close."
    );
  });

  test("a series with no close in range, or fewer than 2, is unavailable", () => {
    const none = growthSeries(
      BTC,
      { from: "2025-01-04", to: "2025-01-05" },
      "SPY"
    );
    expect(none).toEqual({
      ok: false,
      message: "Unavailable: SPY has no close from Jan 4, 2025 to Jan 5, 2025.",
    });
    const one = growthSeries(
      BTC,
      { from: "2024-03-06", to: "2024-03-07" },
      "BTCUSD"
    );
    expect(one.ok).toBe(false);
  });

  test("metric 4: the note says before fees and taxes and names the page's SPY series", () => {
    for (const b of BASES) {
      expect(growthNote(b)).toMatch(/before fees and taxes/i);
      expect(growthNote(b)).toContain(legendFor("SPY", b));
    }
  });
});
