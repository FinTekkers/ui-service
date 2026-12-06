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
  BTC_LEGEND,
  BTC_VS_SPY_METHOD,
  BTC_VS_SPY_RANGES,
  LM_493_URL,
  SPY_FOOTNOTE,
  SPY_LEGEND,
  alignBtcSpy,
  defaultScale,
  fetchRange,
  rebaseReturns,
  windowStart,
  type BtcVsSpyRange,
  type Close,
} from "$lib/free/btcVsSpy";
import { cumulativeSpec } from "$lib/free/charts";
import { SIGMA_BASIS } from "$lib/free/sigma";
import { TECH_VS_SP500_BASIS } from "$lib/free/techVsSp500";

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
      const section = rebaseReturns(ALIGNED, range, ASOF);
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
      const section = rebaseReturns(ALIGNED, range, asOf);
      if (!section.ok) throw new Error(section.message);
      expect(section.data[0]).toEqual({ date: base, btc: 0, spy: 0 });
    }
  );

  test("the inclusive start rule is the one the Method card states", () => {
    expect(BTC_VS_SPY_METHOD.join(" ")).toContain(
      "the first date on or after the range's start"
    );
  });

  test("history that starts over 7 days after a range's start: that range only is unavailable", () => {
    const short = ALIGNED.filter((p) => p.date >= "2024-01-02");
    const ten = rebaseReturns(short, "10Y", "2026-12-04");
    expect(ten.ok).toBe(false);
    if (!ten.ok) expect(ten.message).toMatch(/^Unavailable: /);
    expect(rebaseReturns(short, "1Y", "2026-12-04").ok).toBe(true);
  });

  test("no points, or one, is unavailable", () => {
    expect(rebaseReturns([], "1Y", "2026-12-04").ok).toBe(false);
    expect(
      rebaseReturns(
        [{ date: "2026-12-04", btc: 1, spy: 1 }],
        "1Y",
        "2026-12-04"
      ).ok
    ).toBe(false);
  });

  test("the server's read range spans at most 10 years, leap day included", () => {
    expect(fetchRange("2026-12-06")).toEqual({
      start: "2016-12-06",
      end: "2026-12-06",
    });
    expect(fetchRange("2028-02-29")).toEqual({
      start: "2018-03-01",
      end: "2028-02-29",
    });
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
  test("both legends, the SPY footnote and both basis exports say what they are", () => {
    expect(BTC_LEGEND).toContain("price return");
    expect(SPY_LEGEND).toContain("price return");
    expect(SPY_FOOTNOTE.text).toContain("Yahoo");
    expect(SPY_FOOTNOTE.linkLabel).toBe("LM-493");
    expect(SPY_FOOTNOTE.href).toBe(LM_493_URL);
    expect(LM_493_URL).toMatch(/\/lm-493$/);
    expect(TECH_VS_SP500_BASIS).toContain("price return");
    expect(SIGMA_BASIS).toContain("price return");
  });

  test.each(["linear", "log"] as const)(
    "the %s chart's two traces are named as price returns",
    (scale) => {
      const section = rebaseReturns(ALIGNED, "1Y", "2026-12-04");
      if (!section.ok) throw new Error(section.message);
      const spec = cumulativeSpec(section.data, scale);
      const names = spec.data.map((t) => t.name as string);
      expect(names).toEqual([BTC_LEGEND, SPY_LEGEND]);
      for (const name of names) expect(name).toContain("price return");
    }
  );
});

describe("scale", () => {
  test("5Y and 10Y open on log, 1Y and 3Y on linear", () => {
    expect(BTC_VS_SPY_RANGES.map(defaultScale)).toEqual([
      "linear",
      "linear",
      "log",
      "log",
    ]);
  });

  test("log plots 1 + return on a log axis, labelled as returns", () => {
    const section = rebaseReturns(ALIGNED, "10Y", "2026-12-04");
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
