/**
 * US-505: the SOMA average coupon's maths (src/lib/server/soma-coupon.ts),
 * renamed in place and widened from US-500's notes-only card. From fixed
 * trades, built as proto Positions and read through somaCouponRowOf, the
 * average is weighted by face, counts TREASURY_NOTE, TREASURY_BOND and
 * TIPS, sums bills and floating-rate notes as face left out, ages both
 * out at maturity, and leaves out a security maturing on or before the
 * week. The months-in-a-row count, the low and the face now match
 * hand-worked values. Guardrail: a point with no source data is never
 * drawn or carried forward, and a security with no coupon is never
 * counted at 0%.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { somaCouponSpec } from "$lib/free/charts";
import { SOMA_COUPON_LINE_NAMES } from "$lib/free/soma";
import {
  somaCouponView,
  somaCouponWeeks,
  type SomaCouponWeeks,
} from "$lib/server/soma-coupon";
import type { SomaCouponTrade } from "./fixtures/soma-coupon-data";
import { somaCouponRowsOf } from "./helpers/somaCoupon";

const trade = (
  tradeDate: string | null,
  cusip: string | null,
  maturityDate: string | null,
  couponPct: string | null,
  directedQuantity: string | null,
  productType = "TREASURY_NOTE"
): SomaCouponTrade => ({
  tradeDate,
  productType,
  cusip,
  maturityDate,
  couponPct,
  directedQuantity,
});

function weeksOf(trades: SomaCouponTrade[], upTo: string): SomaCouponWeeks {
  const weeks = somaCouponWeeks(somaCouponRowsOf(trades), upTo);
  if (!weeks) throw new Error("expected weeks");
  return weeks;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("somaCouponWeeks", () => {
  test("metric 1 (R1): the average is the hand-worked face-weighted value of the note, bond and TIPS; the bill and FRN faces are left out exactly; the mortgage bond and cash are in neither", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "1.00", "100"),
        trade(
          "2019-01-02",
          "B",
          "2030-01-15",
          "3.00",
          "300",
          "TREASURY_BOND"
        ),
        trade("2019-01-02", "C", "2030-01-15", "2.00", "200", "TIPS"),
        trade("2019-01-02", "D", "2019-06-01", null, "5000", "TBILL"),
        trade(
          "2019-01-02",
          "E",
          "2021-06-01",
          null,
          "700",
          "TREASURY_FRN"
        ),
        trade(
          "2019-01-02",
          "F",
          "2050-01-15",
          "9.00",
          "10000",
          "MORTGAGE_BACKED"
        ),
        trade("2019-01-02", null, null, null, "-10000", "CURRENCY"),
        // Zero par: skipped, whatever it lacks.
        trade("2019-01-02", "Z", null, null, "0"),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weeks.leftOutBadFrom).toBeNull();
    // (100×1 + 300×3 + 200×2) ÷ 600 = 2.3333…
    expect(weeks.weeks[0].week).toBe("2019-01-02");
    expect(weeks.weeks[0].face).toBe("600");
    expect(weeks.weeks[0].avgCouponPct).toBeCloseTo(2.333333, 5);
    expect(weeks.weeks[0].leftOut).toEqual({ bills: "5000", frns: "700" });
    const jan = weeks.weeks.find((w) => w.week === "2019-01-30");
    expect(jan?.face).toBe("600");
    expect(jan?.avgCouponPct).toBeCloseTo(2.333333, 5);
    expect(jan?.leftOut).toEqual({ bills: "5000", frns: "700" });
  });

  test("metric 1 (R2): a bill maturing on the week is out there and in before, an FRN maturing the next day is in, and a note maturing on the week is out", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "100"),
        // Matures on the January point: out there, in before.
        trade("2019-01-02", "D", "2019-01-30", "9.00", "1000"),
        trade("2019-01-02", "B", "2019-01-30", null, "5000", "TBILL"),
        // Matures the day after: in at the January point.
        trade("2019-01-02", "C", "2019-01-31", null, "700", "TREASURY_FRN"),
        // Zero par: skipped, whatever it lacks.
        trade("2019-01-02", "Z", null, null, "0", "TBILL"),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weeks.leftOutBadFrom).toBeNull();
    // (100×2 + 1000×9) ÷ 1100 = 8.3636…
    expect(weeks.weeks[0].week).toBe("2019-01-02");
    expect(weeks.weeks[0].face).toBe("1100");
    expect(weeks.weeks[0].avgCouponPct).toBeCloseTo(8.363636, 5);
    expect(weeks.weeks[0].leftOut).toEqual({ bills: "5000", frns: "700" });
    // D and the bill are out from their maturity week.
    const jan = weeks.weeks.find((w) => w.week === "2019-01-30");
    expect(jan).toEqual({
      week: "2019-01-30",
      avgCouponPct: 2,
      face: "100",
      leftOut: { bills: "0", frns: "700" },
    });
    // The FRN drops out the week after it matures.
    const feb = weeks.weeks.find((w) => w.week === "2019-02-06");
    expect(feb).toEqual({
      week: "2019-02-06",
      avgCouponPct: 2,
      face: "100",
      leftOut: { bills: "0", frns: "0" },
    });
  });

  test.each([
    ["no coupon", trade("2019-06-04", "X", "2030-01-15", null, "50")],
    ["no maturity", trade("2019-06-04", "X", null, "2.00", "50")],
    ["no quantity", trade("2019-06-04", "X", "2030-01-15", "2.00", null)],
    ["no CUSIP", trade("2019-06-04", null, "2030-01-15", "2.00", "50")],
  ])(
    "guardrail: a note row with %s leaves out the weeks from its trade date on, never counted at 0%%",
    (_, bad) => {
      const weeks = weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "100"), bad],
        "2019-07-03"
      );
      expect(weeks.badFrom).toBe("2019-06-04");
      expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-05-29");
    }
  );

  test("guardrail: a note row with no trade date leaves out every week", () => {
    expect(
      somaCouponWeeks(
        somaCouponRowsOf([
          trade("2019-01-02", "A", "2030-01-15", "2.00", "100"),
          trade(null, "X", "2030-01-15", "2.00", "50"),
        ]),
        "2019-07-03"
      )
    ).toBeNull();
  });

  test.each([
    [
      "a bill with no maturity",
      trade("2019-06-04", "X", null, null, "5000", "TBILL"),
    ],
    [
      "an FRN with no CUSIP",
      trade("2019-06-04", null, "2021-06-01", null, "700", "TREASURY_FRN"),
    ],
  ])(
    "guardrail: %s blanks only the left-out figure from its trade date on; the SOMA line is unaffected",
    (_, bad) => {
      const weeks = weeksOf(
        [
          trade("2019-01-02", "A", "2030-01-15", "2.00", "100"),
          trade("2019-01-02", "B", "2019-08-01", null, "5000", "TBILL"),
          bad,
        ],
        "2019-07-03"
      );
      expect(weeks.badFrom).toBeNull();
      expect(weeks.leftOutBadFrom).toBe("2019-06-04");
      // The SOMA weeks run on past the bad bill.
      expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-07-03");
      const before = somaCouponView(weeks, "2019-05-01", [], []);
      expect(before?.fed.length).toBeGreaterThan(0);
      expect(before?.leftOut).toEqual({ bills: "5000", frns: "0" });
      const after = somaCouponView(weeks, "2019-06-05", [], []);
      expect(after?.fed.length).toBeGreaterThan(0);
      expect(after?.leftOut).toBeNull();
    }
  );
});

describe("somaCouponView", () => {
  // N1..N4 bought January to April 2019: a note, a bond, a TIPS and a
  // note; each point hand-worked below.
  const BUYS = [
    trade("2019-01-02", "N1", "2030-01-15", "1.00", "100"),
    trade("2019-02-05", "N2", "2030-01-15", "3.00", "100", "TREASURY_BOND"),
    trade("2019-03-05", "N3", "2030-01-15", "2.00", "100", "TIPS"),
    trade("2019-04-02", "N4", "2030-01-15", "4.00", "300"),
  ];
  const SELLS = [
    trade("2019-05-08", "N3", "2030-01-15", "2.00", "-100", "TIPS"),
    trade("2019-05-08", "N4", "2030-01-15", "4.00", "-300"),
  ];

  test("metric 1: rise, rise, flat, rise gives 1; the face now matches", () => {
    const view = somaCouponView(
      weeksOf(BUYS, "2019-04-03"),
      "2019-04-03",
      [],
      []
    );
    expect(view?.fed).toEqual([
      // 100×1 ÷ 100.
      { date: "2019-01-30", pct: 1, face: "100" },
      // (100×1 + 100×3) ÷ 200.
      { date: "2019-02-27", pct: 2, face: "200" },
      // (100×1 + 100×3 + 100×2) ÷ 300: flat.
      { date: "2019-03-27", pct: 2, face: "300" },
      // (600 + 300×4) ÷ 600.
      { date: "2019-04-03", pct: 3, face: "600" },
    ]);
    expect(view?.risingMonths).toBe(1);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 1 });
    expect(view?.faceNow).toBe("600");
    expect(view?.missing).toEqual([]);
  });

  test("metric 1: after sales the average falls back and now is below it", () => {
    const view = somaCouponView(
      weeksOf([...BUYS, ...SELLS], "2019-06-05"),
      "2019-06-05",
      [],
      []
    );
    expect(view?.fed).toEqual([
      { date: "2019-01-30", pct: 1, face: "100" },
      { date: "2019-02-27", pct: 2, face: "200" },
      { date: "2019-03-27", pct: 2, face: "300" },
      { date: "2019-04-24", pct: 3, face: "600" },
      // N3 and N4 sold May 8: (100×1 + 100×3) ÷ 200.
      { date: "2019-05-29", pct: 2, face: "200" },
      { date: "2019-06-05", pct: 2, face: "200" },
    ]);
    expect(view?.risingMonths).toBe(0);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 1 });
    expect(view?.faceNow).toBe("200");
  });

  test("guardrail: a bad row after the page's week leaves its view intact; on or before it there is no view", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "100"),
        trade("2019-06-04", "X", "2030-01-15", null, "50"),
      ],
      "2019-07-03"
    );
    expect(
      somaCouponView(weeks, "2019-05-01", [], [])?.fed.map((p) => p.date)
    ).toEqual([
      "2019-01-30",
      "2019-02-27",
      "2019-03-27",
      "2019-04-24",
      "2019-05-01",
    ]);
    expect(somaCouponView(weeks, "2019-06-05", [], [])).toBeNull();
  });

  test("a tie for the lowest point goes to the earliest date", () => {
    const weeks: SomaCouponWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      weeks: [
        {
          week: "2019-01-30",
          avgCouponPct: 2,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgCouponPct: 1.5,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2019-03-27",
          avgCouponPct: 1.5,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
      ],
    };
    expect(somaCouponView(weeks, "2019-04-03", [], [])?.low).toEqual({
      date: "2019-02-27",
      pct: 1.5,
    });
  });

  test("metric 1: 1.4300 then 1.4285 marks the second month", () => {
    const weeks: SomaCouponWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      weeks: [
        {
          week: "2019-01-30",
          avgCouponPct: 1.43,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgCouponPct: 1.4285,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
      ],
    };
    const view = somaCouponView(weeks, "2019-02-27", [], []);
    expect(view?.fed).toEqual([
      { date: "2019-01-30", pct: 1.43, face: "100" },
      { date: "2019-02-27", pct: 1.43, face: "100" },
    ]);
    expect(view?.low).toEqual({ date: "2019-02-27", pct: 1.43 });
    expect(view?.risingMonths).toBe(0);
  });

  test("metric 1: 2.7417 then 2.7440 counts as a rise", () => {
    const weeks: SomaCouponWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      weeks: [
        {
          week: "2019-01-30",
          avgCouponPct: 2.7417,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgCouponPct: 2.744,
          face: "100",
          leftOut: { bills: "0", frns: "0" },
        },
      ],
    };
    const view = somaCouponView(weeks, "2019-02-27", [], []);
    expect(view?.fed.map((p) => p.pct)).toEqual([2.74, 2.74]);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 2.74 });
    expect(view?.risingMonths).toBe(1);
  });

  test("guardrail: a holiday Wednesday gives no EFFR point, and the lines never bridge a gap", () => {
    const view = somaCouponView(
      weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "100")],
        "2025-01-08"
      ),
      "2025-01-08",
      [
        { date: "2024-12-24", pct: 4.5 },
        // No row on Wednesday 2024-12-25: Christmas.
        { date: "2024-12-26", pct: 4.5 },
        { date: "2025-01-08", pct: 4.5 },
      ],
      []
    );
    expect(view?.fed.map((p) => p.date)).toContain("2024-12-25");
    expect(view?.effr.map((p) => p.date)).toEqual(["2025-01-08"]);
    if (!view) throw new Error("expected a view");
    const spec = somaCouponSpec(view);
    for (const trace of spec.data) {
      expect(trace.connectgaps).toBe(false);
    }
    const effr = spec.data.find(
      (t) => t.name === SOMA_COUPON_LINE_NAMES.effr
    ) as { x: string[] };
    expect(effr.x).not.toContain("2024-12-25");
  });

  test("guardrail: the government-debt line ends at its last record_date, and its end label shows that value and date", () => {
    const view = somaCouponView(
      weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "100")],
        "2026-12-23"
      ),
      "2026-12-23",
      [],
      [
        { date: "2018-12-31", pct: 2.4 },
        { date: "2026-10-31", pct: 3.61 },
        { date: "2026-11-30", pct: 3.63 },
        { date: "2026-12-31", pct: 3.65 },
      ]
    );
    expect(view?.govDebt).toEqual([
      { date: "2026-10-31", pct: 3.61 },
      { date: "2026-11-30", pct: 3.63 },
    ]);
    if (!view) throw new Error("expected a view");
    const spec = somaCouponSpec(view);
    const label = (
      spec.layout.annotations as {
        xref?: string;
        x: number;
        xshift?: number;
        text: string;
      }[]
    ).find((a) => a.text.endsWith(SOMA_COUPON_LINE_NAMES.govDebt));
    // In the right margin, off the date axis: the axis ends at the last
    // point.
    expect(label?.xref).toBe("paper");
    expect(label?.x).toBe(1);
    expect(label?.xshift).toBe(6);
    expect(label?.text).toContain("3.63%");
  });
});
