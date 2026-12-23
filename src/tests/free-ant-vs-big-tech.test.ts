/**
 * US-458 metrics 1, 2, 3, 5 and 6: /free/ant-vs-big-tech's maths, from
 * hand-worked closes (helpers/antVsBigTech.ts). The default timeframe is
 * the latest 5 trading days; a missing close is skipped, never bridged; a
 * company with under 90% of its returns, or without the latest close, is
 * "Not available yet" and leaves the average; today's intraday prices are
 * used only when all twelve names have one, labelled with their time.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
  ALL_COMPANIES,
  BIG_TECH,
  barRows,
  buildPage,
  calendarReturns,
  customRangeId,
  fetchStart,
  headline,
  moveStats,
  parseRange,
  pickTodaysPrices,
  resolveWindow,
  type Close,
  type IntradayPrice,
  type Row,
} from "$lib/free/antVsBigTech";
import { dailyReturns } from "$lib/free/sigma";
import {
  DEC_DAYS,
  MOVES,
  SORTED,
  alternating,
  fixtureCloses,
  inputFor,
  pageFor,
  weekdays,
} from "./helpers/antVsBigTech";

const row = (rows: Row[], ticker: string) =>
  rows.find((r) => r.ticker === ticker) as Row;

describe("metric 1: the measures", () => {
  test("1W by default: exactly the latest 5 returns", () => {
    const closes = fixtureCloses(DEC_DAYS);
    // A 50% jump into the base day lies outside the window: it never counts.
    closes.MU = closes.MU.map((c) =>
      c.date < "2026-12-15" ? { ...c, close: c.close / 1.5 } : c
    );
    const input = inputFor("", closes);
    expect(input.tf.id).toBe("1w");
    expect(input.window).toEqual({
      base: "2026-12-15",
      returnDays: [
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
        "2026-12-21",
        "2026-12-22",
      ],
    });
    const page = buildPage(input);
    expect(page.covered).toEqual({ from: "2026-12-15", to: "2026-12-22" });
    expect(row(page.rows, "MU").avgMove).toBeCloseTo(0.034, 12);
    expect(row(page.rows, "MU").annVol).not.toBeNull();
  });

  test("mean |return|, biggest move (latest wins a tie), annualised volatility", () => {
    const rets = [
      { date: "2026-12-16", ret: 0.1 },
      { date: "2026-12-17", ret: -0.1 },
      { date: "2026-12-18", ret: 0.1 },
      { date: "2026-12-21", ret: -0.1 },
      { date: "2026-12-22", ret: 0.1 },
    ];
    const s = moveStats(rets);
    expect(s.avgMove).toBeCloseTo(0.1, 12);
    expect(s.biggest).toEqual({ date: "2026-12-22", ret: 0.1 });
    // mean 0.02; squares 3 × 0.0064 + 2 × 0.0144 = 0.048; ÷ 4 = 0.012.
    expect(s.annVol).toBeCloseTo(Math.sqrt(0.012) * Math.sqrt(252), 12);
    expect(s.annVol).toBeCloseTo(1.738965, 5);

    const signed = moveStats([
      { date: "2026-12-16", ret: 0.5 },
      { date: "2026-12-17", ret: -0.5 },
      { date: "2026-12-18", ret: 0.25 },
    ]);
    expect(signed.biggest).toEqual({ date: "2026-12-17", ret: -0.5 });
    expect(signed.avgMove).toBeCloseTo(0.4166667, 6);
  });

  test("volatility needs 5 returns: 4 give none", () => {
    expect(
      moveStats([
        { date: "a", ret: 0.01 },
        { date: "b", ret: 0.02 },
        { date: "c", ret: -0.01 },
        { date: "d", ret: 0.03 },
      ]).annVol
    ).toBeNull();
  });

  test("the average is the simple mean of the ten, without ANT and SPY", () => {
    const page = pageFor("1w", fixtureCloses(DEC_DAYS));
    expect(page.average).toBeCloseTo(0.025, 12);
    const ten = BIG_TECH.map((c) => row(page.rows, c.ticker).avgMove as number);
    expect(page.average).toBeCloseTo(ten.reduce((a, b) => a + b) / 10, 15);
  });

  test("rows are sorted by average daily move, largest first", () => {
    const page = pageFor("1w", fixtureCloses(DEC_DAYS));
    expect(page.rows.map((r) => r.ticker)).toEqual(SORTED);
    expect(page.rows.map((r) => r.kind)).toEqual([
      "ant",
      ...Array(9).fill("big"),
      "spy",
      "big",
    ]);
  });

  test("the bar list puts the average row in its sorted place", () => {
    const page = pageFor("1w", fixtureCloses(DEC_DAYS));
    const bars = barRows(page.rows, page.average);
    expect(bars).toHaveLength(13);
    const at = bars.findIndex((b) => b.kind === "average");
    // 2.6% (SPCX) above it, 2.2% (META) below.
    expect(at).toBe(SORTED.indexOf("META"));
  });
});

describe("metric 1: the headline", () => {
  const tf = parseRange("1w");
  const ant = (avgMove: number) => ({
    available: true,
    avgMove,
    since: null,
  });

  test("above: N times the average", () => {
    expect(headline(ant(0.039), 0.025, tf)).toBe(
      "Anthropic moved 3.9% a day on average over the last week, 1.6 times the big tech average of 2.5%."
    );
    expect(headline(ant(0.03), 0.02, tf)).toBe(
      "Anthropic moved 3.0% a day on average over the last week, 1.5 times the big tech average of 2.0%."
    );
  });

  test("below: less than the average", () => {
    expect(headline(ant(0.014), 0.02, tf)).toBe(
      "Anthropic moved 1.4% a day on average over the last week, less than the big tech average of 2.0%."
    );
  });

  test("level: a ratio from 0.9 to 1.1 is about the same, edges included", () => {
    for (const move of [0.018, 0.02, 0.022]) {
      expect(headline(ant(move), 0.02, tf)).toMatch(
        /, about the same as the big tech average of 2\.0%\.$/
      );
    }
    expect(headline(ant(0.0222), 0.02, tf)).toMatch(/1\.1 times/);
    expect(headline(ant(0.0178), 0.02, tf)).toMatch(/less than/);
  });

  test("from the closes: ANT 4.5% against 2.5% is 1.8 times", () => {
    expect(pageFor("1w", fixtureCloses(DEC_DAYS)).headline).toBe(
      "Anthropic moved 4.5% a day on average over the last week, 1.8 times the big tech average of 2.5%."
    );
  });
});

describe("metric 2: the timeframe", () => {
  // Every weekday from 2021 to Tue 5 Jan 2027, but New Year's Day 2027.
  const DAYS = weekdays("2021-01-04", "2027-01-05").filter(
    (d) => d !== "2027-01-01"
  );
  const windowOf = (range: string) =>
    resolveWindow(DAYS, parseRange(range)) as NonNullable<
      ReturnType<typeof resolveWindow>
    >;

  test.each([
    ["1w", 5, "the last week"],
    ["2w", 10, "the last 2 weeks"],
    ["45d", 45, "the last 45 trading days"],
    ["3w", 15, "the last 3 weeks"],
  ])("%s: %i trading days", (range, n, label) => {
    const w = windowOf(range);
    expect(w.returnDays).toHaveLength(n);
    expect(w.returnDays[n - 1]).toBe("2027-01-05");
    expect(w.base).toBe(DAYS[DAYS.length - 1 - n]);
    expect(parseRange(range).label).toBe(label);
  });

  test.each([
    // 5 Dec 2026 is a Saturday: the base is Friday 4 Dec.
    ["1m", "2026-12-04", "the last month"],
    ["3m", "2026-10-05", "the last 3 months"],
    ["1y", "2026-01-05", "the last year"],
    ["3y", "2024-01-05", "the last 3 years"],
    ["5y", "2022-01-05", "the last 5 years"],
    ["ytd", "2026-12-31", "the year to date"],
  ])("%s: the base is %s, by calendar", (range, base, label) => {
    const w = windowOf(range);
    expect(w.base).toBe(base);
    expect(w.returnDays[0] > base).toBe(true);
    expect(w.returnDays[w.returnDays.length - 1]).toBe("2027-01-05");
    expect(parseRange(range).label).toBe(label);
  });

  test("YTD across a year end: 2 returns in 2027, from the last 2026 close", () => {
    expect(windowOf("ytd").returnDays).toEqual(["2027-01-04", "2027-01-05"]);
  });

  test("31 Mar minus 1 month is the end of February", () => {
    const days = weekdays("2026-02-02", "2026-03-31");
    expect(resolveWindow(days, parseRange("1m"))?.base).toBe("2026-02-27");
  });

  test.each(["abc", "0d", "61m", "1261d", "261w", "6y", "", null, "1.5w"])(
    "%s falls back to 1W",
    (raw) => {
      expect(parseRange(raw)).toEqual(parseRange("1w"));
      expect(parseRange(raw).id).toBe("1w");
    }
  );

  test("the custom control's number and unit become a range", () => {
    expect(customRangeId("45", "d")).toBe("45d");
    expect(customRangeId("3", "w")).toBe("3w");
    expect(customRangeId("2", "m")).toBe("2m");
    expect(parseRange(customRangeId("45", "d")).n).toBe(45);
    expect(customRangeId("x", "d")).toBe("1w");
    expect(customRangeId("5", "y")).toBe("1w");
    expect(customRangeId("5", null)).toBe("1w");
  });

  test.each(["1w", "2w", "1m", "ytd", "1y", "3y", "5y", "45d", "1260d", "60m"])(
    "fetchStart reaches the base for %s",
    (range) => {
      const tf = parseRange(range);
      const latest = "2027-01-05";
      const start = fetchStart(latest, tf);
      const read = DAYS.filter((d) => d >= start);
      expect(resolveWindow(read, tf)).toEqual(windowOf(range));
    }
  );

  test("too little history gives no window", () => {
    expect(resolveWindow(DAYS.slice(-5), parseRange("1w"))).toBeNull();
    expect(resolveWindow(DAYS.slice(-30), parseRange("3m"))).toBeNull();
  });

  test("SPCX, listed inside 1Y, shows since 12 Jun 2026, from its first close", () => {
    const days = weekdays("2025-12-01", "2026-12-22");
    const closes = fixtureCloses(days);
    const listed = days.filter((d) => d >= "2026-06-12");
    closes.SPCX = alternating(listed, MOVES.SPCX);
    const page = pageFor("1y", closes, days);
    const spcx = row(page.rows, "SPCX");
    expect(spcx.available).toBe(true);
    expect(spcx.since).toBe("2026-06-12");
    expect(spcx.avgMove).toBeCloseTo(MOVES.SPCX, 12);
    expect(row(page.rows, "MSFT").since).toBeNull();
  });

  test("ANT inside 3M: its row and the headline say since 19 Nov 2026", () => {
    const days = weekdays("2026-09-01", "2026-12-22");
    const closes = fixtureCloses(days);
    closes.ANT = alternating(
      days.filter((d) => d >= "2026-11-19"),
      MOVES.ANT
    );
    const page = pageFor("3m", closes, days);
    expect(row(page.rows, "ANT").since).toBe("2026-11-19");
    expect(page.headline).toBe(
      "Since it listed on 19 Nov 2026, Anthropic moved 4.5% a day on average, 1.8 times the big tech average of 2.5% over the last 3 months."
    );
  });

  test("an established company missing its base close is not 'since', and that return is skipped", () => {
    const days = weekdays("2026-10-01", "2026-12-22");
    const closes = fixtureCloses(days);
    const { base, returnDays } = inputFor("1m", closes, days).window;
    // Without its base close, MSFT's first return would run from the day
    // before the base if bridged: a 3× jump that must never count.
    closes.MSFT = closes.MSFT.filter((c) => c.date !== base).map((c) =>
      c.date < base ? { ...c, close: c.close / 3 } : c
    );
    const page = pageFor("1m", closes, days);
    const msft = row(page.rows, "MSFT");
    expect(msft.since).toBeNull();
    expect(msft.available).toBe(true);
    expect(msft.avgMove).toBeCloseTo(MOVES.MSFT, 12);
    expect(
      calendarReturns(closes.MSFT, days).some((r) => r.date === returnDays[0])
    ).toBe(false);
  });
});

describe("metric 3: today's prices", () => {
  const AT = Date.parse("2026-12-23T18:14:10Z"); // 1:14 pm ET
  const all = (at = AT): Record<string, IntradayPrice> =>
    Object.fromEntries(
      ALL_COMPANIES.map((c, i) => [c.ticker, { at: at + i * 1000, value: 100 }])
    );

  test("all twelve on one date after the latest close: used, as of the earliest time in ET", () => {
    const latest = { ...all(), MU: { at: AT - 60_000, value: 50 } };
    const today = pickTodaysPrices(latest, "2026-12-22");
    expect(today).toMatchObject({
      date: "2026-12-23",
      asOf: AT - 60_000,
      time: "1:13 pm ET",
      label: "1:13 pm ET, 23 Dec",
    });
    expect(today?.prices.MU).toBe(50);
    expect(Object.keys(today?.prices ?? {})).toHaveLength(12);
    expect(pickTodaysPrices(all(), "2026-12-22")?.label).toBe(
      "1:14 pm ET, 23 Dec"
    );
  });

  test("one name missing: ignored", () => {
    const latest: Record<string, IntradayPrice | undefined> = all();
    delete latest.SPCX;
    expect(pickTodaysPrices(latest, "2026-12-22")).toBeNull();
    expect(
      pickTodaysPrices({ ...all(), ANT: undefined }, "2026-12-22")
    ).toBeNull();
  });

  test("that day's close is stored: ignored, the close replaces it", () => {
    expect(pickTodaysPrices(all(), "2026-12-23")).toBeNull();
  });

  test("a weekday between the latest close and the intraday date: ignored", () => {
    expect(pickTodaysPrices(all(), "2026-12-21")).toBeNull();
    // A weekend between is fine: Friday's close, Monday's prices.
    const monday = Date.parse("2026-12-21T15:30:00Z");
    expect(pickTodaysPrices(all(monday), "2026-12-18")?.date).toBe(
      "2026-12-21"
    );
  });

  test("on different New York dates: ignored", () => {
    const latest = {
      ...all(),
      AAPL: { at: Date.parse("2026-12-24T15:00:00Z"), value: 1 },
    };
    expect(pickTodaysPrices(latest, "2026-12-22")).toBeNull();
  });

  test("used: the intraday price is the last day, and the dates covered end on it", () => {
    const closes = fixtureCloses(DEC_DAYS);
    const intraday = all();
    for (const c of ALL_COMPANIES) {
      const last = closes[c.ticker][closes[c.ticker].length - 1].close;
      // 22 Dec was an up day for each name (index 15 is odd): go down.
      intraday[c.ticker] = {
        ...intraday[c.ticker],
        value: last * (1 - MOVES[c.ticker]),
      };
    }
    intraday.NVDA.value = closes.NVDA[closes.NVDA.length - 1].close * 0.8;
    const today = pickTodaysPrices(intraday, "2026-12-22");
    const page = pageFor("1w", closes, DEC_DAYS, today);
    expect(page.today).toEqual({
      date: "2026-12-23",
      time: "1:14 pm ET",
      label: "1:14 pm ET, 23 Dec",
    });
    expect(page.covered).toEqual({ from: "2026-12-16", to: "2026-12-23" });
    const nvda = row(page.rows, "NVDA");
    expect(nvda.biggest?.date).toBe("2026-12-23");
    expect(nvda.biggest?.ret).toBeCloseTo(-0.2, 12);
    expect(nvda.avgMove).toBeCloseTo((4 * 0.04 + 0.2) / 5, 12);
    expect(row(page.rows, "ANT").avgMove).toBeCloseTo(0.045, 12);
  });
});

describe("metric 5: gaps and missing names", () => {
  test("a missing close removes both returns that touch it, never bridged", () => {
    const closes = alternating(DEC_DAYS, 0.01).filter(
      (c) => c.date !== "2026-12-17"
    );
    const rets = calendarReturns(closes, DEC_DAYS).map((r) => r.date);
    expect(rets).not.toContain("2026-12-17");
    expect(rets).not.toContain("2026-12-18");
    expect(rets).toContain("2026-12-16");
    expect(rets).toContain("2026-12-21");
    expect(rets).toHaveLength(DEC_DAYS.length - 1 - 2);
    // dailyReturns, unchanged, would bridge 16 → 18 Dec.
    expect(dailyReturns(closes).map((r) => r.date)).toContain("2026-12-18");
  });

  test("a date that is not one of SPY's trading days gives no return", () => {
    const closes: Close[] = [
      { date: "2026-12-18", close: 100 },
      { date: "2026-12-19", close: 200 },
      { date: "2026-12-21", close: 100 },
    ];
    expect(calendarReturns(closes, DEC_DAYS)).toEqual([]);
  });

  test("under 90% of its returns: Not available yet, and out of the average", () => {
    const closes = fixtureCloses(DEC_DAYS);
    closes.NVDA = closes.NVDA.filter((c) => c.date !== "2026-12-18");
    const page = pageFor("1w", closes);
    const nvda = row(page.rows, "NVDA");
    expect(nvda.available).toBe(false);
    expect(nvda.avgMove).toBeNull();
    expect(page.rows[page.rows.length - 1].ticker).toBe("NVDA");
    expect(page.average).toBeCloseTo((0.25 - MOVES.NVDA) / 9, 12);
  });

  test("without the latest close: Not available yet", () => {
    const closes = fixtureCloses(DEC_DAYS);
    closes.TSLA = closes.TSLA.filter((c) => c.date !== "2026-12-22");
    const days = weekdays("2026-09-01", "2026-12-22");
    const long = fixtureCloses(days);
    long.TSLA = long.TSLA.filter((c) => c.date !== "2026-12-22");
    // 3 months keeps 98% of TSLA's returns: only the latest close is missing.
    const page = pageFor("3m", long, days);
    expect(row(page.rows, "TSLA").available).toBe(false);
    expect(row(pageFor("1w", closes).rows, "TSLA").available).toBe(false);
  });

  test("a failed read is Not available yet", () => {
    const closes: Record<string, Close[] | null> = fixtureCloses(DEC_DAYS);
    closes.META = null;
    expect(row(pageFor("1w", closes).rows, "META").available).toBe(false);
  });

  test("ANT not available: the headline says the comparison isn't available yet", () => {
    const closes = fixtureCloses(DEC_DAYS);
    closes.ANT = closes.ANT.slice(0, -1);
    const page = pageFor("1w", closes);
    expect(page.headline).toBe(
      "The comparison isn't available yet: Anthropic's prices are incomplete."
    );
    expect(page.average).toBeCloseTo(0.025, 12);
  });
});

describe("metric 6: the fixed check, 10 trading days ending 21 Dec 2026", () => {
  // Stored split-adjusted closes to 21 Dec, read once through the broker
  // with GetPriceSeries (read-only).
  const fixture = JSON.parse(
    readFileSync("src/tests/fixtures/ant-vs-big-tech-2026-12-21.json", "utf8")
  ) as Record<string, [string, number][]>;
  const closes = Object.fromEntries(
    Object.entries(fixture).map(([t, rows]) => [
      t,
      rows.map(([date, close]) => ({ date, close })),
    ])
  );
  const days = closes.SPY.map((c) => c.date);
  const tf = parseRange("10d");
  const window = resolveWindow(days, tf);
  const page = buildPage({
    tf,
    days,
    window: window as NonNullable<typeof window>,
    latestClose: "2026-12-21",
    closes,
    today: null,
  });

  test.each([
    ["ANT", 3.85],
    ["NVDA", 3.45],
    ["MU", 4.85],
    ["META", 2.29],
    ["GOOGL", 1.92],
    ["AAPL", 1.4],
    ["SPY", 1.22],
  ])("%s %f%%", (ticker, expected) => {
    expect(
      Math.abs((row(page.rows, ticker).avgMove as number) * 100 - expected)
    ).toBeLessThanOrEqual(0.01);
  });

  test("the ten-company average 2.50%", () => {
    expect(page.covered).toEqual({ from: "2026-12-07", to: "2026-12-21" });
    expect(Math.abs((page.average as number) * 100 - 2.5)).toBeLessThanOrEqual(
      0.01
    );
  });
});
