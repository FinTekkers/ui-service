/**
 * US-509: the two projection cards' maths
 * (src/lib/server/bookYieldProjection.ts). Each case is hand-worked with
 * 2-4 securities, to 0.001 points, 0.1 years and $1M: the terminal
 * yield, a maturity bought again at its own length's yield, reopened
 * rows weighted by `issued_amt`, a bill's discount rate turned into an
 * investment yield, 3% compounded growth, the halfway and within-0.25
 * times (counted from the last crossing, null past the horizon), a
 * year's interest in dollars, and the real GDP growth needed at years
 * 1, 5 and 30. The last block runs the recorded 29 Dec files and
 * checks the metric-5 bands (R8).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  billDiscountToInvestment,
  gdpFourQuarterGrowth,
  gdpGrowthNeeded,
  interestHistory,
  interestProjection,
  mspdSecurities,
  originalLength,
  projectYield,
  type CurveYields,
  type InterestPoint,
  type ProjectionHolding,
  type YieldLine,
} from "$lib/server/bookYieldProjection";

const holding = (
  cusip: string,
  face: number,
  yieldPct: number,
  issueDate: string,
  maturityDate: string
): ProjectionHolding => ({ cusip, face, yieldPct, issueDate, maturityDate });

/** `n` months of flat dollars growing `yearly` a year, from $1T. */
function growingDollars(yearly: number, n = 360): InterestPoint[] {
  const out: InterestPoint[] = [];
  const [y, m] = [2026, 11];
  for (let t = 0; t <= n; t++) {
    const total = m - 1 + t;
    const year = y + Math.floor(total / 12);
    const month = String((total % 12) + 1).padStart(2, "0");
    out.push({
      month: `${year}-${month}`,
      dollars: 1e12 * Math.pow(1 + yearly, t / 12),
    });
  }
  return out;
}

/** A flat yield line at `pct` from `start`, one point a month. */
function flatLine(start: string, pct: number, months = 360): YieldLine {
  const [y, m, d] = start.split("-").map(Number);
  const points = [];
  for (let t = 0; t <= months; t++) {
    const total = m - 1 + t;
    const year = y + Math.floor(total / 12);
    const month = String((total % 12) + 1).padStart(2, "0");
    const last = new Date(Date.UTC(year, Number(month), 0)).getUTCDate();
    points.push({
      date: `${year}-${month}-${String(Math.min(d, last)).padStart(2, "0")}`,
      pct,
    });
  }
  return {
    points,
    terminalPct: pct,
    halfwayYears: 0,
    within025Years: 0,
    in10YearsPct: pct,
  };
}

describe("originalLength", () => {
  test("a 10-year note rounds to 10y and a 91-day bill to 13w", () => {
    expect(originalLength("2016-01-15", "2026-01-15")).toBe("10y");
    expect(originalLength("2026-10-15", "2027-01-14")).toBe("13w");
  });

  test("a 35-day bill ties 4w and 6w and goes to the shorter one", () => {
    expect(originalLength("2026-01-01", "2026-02-05")).toBe("4w");
  });

  test("a 9-week cash management bill rounds to 8w", () => {
    expect(originalLength("2026-01-01", "2026-03-05")).toBe("8w");
  });
});

describe("billDiscountToInvestment", () => {
  test("a 91-day bill at a 4% discount rate earns the bond-equivalent rate", () => {
    // By hand: priced at 100 x (1 - 0.04 x 91/360), then the simple
    // formula over 365 days (no 29 February in the year on).
    const price = 100 * (1 - (4 / 100) * (91 / 360));
    const expected = ((100 - price) / price) * (365 / 91) * 100;
    expect(billDiscountToInvestment(4, "2026-01-06", "2026-04-07")).toBeCloseTo(
      expected,
      3
    );
    expect(expected).toBeCloseTo(4.097, 3);
  });
});

describe("mspdSecurities", () => {
  test("a reopened note weights yield_pct by issued_amt, takes the face from the outstanding row and the earliest issue date", () => {
    const rows = [
      {
        record_date: "2026-11-30",
        security_class1_desc: "Notes",
        security_class2_desc: "912828ZQ6",
        issue_date: "2020-05-15",
        maturity_date: "2030-05-15",
        yield_pct: "2.0",
        issued_amt: "100",
        outstanding_amt: "500",
      },
      {
        record_date: "2026-11-30",
        security_class1_desc: "Notes",
        security_class2_desc: "912828ZQ6",
        issue_date: "2020-06-15",
        maturity_date: "2030-05-15",
        yield_pct: "4.0",
        issued_amt: "300",
        outstanding_amt: "null",
      },
    ];
    expect(mspdSecurities(rows)).toEqual([
      {
        cusip: "912828ZQ6",
        face: 500e6,
        yieldPct: 3.5,
        issueDate: "2020-05-15",
        maturityDate: "2030-05-15",
      },
    ]);
  });

  test("a bill row's discount rate is turned into an investment yield first", () => {
    const rows = [
      {
        record_date: "2026-11-30",
        security_class1_desc: "Bills Maturity Value",
        security_class2_desc: "912797WN3",
        issue_date: "2026-01-06",
        maturity_date: "2026-04-07",
        yield_pct: "4.0",
        issued_amt: "100",
        outstanding_amt: "100",
      },
    ];
    const [bill] = mspdSecurities(rows) ?? [];
    expect(bill.yieldPct).toBeCloseTo(
      billDiscountToInvestment(4, "2026-01-06", "2026-04-07"),
      6
    );
    expect(bill.yieldPct).toBeCloseTo(4.097, 3);
  });

  test("totals and TIPS rows are left out; a held CUSIP with no face row, no yield or no dates gives null", () => {
    const good = {
      record_date: "2026-11-30",
      security_class1_desc: "Notes",
      security_class2_desc: "912828ZQ6",
      issue_date: "2020-05-15",
      maturity_date: "2030-05-15",
      yield_pct: "2.0",
      issued_amt: "100",
      outstanding_amt: "500",
    };
    const noise = [
      { ...good, security_class2_desc: "Total Treasury Bills" },
      {
        ...good,
        security_class1_desc: "Inflation-Protected Securities",
        security_class2_desc: "91282CJL2",
      },
    ];
    expect(mspdSecurities([good, ...noise])?.map((h) => h.cusip)).toEqual([
      "912828ZQ6",
    ]);
    expect(mspdSecurities([{ ...good, outstanding_amt: "null" }])).toBeNull();
    expect(mspdSecurities([{ ...good, yield_pct: "null" }])).toBeNull();
    expect(mspdSecurities([{ ...good, issue_date: null }])).toBeNull();
  });
});

describe("projectYield", () => {
  // Three holdings of 100 at a yield of 0, no growth: A is a 2y note
  // rolling at month 2 to 6%, B a 5y note rolling at month 55 to 3%, C
  // a 30y bond that never rolls at 0%. The terminal yield is 3%.
  const THREE: ProjectionHolding[] = [
    holding("A", 100, 0, "2025-01-15", "2027-01-15"),
    holding("B", 100, 0, "2026-06-15", "2031-06-15"),
    holding("C", 100, 0, "2020-01-15", "2050-01-15"),
  ];
  const CURVE: CurveYields = { "2y": 6, "5y": 3, "30y": 0 };

  test("the terminal yield is each length's face share times today's yield for it", () => {
    const line = projectYield(THREE, "2026-11-30", CURVE, 0);
    expect(line?.terminalPct).toBeCloseTo(3, 3);
    expect(line?.points).toHaveLength(361);
    expect(line?.points[0]).toEqual({ date: "2026-11-30", pct: 0 });
  });

  test("a maturity is bought again at its own length's yield", () => {
    const line = projectYield(THREE, "2026-11-30", CURVE, 0);
    // A (a 2y) rolls at the January 2027 step to 6%: the average is 2.
    expect(line?.points[1].pct).toBeCloseTo(0, 6);
    expect(line?.points[2].date).toBe("2027-01-30");
    expect(line?.points[2].pct).toBeCloseTo(2, 6);
    // B (a 5y) rolls at the June 2031 step to 3%: the average is 3.
    expect(line?.points[55].pct).toBeCloseTo(3, 6);
    expect(line?.in10YearsPct).toBeCloseTo(3, 3);
  });

  test("the halfway time is 0.2 years and the within-0.25 time is 4.6 years", () => {
    const line = projectYield(THREE, "2026-11-30", CURVE, 0);
    // The gap starts at 3, is 1 from month 2 and 0 from month 55.
    expect(line?.halfwayYears).toBe(0.2);
    expect(line?.within025Years).toBe(4.6);
  });

  test("a gap that crosses back over the bar counts from its last crossing", () => {
    // Faces 1, 2 and 7 at 0, 0 and 10, growing 100% a year: A lands the
    // average on the 10% terminal at month 2, B yanks it back over the
    // 1.5-point bar at month 24 (11.75%), and growth drifts it back
    // under at month 27. A first crossing would say 0.2 years; the
    // answer is 2.3.
    const holdings = [
      holding("A", 1, 0, "2025-01-15", "2027-01-15"),
      holding("B", 2, 0, "2023-11-15", "2028-11-15"),
      holding("C", 7, 10, "2020-01-15", "2050-01-15"),
    ];
    const curve: CurveYields = { "2y": 30, "5y": 35, "30y": 0 };
    const line = projectYield(holdings, "2026-11-30", curve, 1);
    expect(line?.terminalPct).toBeCloseTo(10, 6);
    expect(line?.points[2].pct).toBeCloseTo(10, 6);
    expect(line?.points[24].pct).toBeCloseTo(11.75, 6);
    expect(line?.points[26].pct).toBeCloseTo(11.559, 3);
    expect(line?.halfwayYears).toBe(2.3);
  });

  test("a time never reached within 30 years is null", () => {
    const line = projectYield(
      [holding("A", 100, 2, "2020-01-15", "2057-01-15")],
      "2026-11-30",
      { "30y": 5 },
      0
    );
    // Nothing rolls and nothing grows: the gap stays at 3.
    expect(line?.points[360].pct).toBeCloseTo(2, 6);
    expect(line?.halfwayYears).toBeNull();
    expect(line?.within025Years).toBeNull();
  });

  test.each([
    ["a 90/10 mix starting below the terminal", 90, 10, 2.4466],
    ["a 50/50 mix starting on the terminal", 50, 50, 4],
  ])("3%% compounded growth: %s", (_who, faceA, faceB, expected12) => {
    // Two 30y bonds that never roll, at 2% and 6%, with the curve at
    // 4%: only growth moves the average. After 12 months the added
    // face is 3% of the starting face, at the 4% terminal, so the
    // average is (avg0 + 0.03 x 4) / 1.03. The same growth applies to
    // both the Fed's and the Treasury's line.
    const avg0 = (faceA * 2 + faceB * 6) / (faceA + faceB);
    const line = projectYield(
      [
        holding("A", faceA, 2, "2020-01-15", "2050-01-15"),
        holding("B", faceB, 6, "2020-01-15", "2050-01-15"),
      ],
      "2026-11-30",
      { "30y": 4 },
      0.03
    );
    expect(line?.terminalPct).toBeCloseTo(4, 6);
    expect(line?.points[0].pct).toBeCloseTo(avg0, 6);
    expect(line?.points[12].pct).toBeCloseTo((avg0 + 0.03 * 4) / 1.03, 3);
    expect(line?.points[12].pct).toBeCloseTo(expected12, 3);
  });

  test("growth adds 3% face a year at the starting mix and rolls it like the rest", () => {
    // One 30y bond at 2% with the curve at 6%: after 12 months the
    // face is 3% new money at 6%, so the average is
    // (2 + 0.03 x 6) / 1.03.
    const line = projectYield(
      [holding("A", 100, 2, "2020-01-15", "2050-01-15")],
      "2026-11-30",
      { "30y": 6 },
      0.03
    );
    expect(line?.terminalPct).toBeCloseTo(6, 6);
    expect(line?.points[12].pct).toBeCloseTo((2 + 0.03 * 6) / 1.03, 3);
    expect(line?.points[12].pct).toBeCloseTo(2.1165, 3);
  });

  test("a held length with no curve yield gives null", () => {
    expect(projectYield(THREE, "2026-11-30", { "2y": 6 }, 0)).toBeNull();
  });
});

describe("interestHistory and interestProjection", () => {
  test("a year's interest is face times the average rate, matched by month", () => {
    const history = interestHistory(
      [
        { month: "2026-10", face: 1e12 },
        { month: "2026-11", face: 2e12 },
      ],
      [
        { date: "2026-10-31", pct: 5 },
        { date: "2026-11-30", pct: 4 },
      ]
    );
    expect(history).toEqual([
      { month: "2026-10", dollars: 5e10 },
      { month: "2026-11", dollars: 8e10 },
    ]);
  });

  test("a month missing the face or the rate is dropped, and only the last months are kept", () => {
    const history = interestHistory(
      [{ month: "2026-11", face: 2e12 }],
      [
        { date: "2026-10-31", pct: 5 },
        { date: "2026-11-30", pct: 4 },
      ],
      1
    );
    expect(history).toEqual([{ month: "2026-11", dollars: 8e10 }]);
  });

  test("the projection starts from now and grows the face 3% a year times the Treasury line", () => {
    const line = flatLine("2026-11-30", 5);
    const projection = interestProjection(
      { month: "2026-11", dollars: 5e10 },
      line,
      1e12
    );
    expect(projection).toHaveLength(361);
    expect(projection[0]).toEqual({ month: "2026-11", dollars: 5e10 });
    expect(projection[12].month).toBe("2027-11");
    expect(projection[12].dollars).toBeCloseTo(5.15e10, -6);
    expect(projection[120].dollars).toBeCloseTo(1e12 * 1.03 ** 10 * 0.05, -6);
  });
});

describe("gdpGrowthNeeded and gdpFourQuarterGrowth", () => {
  test("with interest growing 5% a year and 2% inflation, 2.94% real growth is needed at years 1, 5 and 30", () => {
    const needed = gdpGrowthNeeded(growingDollars(0.05), 2);
    expect(needed).toHaveLength(30);
    const expected = (1.05 / 1.02 - 1) * 100;
    expect(needed[0].years).toBe(1);
    expect(needed[0].pct).toBeCloseTo(expected, 6);
    expect(needed[4].pct).toBeCloseTo(expected, 6);
    expect(needed[29].pct).toBeCloseTo(expected, 6);
    expect(expected).toBeCloseTo(2.941, 3);
  });

  test("real GDP growth is the latest quarter over the one four quarters before", () => {
    const quarters = [
      "2025-07-01",
      "2025-10-01",
      "2026-01-01",
      "2026-04-01",
      "2026-07-01",
    ].map((date, i) => ({ date, pct: 100 + i }));
    expect(gdpFourQuarterGrowth(quarters)?.date).toBe("2026-07-01");
    expect(gdpFourQuarterGrowth(quarters)?.pct).toBeCloseTo(4, 6);
    expect(gdpFourQuarterGrowth(quarters.slice(1))).toBeNull();
  });
});

describe("metric 5 (R8): the recorded 29 Dec files", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test("the recorded files give the metric-5 Treasury and interest bands", async () => {
    const [
      {
        loadMspdMarketable,
        loadMspdFace,
        loadParCurve,
        loadT10yie,
        loadGdpc1,
        loadMarketableAvg,
        resetRatesCaches,
      },
      t3,
      t1,
      avg,
    ] = await Promise.all([
      import("$lib/server/rates-public"),
      import("./fixtures/us-509/mspd_table_3_market.json"),
      import("./fixtures/us-509/mspd_table_1.json"),
      import("./fixtures/us-509/avg_rates.json"),
    ]);
    const curveCsv = (await import("./fixtures/us-509/curve-2026.csv?raw"))
      .default as string;
    const t10yieCsv = (await import("./fixtures/us-509/t10yie.csv?raw"))
      .default as string;
    const gdpc1Csv = (await import("./fixtures/us-509/gdpc1.csv?raw"))
      .default as string;
    resetRatesCaches();
    const bodies: [string, string][] = [
      ["mspd_table_3_market", JSON.stringify(t3.default)],
      ["mspd_table_1", JSON.stringify(t1.default)],
      ["daily-treasury-rates.csv", curveCsv],
      ["id=T10YIE", t10yieCsv],
      ["id=GDPC1", gdpc1Csv],
      ["avg_interest_rates", JSON.stringify(avg.default)],
    ];
    const fetchImpl = (async (url: string) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => bodies.find(([key]) => url.includes(key))?.[1] ?? "",
    })) as unknown as Parameters<typeof loadMspdMarketable>[0];
    const [mspd, face, curve, t10yie, gdpc1, marketable] = await Promise.all([
      loadMspdMarketable(fetchImpl),
      loadMspdFace(fetchImpl),
      loadParCurve(fetchImpl),
      loadT10yie(fetchImpl),
      loadGdpc1(fetchImpl),
      loadMarketableAvg(fetchImpl),
    ]);
    expect(mspd?.recordDate).toBe("2026-11-30");
    expect(curve?.date).toBe("2026-12-28");
    const holdings = mspdSecurities(mspd?.rows ?? []);
    const line = projectYield(
      holdings ?? [],
      "2026-11-30",
      curve?.yields ?? {}
    );
    expect(line?.terminalPct).toBeCloseTo(4.95, 1);
    expect(Math.abs((line?.terminalPct ?? 0) - 4.95)).toBeLessThanOrEqual(0.05);
    expect(Math.abs((line?.halfwayYears ?? -1) - 2.8)).toBeLessThanOrEqual(1);
    expect(Math.abs((line?.within025Years ?? -1) - 12.7)).toBeLessThanOrEqual(
      1
    );
    expect(Math.abs((line?.in10YearsPct ?? 0) - 4.68)).toBeLessThanOrEqual(
      0.05
    );
    const history = interestHistory(face ?? [], marketable ?? []);
    expect(history).toHaveLength(240);
    const now = history[history.length - 1];
    expect(now.month).toBe("2026-11");
    const within2pct = (value: number, target: number) =>
      expect(Math.abs(value - target) / target).toBeLessThanOrEqual(0.02);
    within2pct(now.dollars, 1.074e12);
    const faceNow = face?.find((f) => f.month === now.month)?.face ?? 0;
    const projection = interestProjection(now, line as YieldLine, faceNow);
    within2pct(projection[60].dollars, 1.557e12);
    within2pct(projection[120].dollars, 1.862e12);
    within2pct(projection[360].dollars, 3.56e12);
    const inflation = t10yie?.[t10yie.length - 1];
    expect(inflation).toEqual({ date: "2026-12-28", pct: 2.17 });
    const needed = gdpGrowthNeeded(projection, inflation?.pct ?? 0);
    expect(Math.abs(needed[4].pct - 5.4)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(needed[9].pct - 3.4)).toBeLessThanOrEqual(0.2);
    expect(Math.abs(needed[29].pct - 1.9)).toBeLessThanOrEqual(0.2);
    expect(
      Math.abs((gdpFourQuarterGrowth(gdpc1 ?? [])?.pct ?? 0) - 2.3)
    ).toBeLessThanOrEqual(0.2);
    resetRatesCaches();
  });
});
