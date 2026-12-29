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
  m2Snapshot,
  mspdSecurities,
  newMoneyNeeded,
  originalLength,
  projectYield,
  type CurveYields,
  type InterestPoint,
  type ProjectionHolding,
  type YieldLine,
} from "$lib/server/bookYieldProjection";
import { interestCostView } from "$lib/server/free-soma-coupon";
import {
  DEBT_PATHS,
  monthlyGrowthPath,
  type DebtPath,
} from "$lib/server/debtPaths";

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
    expect(projection[0]).toEqual({
      month: "2026-11",
      dollars: 5e10,
      face: 1e12,
    });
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

describe("US-513 debt paths", () => {
  // The metric-1 mix: one 30-year lot at 4%, $100bn, maturing after 2056
  // on a curve with 30Y at 5%. It never rolls, and neither does the added
  // face, so month t holds F_t at (100 x 4 + (F_t - 100) x 5) / F_t: a
  // year's interest is 4 + 0.05 x (F_t - 100), in $bn.
  const NEVER_ROLLS = [holding("A", 100e9, 4, "2020-01-15", "2057-01-15")];
  const FIVE_PCT: CurveYields = { "30y": 5 };
  const NOW: InterestPoint = { month: "2026-11", dollars: 4e9 };

  /** A path's line and interest from the mixed fixture above. */
  function pathLines(path: DebtPath) {
    const growth = monthlyGrowthPath(path, "2026-11");
    if (!growth) throw new Error(`no growth for ${path.key}`);
    const line = projectYield(NEVER_ROLLS, "2026-11-30", FIVE_PCT, growth);
    if (!line) throw new Error(`no line for ${path.key}`);
    return {
      growth,
      line,
      projection: interestProjection(NOW, line, 100e9, growth),
    };
  }

  const byKey = (key: string): DebtPath => {
    const path = DEBT_PATHS.find((p) => p.key === key);
    if (!path) throw new Error(`no path ${key}`);
    return path;
  };

  test("the table holds 31, 31 and 11 September levels from fiscal 2026, with the published ends", () => {
    expect(DEBT_PATHS.map((p) => p.key)).toEqual(["cbo", "pwbm", "house"]);
    expect(DEBT_PATHS.map((p) => p.debt.length)).toEqual([31, 31, 11]);
    for (const path of DEBT_PATHS) {
      expect(path.firstYear).toBe(2026);
    }
    expect(byKey("cbo").debt[0]).toBe(32095.2);
    expect(byKey("cbo").debt[30]).toBe(167530.2);
    expect(byKey("pwbm").debt[0]).toBe(32245.4);
    expect(byKey("pwbm").debt[30]).toBe(195196.2);
    expect(byKey("house").debt[0]).toBe(32245.4);
    expect(byKey("house").debt[10]).toBe(48476.3);
    expect(DEBT_PATHS.map((p) => p.published)).toEqual([
      "2026-02",
      "2026-12",
      "2026-07",
    ]);
  });

  test.each([
    ["cbo", 358],
    ["pwbm", 358],
    ["house", 118],
  ])(
    "monthlyGrowthPath(%s) from 2026-11 runs to its last September",
    (key, len) => {
      const growth = monthlyGrowthPath(byKey(key), "2026-11");
      expect(growth).toHaveLength(len);
    }
  );

  test("December 2026 grows at the FY2027 rate; October 2027 moves to the FY2028 rate", () => {
    // Entry 0 is Dec 2026, entry 9 Sep 2027, entry 10 Oct 2027.
    for (const path of DEBT_PATHS) {
      const growth = monthlyGrowthPath(path, "2026-11");
      if (!growth) throw new Error(`no growth for ${path.key}`);
      const fy27 = Math.pow(path.debt[1] / path.debt[0], 1 / 12) - 1;
      const fy28 = Math.pow(path.debt[2] / path.debt[1], 1 / 12) - 1;
      expect(growth[0]).toBe(fy27);
      expect(growth[9]).toBe(fy27);
      expect(growth[10]).toBe(fy28);
    }
    // CBO by hand: (34004.5 / 32095.2)^(1/12) - 1 = 0.48271452% a month.
    expect(
      (monthlyGrowthPath(byKey("cbo"), "2026-11") as number[])[0] * 100
    ).toBeCloseTo(0.48271452, 6);
  });

  test.each([
    // key, Dec 2026 interest ($bn), Sep 2036 interest ($bn), year-1 and
    // year-5 GDP growth needed at 2% inflation, hand-worked below.
    ["cbo", 4.02413573, 7.66394174, 5.368695, 4.946047],
    ["pwbm", 4.02720101, 8.6007487, 6.297332, 6.226296],
    ["house", 4.02133132, 6.45304859, 4.52733, 3.774173],
  ])(
    "metric 1: %s matches its hand values in Dec 2026 and Sep 2036, within 0.01%%",
    (key, dec, sep, n1, n5) => {
      const path = byKey(key);
      const { projection } = pathLines(path);
      // The year's rates telescope from the October before the start, so
      // only 10 months of FY2027 compound: face at Sep 2036 is 100 x
      // Sep 2036 over Sep 2027, times 10 months of the FY2027 rate.
      const r27 = path.debt[1] / path.debt[0];
      const faceDec = 100 * Math.pow(r27, 1 / 12);
      const faceSep =
        100 * (path.debt[10] / path.debt[1]) * Math.pow(r27, 10 / 12);
      const within01pct = (value: number, hand: number) =>
        expect(Math.abs(value - hand) / hand).toBeLessThan(1e-4);
      within01pct(projection[1].dollars / 1e9, 4 + 0.05 * (faceDec - 100));
      within01pct(projection[118].dollars / 1e9, 4 + 0.05 * (faceSep - 100));
      expect(projection[1].dollars / 1e9).toBeCloseTo(dec as number, 6);
      expect(projection[118].dollars / 1e9).toBeCloseTo(sep as number, 6);
      // Year 1 is Nov 2027: 10 months of FY2027 and 2 of FY2028. Year 5
      // is Nov 2031: 10 months of FY2027, full FY2028 to FY2031, and 2
      // months of FY2032.
      const r28 = path.debt[2] / path.debt[1];
      const r32 = path.debt[6] / path.debt[5];
      const due1 =
        4 + 0.05 * (100 * Math.pow(r27, 10 / 12) * Math.pow(r28, 2 / 12) - 100);
      const due5 =
        4 +
        0.05 *
          (100 *
            (path.debt[5] / path.debt[1]) *
            Math.pow(r27, 10 / 12) *
            Math.pow(r32, 2 / 12) -
            100);
      const needed = gdpGrowthNeeded(projection, 2);
      expect(needed[0].years).toBe(1);
      expect(needed[0].pct).toBeCloseTo((due1 / 4 / 1.02 - 1) * 100, 6);
      expect(needed[0].pct).toBeCloseTo(n1 as number, 4);
      expect(needed[4].years).toBe(5);
      expect(needed[4].pct).toBeCloseTo(
        (Math.pow(due5 / 4, 1 / 5) / 1.02 - 1) * 100,
        6
      );
      expect(needed[4].pct).toBeCloseTo(n5 as number, 4);
    }
  );

  test.each([
    ["cbo", "2056-09-30", "2056-09", 359, 29],
    ["pwbm", "2056-09-30", "2056-09", 359, 29],
    ["house", "2036-09-30", "2036-09", 119, 9],
  ])(
    "metric 1: %s stops at its source's last month, with %s GDP points",
    (key, lineLast, last, points, gdp) => {
      const { line, projection } = pathLines(byKey(key));
      expect(line.points).toHaveLength(points as number);
      expect(line.points[line.points.length - 1].date).toBe(lineLast);
      expect(projection).toHaveLength(points as number);
      expect(projection[0].month).toBe("2026-11");
      expect(projection[projection.length - 1].month).toBe(last);
      // Guardrail 1: no point past the last month, on either line.
      for (const p of line.points) {
        expect(p.date <= (lineLast as string)).toBe(true);
      }
      for (const p of projection) {
        expect(p.month <= (last as string)).toBe(true);
      }
      expect(gdpGrowthNeeded(projection, 2)).toHaveLength(gdp as number);
    }
  );

  test("the yield line and the interest line agree month by month on every path", () => {
    for (const path of DEBT_PATHS) {
      const { line, projection } = pathLines(path);
      for (const t of [1, 12, 60, 118, projection.length - 1]) {
        const face = projection[t].face as number;
        const pct = line.points[t].pct;
        expect(
          Math.abs(projection[t].dollars - (face / 100) * pct) /
            projection[t].dollars
        ).toBeLessThan(1e-9);
      }
    }
  });

  test("a 3% monthly list matches the scalar 3% line", () => {
    const list = new Array(360).fill(Math.pow(1.03, 1 / 12) - 1);
    const holdings = [holding("A", 100, 2, "2020-01-15", "2050-01-15")];
    const scalar = projectYield(holdings, "2026-11-30", { "30y": 6 }, 0.03);
    const listed = projectYield(holdings, "2026-11-30", { "30y": 6 }, list);
    expect(listed?.points).toEqual(scalar?.points);
    const now: InterestPoint = { month: "2026-11", dollars: 5e10 };
    const flat = flatLine("2026-11-30", 5);
    const dollars = interestProjection(now, flat, 1e12, 0.03);
    const listedDollars = interestProjection(now, flat, 1e12, list);
    expect(listedDollars.map((p) => p.month)).toEqual(
      dollars.map((p) => p.month)
    );
    // The faces compound in a different order, so they agree to float
    // dust, not bit for bit.
    for (const t of [1, 118, 360]) {
      expect(listedDollars[t].dollars).toBeCloseTo(dollars[t].dollars, -6);
      expect(
        Math.abs(
          (listedDollars[t].face as number) - (dollars[t].face as number)
        ) / (dollars[t].face as number)
      ).toBeLessThan(1e-9);
    }
  });

  test("guardrail 1: a start too early for the table gives null, and the path is left out", () => {
    for (const path of DEBT_PATHS) {
      // December 2025 sits in FY2026, which needs Sep 2025: not tabled.
      expect(monthlyGrowthPath(path, "2025-11")).toBeNull();
      // At the last September there is no month left to project.
      const last = `${path.firstYear + path.debt.length - 1}-09`;
      expect(monthlyGrowthPath(path, last)).toBeNull();
    }
  });

  test("guardrail 3: the default growth gives exactly the recorded 3% run", async () => {
    // Recorded from the pre-change engine (verified identical before and
    // after US-513): the three-lot line above at the default growth, and
    // the interest on it from $1T. Any future drift fails here.
    const recorded = (await import("./fixtures/us-513/growth-3pct.json"))
      .default as { line: YieldLine; projection: InterestPoint[] };
    const line = projectYield(
      [
        holding("A", 100, 0, "2025-01-15", "2027-01-15"),
        holding("B", 100, 0, "2026-06-15", "2031-06-15"),
        holding("C", 100, 0, "2020-01-15", "2050-01-15"),
      ],
      "2026-11-30",
      { "2y": 6, "5y": 3, "30y": 0 }
    );
    expect(line).toEqual(recorded.line);
    expect(
      interestProjection(
        { month: "2026-11", dollars: 5e10 },
        line as YieldLine,
        1e12
      )
    ).toEqual(recorded.projection);
  });

  test("guardrail 1: a debt month one month before the line's start grows 0% there, with no NaN", () => {
    const path = byKey("cbo");
    const growth = monthlyGrowthPath(path, "2026-11");
    const line = projectYield(
      NEVER_ROLLS,
      "2026-11-30",
      FIVE_PCT,
      growth as number[]
    );
    if (!line) throw new Error("no line");
    const early = interestProjection(
      { month: "2026-10", dollars: 4e9 },
      line,
      100e9,
      growth as number[]
    );
    for (const p of early) {
      expect(Number.isFinite(p.dollars)).toBe(true);
      expect(Number.isFinite(p.face)).toBe(true);
    }
    // November 2026 is before the line's start: the face is flat and the
    // yield is the line's first point.
    expect(early[1].month).toBe("2026-11");
    expect(early[1].face).toBe(100e9);
    expect(early[1].dollars).toBe((100e9 / 100) * line.points[0].pct);
    expect(early[early.length - 1].month).toBe("2056-09");
  });
});

describe("US-515: new money needed a year", () => {
  // A fixed mix that never rolls: one 30-year lot at 2%, $100bn,
  // maturing after 2056 on a curve with 30Y at 5%. Month t holds F_t at
  // (100 x 2 + (F_t - 100) x 5) / F_t, so a year's interest is
  // 2 + 0.03 x (F_t - 100), in $bn. Real GDP grows 2.28% (four
  // quarters of 100, then 102.28), inflation is 2.17%, and M2 is the
  // latest $23,623.4bn.
  const TWO_PCT = [holding("A", 100e9, 2, "2020-01-15", "2057-01-15")];
  const CURVE: CurveYields = { "30y": 5 };

  function metric1View() {
    const line = projectYield(TWO_PCT, "2026-11-30", CURVE);
    if (!line) throw new Error("no line");
    const view = interestCostView(
      {
        line,
        recordDate: "2026-11-30",
        curveDate: "2026-12-28",
        holdings: TWO_PCT,
        yields: CURVE,
      },
      [{ month: "2026-11", face: 100e9 }],
      [{ date: "2026-11-30", pct: 2 }],
      [{ date: "2026-12-28", pct: 2.17 }],
      [
        { date: "2025-07-01", pct: 100 },
        { date: "2025-10-01", pct: 100 },
        { date: "2026-01-01", pct: 100 },
        { date: "2026-04-01", pct: 100 },
        { date: "2026-07-01", pct: 102.28 },
      ],
      [
        { date: "2025-11-01", pct: 22253.2 },
        { date: "2026-11-01", pct: 23623.4 },
      ]
    );
    if (!view) throw new Error("no view");
    return view;
  }

  test("metric 1: 3% and CBO match hand-worked dollars and % of M2 at September 2031 and 2036", () => {
    // By hand: g = 1.0228 x 1.0217 = 1.04499476, so month t is covered
    // to $2bn x g^(t/12): $2.47408647bn at t = 58 (Sep 2031) and
    // $3.08308457bn at t = 118 (Sep 2036). The 3% face is 100 x 1.03^(t/12),
    // giving interest of $2.76788497bn and $3.68655951bn; the CBO face
    // comes from its debt table, giving $3.56183375bn and $5.66394174bn.
    // Each cell is interest minus covered, and over $23,623.4bn in %.
    const view = metric1View();
    const at = (key: string, month: string) => {
      const cell = view.paths
        .find((p) => p.key === key)
        ?.newMoney?.find((p) => p.month === month);
      if (!cell) throw new Error(`no ${key} ${month}`);
      return cell;
    };
    expect(at("3pct", "2031-09").dollars / 1e9).toBeCloseTo(0.2937985, 6);
    expect(at("3pct", "2031-09").m2Pct).toBeCloseTo(0.001244, 6);
    expect(at("3pct", "2036-09").dollars / 1e9).toBeCloseTo(0.60347494, 6);
    expect(at("3pct", "2036-09").m2Pct).toBeCloseTo(0.002555, 6);
    expect(at("cbo", "2031-09").dollars / 1e9).toBeCloseTo(1.08774728, 6);
    expect(at("cbo", "2031-09").m2Pct).toBeCloseTo(0.004605, 6);
    expect(at("cbo", "2036-09").dollars / 1e9).toBeCloseTo(2.58085717, 6);
    expect(at("cbo", "2036-09").m2Pct).toBeCloseTo(0.010925, 6);
  });

  test("a path whose interest falls below what growth covers gives exactly 0", () => {
    const falling = newMoneyNeeded(
      [
        { month: "2026-11", dollars: 4e9 },
        { month: "2026-12", dollars: 3.9e9 },
        { month: "2027-01", dollars: 3.8e9 },
      ],
      2.28,
      2.17
    );
    expect(falling.map((p) => p.month)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(falling.map((p) => p.dollars)).toEqual([0, 0, 0]);
    expect(newMoneyNeeded([], 2.28, 2.17)).toEqual([]);
  });

  test("each line stops at its source's last month: the House line ends at 2036-09", () => {
    const view = metric1View();
    for (const path of view.paths) {
      expect(path.newMoney?.map((p) => p.month)).toEqual(
        path.projection.map((p) => p.month)
      );
    }
    const house = view.paths.find((p) => p.key === "house");
    expect(house?.newMoney).toHaveLength(119);
    expect(house?.newMoney?.[118]?.month).toBe("2036-09");
  });

  test("m2Snapshot reads the latest month in dollars, with its 12-month growth", () => {
    const snap = m2Snapshot([
      { date: "2025-11-01", pct: 22253.2 },
      { date: "2026-06-01", pct: 23077.6 },
      { date: "2026-11-01", pct: 23623.4 },
    ]);
    expect(snap?.date).toBe("2026-11-01");
    expect((snap?.dollars ?? 0) / 1e9).toBeCloseTo(23623.4, 9);
    expect(snap?.growth12mPct).toBeCloseTo(6.1573167, 6);
  });

  test("m2Snapshot without the month 12 months back has null growth; an empty series is null", () => {
    const snap = m2Snapshot([{ date: "2026-11-01", pct: 23623.4 }]);
    expect(snap?.dollars).toBeGreaterThan(0);
    expect(snap?.growth12mPct).toBeNull();
    expect(m2Snapshot([])).toBeNull();
  });

  test("metric 4: the recorded files reproduce the owner's new-money table", async () => {
    const [
      {
        loadMspdMarketable,
        loadMspdFace,
        loadParCurve,
        loadT10yie,
        loadGdpc1,
        loadM2sl,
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
    const m2slCsv = (await import("./fixtures/us-515/m2sl.csv?raw"))
      .default as string;
    resetRatesCaches();
    try {
      const bodies: [string, string][] = [
        ["mspd_table_3_market", JSON.stringify(t3.default)],
        ["mspd_table_1", JSON.stringify(t1.default)],
        ["daily-treasury-rates.csv", curveCsv],
        ["id=T10YIE", t10yieCsv],
        ["id=GDPC1", gdpc1Csv],
        ["id=M2SL", m2slCsv],
        ["avg_interest_rates", JSON.stringify(avg.default)],
      ];
      const fetchImpl = (async (url: string) => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => bodies.find(([key]) => url.includes(key))?.[1] ?? "",
      })) as unknown as Parameters<typeof loadMspdMarketable>[0];
      const [mspd, face, curve, t10yie, gdpc1, m2sl, marketable] =
        await Promise.all([
          loadMspdMarketable(fetchImpl),
          loadMspdFace(fetchImpl),
          loadParCurve(fetchImpl),
          loadT10yie(fetchImpl),
          loadGdpc1(fetchImpl),
          loadM2sl(fetchImpl),
          loadMarketableAvg(fetchImpl),
        ]);
      const holdings = mspdSecurities(mspd?.rows ?? []);
      const line = projectYield(
        holdings ?? [],
        "2026-11-30",
        curve?.yields ?? {}
      );
      if (!line || !holdings || !curve) throw new Error("no line");
      const view = interestCostView(
        {
          line,
          recordDate: "2026-11-30",
          curveDate: curve.date,
          holdings,
          yields: curve.yields,
        },
        face ?? [],
        marketable ?? [],
        t10yie,
        gdpc1,
        m2sl
      );
      if (!view) throw new Error("no view");
      // The owner's live inputs: 2.28% real growth, 2.17% inflation and
      // M2 of $23.62 trillion in November 2026.
      expect(view.gdp?.pct).toBeCloseTo(2.28, 2);
      expect(view.inflation?.pct).toBe(2.17);
      expect((view.m2?.dollars ?? 0) / 1e12).toBeCloseTo(23.62, 2);
      expect(view.dates.m2).toBe("2026-11-01");
      // The owner's table, in $ trillions at September 2031 / 2036 /
      // 2046 / 2056, each within 0.02; the House plan ends at 2036-09.
      const months = ["2031-09", "2036-09", "2046-09", "2056-09"];
      const expected: [string, (number | null)[]][] = [
        ["3pct", [0.22, 0.2, 0.01, 0]],
        ["cbo", [0.45, 0.78, 1.79, 3.59]],
        ["pwbm", [0.55, 1.05, 2.52, 4.79]],
        ["house", [0.36, 0.42, null, null]],
      ];
      for (const [key, cells] of expected) {
        const path = view.paths.find((p) => p.key === key);
        if (!path?.newMoney) throw new Error(`no ${key} new money`);
        cells.forEach((want, i) => {
          const got = path.newMoney?.find((p) => p.month === months[i]);
          if (want === null) {
            expect(got, `${key} ${months[i]} is past its end`).toBeUndefined();
          } else {
            expect(
              Math.abs((got?.dollars ?? 0) / 1e12 - want),
              `${key} ${months[i]}`
            ).toBeLessThanOrEqual(0.02);
          }
        });
      }
      // CBO as % of M2: 1.9 / 3.3 / 7.6 / 15.2, each within 0.1.
      const cbo = view.paths.find((p) => p.key === "cbo");
      [1.9, 3.3, 7.6, 15.2].forEach((want, i) => {
        const got = cbo?.newMoney?.find((p) => p.month === months[i])?.m2Pct;
        expect(
          Math.abs((got ?? -1) - want),
          `CBO ${months[i]} %`
        ).toBeLessThanOrEqual(0.1);
      });
      // All of the interest at September 2036 is 10.3% of M2 for CBO.
      expect(cbo?.at?.m2Pct).toBeCloseTo(10.3, 1);
    } finally {
      resetRatesCaches();
    }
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
