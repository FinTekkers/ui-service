/**
 * US-507: the SOMA book yield's maths (src/lib/server/soma-book-yield.ts).
 * From fixed trade rows the yields match hand-worked cases to within
 * 0.001 points: a note bought above par, a bond bought below par, a
 * 91-day bill, a bill over 182 days, a security bought twice then partly
 * sold, a matured security, and a purchase stored at 100 (left out, and
 * the covered share falls by its face). Each case names its source in a
 * comment: the hand working, verified by substituting the yield back
 * into the price equation. Guardrails: a point with no source data is
 * never drawn or carried forward, a purchase at 100 is never counted at
 * a yield, and an unknown transaction type blanks the weeks from its
 * date instead of being skipped silently.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import Decimal from "decimal.js";
import { somaBookYieldSpec } from "$lib/free/charts";
import { SOMA_BOOK_YIELD_LINE_NAMES } from "$lib/free/soma";
import {
  billInvestmentYield,
  billSettlementDate,
  purchaseYield,
  somaBookYieldView,
  somaBookYieldWeeks,
  streetYield,
  type SomaBookYieldWeeks,
  type SomaTradeRow,
} from "$lib/server/soma-book-yield";

const trade = (
  tradeDate: string | null,
  cusip: string | null,
  maturityDate: string | null,
  couponPct: string | null,
  price: string | null,
  quantity: string | null,
  productType: string | null = "TREASURY_NOTE",
  transactionType: string | null = "BUY",
  issueDate: string | null = null
): SomaTradeRow => ({
  tradeDate,
  transactionType,
  productType,
  cusip,
  maturityDate,
  issueDate,
  couponPct,
  price,
  quantity,
});

function weeksOf(trades: SomaTradeRow[], upTo: string): SomaBookYieldWeeks {
  const weeks = somaBookYieldWeeks(trades, upTo);
  if (!weeks) throw new Error("expected weeks");
  return weeks;
}

/** The week of `week` in `weeks`, throwing when missing. */
function weekOf(weeks: SomaBookYieldWeeks, week: string) {
  const found = weeks.weeks.find((w) => w.week === week);
  if (!found) throw new Error(`expected week ${week}`);
  return found;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("streetYield", () => {
  test("metric 1: a note bought above par, with accrued interest, yields 1.7225%", () => {
    // Hand working: a 10-year 2% note settling 15 Mar 2019 at 102.50,
    // maturing 15 Jan 2029. Coupons fall on 15 Jan and 15 Jul, so the
    // current period runs 15 Jan to 15 Jul 2019 (181 days) with 59 days
    // accrued. Accrued = 1.00 x 59/181 = 0.32597, dirty = 102.82597.
    // Bisection over the 20 remaining payments gives 1.72252%; putting
    // it back prices the note at 102.82597 to 3e-8.
    const pct = streetYield(
      new Decimal("102.50"),
      new Decimal("2"),
      "2019-03-15",
      "2029-01-15"
    );
    expect(Math.abs(pct - 1.7225)).toBeLessThan(0.001);
    expect(pct).toBeLessThan(2);
  });

  test("metric 1: a one-year note at 99 checks against its closed-form quadratic, 6.0456%", () => {
    // Hand working: a 1-year 5% note settling on a coupon date at 99, so
    // accrued is 0 and 2.5v + 102.5v^2 = 99 with v = 1/(1+y/2).
    // v = (sqrt(40596.25) - 2.5)/205 = 0.97065908, so
    // y = 2 x (1/v - 1) = 6.04557%.
    const pct = streetYield(
      new Decimal("99"),
      new Decimal("5"),
      "2024-01-15",
      "2025-01-15"
    );
    expect(Math.abs(pct - 6.0456)).toBeLessThan(0.001);
    expect(pct).toBeGreaterThan(5);
  });

  test("metric 1: a bond bought below par yields 3.2626%", () => {
    // Hand working: a 30-year 3% bond settling on a coupon date at
    // 95.00, so accrued is 0 and the first of 60 payments is a full
    // period away. Bisection gives 3.26258%; putting it back prices the
    // bond at 95.00 to 6e-8.
    const pct = streetYield(
      new Decimal("95.00"),
      new Decimal("3"),
      "2020-02-15",
      "2050-02-15"
    );
    expect(Math.abs(pct - 3.2626)).toBeLessThan(0.001);
    expect(pct).toBeGreaterThan(3);
  });

  test("in its final period a note uses simple interest: exactly 4.00%", () => {
    // Hand working: a 2% note settling 15 Oct 2028 at 99.50, maturing 15
    // Jan 2029. The last period runs 15 Jul 2028 to 15 Jan 2029 (184
    // days) with 92 days left, so f = 1/2, accrued = 0.50 and dirty =
    // 100.00. y = 2 x (101/100 - 1)/(1/2) = 4.00% exactly.
    expect(
      streetYield(
        new Decimal("99.50"),
        new Decimal("2"),
        "2028-10-15",
        "2029-01-15"
      )
    ).toBeCloseTo(4, 10);
  });

  test("near par the yield is near the coupon", () => {
    // A 10-year 2% note at 99.9999 on a coupon date: the yield can only
    // sit just above 2%.
    const pct = streetYield(
      new Decimal("99.9999"),
      new Decimal("2"),
      "2024-01-15",
      "2034-01-15"
    );
    expect(pct).toBeGreaterThan(2);
    expect(pct).toBeLessThan(2.001);
  });

  test("metric 1: a bond maturing on 31 August keeps month ends, yielding 5.7344%", () => {
    // Hand working: a 3% bond settling 15 Sep 2028 at 95.00, maturing 31
    // Aug 2030. Coupon dates are counted from the maturity, so month ends
    // are kept: 31 Aug 2030, 28 Feb 2030, 31 Aug 2029, 28 Feb 2029. The
    // current period runs 31 Aug 2028 to 28 Feb 2029 (181 days) with 15
    // days accrued. Bisection gives 5.73445%; counting from the previous
    // date instead (31 Aug, 28 Feb, 28 Aug) gives 5.74454%, which this
    // test tells apart.
    const pct = streetYield(
      new Decimal("95.00"),
      new Decimal("3"),
      "2028-09-15",
      "2030-08-31"
    );
    expect(Math.abs(pct - 5.7344)).toBeLessThan(0.001);
  });
});

describe("billInvestmentYield", () => {
  test("metric 1: a 91-day bill at 99.00 yields 4.0515%", () => {
    // Hand working: (100 - 99)/99 x 365/91 x 100 = 4.05150%. B is 365:
    // no 29 February falls within the 12 months after 2026-10-15.
    const pct = billInvestmentYield(
      new Decimal("99.00"),
      "2026-10-15",
      "2027-01-14"
    );
    expect(Math.abs(pct - 4.0515)).toBeLessThan(0.001);
  });

  test("metric 1: at exactly 182 days the simple formula holds, 3.0541%", () => {
    // Hand working: (100 - 98.50)/98.50 x 365/182 x 100 = 3.05405%. B is
    // 365: no 29 February within the 12 months after 2026-01-15.
    const pct = billInvestmentYield(
      new Decimal("98.50"),
      "2026-01-15",
      "2026-07-16"
    );
    expect(Math.abs(pct - 3.0541)).toBeLessThan(0.001);
  });

  test("metric 1: at 183 days the Treasury quadratic holds, 3.0372%", () => {
    // The brief's check: 98.5 from 2026-01-15 to 2026-07-17 is 3.0372%.
    // Hand working: d = 183, B = 365, so a = 183/(2x365) - 0.25,
    // b = 183/365 and c = (98.50 - 100)/98.50.
    // (-b + sqrt(b^2 - 4ac))/2a = 3.03724%, and putting it back gives
    // a x i^2 + b x i + c = 0 to 1e-15.
    const pct = billInvestmentYield(
      new Decimal("98.50"),
      "2026-01-15",
      "2026-07-17"
    );
    expect(Math.abs(pct - 3.0372)).toBeLessThan(0.001);
  });

  test("metric 1: a 183-day bill with B = 366 takes i = -c/b, 3.0457%", () => {
    // Hand working: 183 days at 98.50, settling 2023-07-17, so B is 366
    // (29 Feb 2024 falls within the 12 months after). a =
    // 183/(2x366) - 0.25 = 0, so i = -c/b with b = 183/366 and
    // c = (98.50 - 100)/98.50: 3.04569%.
    const pct = billInvestmentYield(
      new Decimal("98.50"),
      "2023-07-17",
      "2024-01-16"
    );
    expect(Math.abs(pct - 3.0457)).toBeLessThan(0.001);
  });

  test("metric 1: a bill over 182 days with B = 365 yields 4.7094%", () => {
    // The brief's check: 95.5 from 2023-01-15 to 2024-01-11 is 4.7094%.
    // Hand working: 361 days, B is 365 (29 Feb 2024 falls after the 12
    // months after 2023-01-15, which end 2024-01-15). The quadratic with
    // a = 361/(2x365) - 0.25 gives 4.70942%, and putting it back zeroes
    // the equation to 1e-15.
    const pct = billInvestmentYield(
      new Decimal("95.50"),
      "2023-01-15",
      "2024-01-11"
    );
    expect(Math.abs(pct - 4.7094)).toBeLessThan(0.001);
  });

  test("metric 1: a bill over 182 days with B = 366 yields 4.6834%", () => {
    // The brief's check: 95.5 from 2024-01-25 to 2025-01-23 is 4.6834%.
    // Hand working: 364 days, B is 366 (29 Feb 2024 falls within the 12
    // months after 2024-01-25). The quadratic gives 4.68340%.
    const pct = billInvestmentYield(
      new Decimal("95.50"),
      "2024-01-25",
      "2025-01-23"
    );
    expect(Math.abs(pct - 4.6834)).toBeLessThan(0.001);
  });

  test("B is 366 when 29 February falls within the 12 months after settlement: 4.0626%", () => {
    // Hand working: (100 - 99)/99 x 366/91 x 100 = 4.06260%. 29 Feb 2024
    // falls within the 12 months after 2023-06-15.
    const pct = billInvestmentYield(
      new Decimal("99.00"),
      "2023-06-15",
      "2023-09-14"
    );
    expect(Math.abs(pct - 4.0626)).toBeLessThan(0.001);
  });
});

describe("purchaseYield", () => {
  test("metric 1: a purchase stored at exactly 100 has no yield", () => {
    expect(
      purchaseYield(
        trade("2020-01-15", "N", "2030-01-15", "2.00", "100", "100")
      )
    ).toBeNull();
    expect(
      purchaseYield(
        trade("2026-10-15", "B", "2027-01-14", null, "100.00", "100", "TBILL")
      )
    ).toBeNull();
  });

  test.each([
    [
      "a purchase without a price",
      trade("2020-01-15", "N", "2030-01-15", "2.00", null, "100"),
    ],
    [
      "a note purchase without a coupon",
      trade("2020-01-15", "N", "2030-01-15", null, "99", "100"),
    ],
    [
      "a purchase settling on its maturity",
      trade("2030-01-15", "N", "2030-01-15", "2.00", "99", "100"),
    ],
    [
      "a purchase with no positive price",
      trade("2020-01-15", "N", "2030-01-15", "2.00", "0", "100"),
    ],
  ])("guardrail: %s throws, so the weeks blank from its date", (_, row) => {
    expect(() => purchaseYield(row)).toThrow();
  });

  test("a bill needs no coupon", () => {
    expect(
      purchaseYield(
        trade("2026-10-15", "B", "2027-01-14", null, "99.00", "100", "TBILL")
      )
    ).toBeCloseTo(4.0515, 3);
  });

  test("US-513 metric 2: a 91-day bill stored on the Wednesday six days after its auction settles yields the auction yield", () => {
    // The auction settled Thursday 15 Oct 2026 for 14 Jan 2027 (91 days);
    // the snapshot stores it Wednesday 21 Oct, 85 days out. Shifting back
    // 6 days lands exactly on the 91-day term. Hand yield at 99.00:
    // (100 - 99)/99 x 365/91 x 100 = 4.05150% (no 29 February within the
    // 12 months after, so B is 365).
    expect(billSettlementDate("2026-10-21", "2027-01-14")).toBe("2026-10-15");
    const bought = purchaseYield(
      trade("2026-10-21", "B", "2027-01-14", null, "99.00", "100", "TBILL")
    );
    expect(bought).toBe(
      billInvestmentYield(new Decimal("99.00"), "2026-10-15", "2027-01-14")
    );
    expect(bought).toBeCloseTo(4.0515, 3);
  });

  test("US-513 metric 2: a bill one day off a standard term (holiday) is shifted", () => {
    // Stored Wednesday 21 Oct 2026 for 13 Jan 2027: 84 days out, and no
    // shift back lands exactly on a term (85 to 90 days). Six days back
    // leaves 90 days, one short of 91, so the holiday rule settles it
    // Thursday 15 Oct. Hand yield at 99.00: (1/99) x (365/90) x 100 =
    // 4.09652%.
    expect(billSettlementDate("2026-10-21", "2027-01-13")).toBe("2026-10-15");
    const bought = purchaseYield(
      trade("2026-10-21", "B", "2027-01-13", null, "99.00", "100", "TBILL")
    );
    expect(bought).toBe(
      billInvestmentYield(new Decimal("99.00"), "2026-10-15", "2027-01-13")
    );
    expect(bought).toBeCloseTo(4.0965, 3);
  });

  test("US-513 metric 2: a bill with no standard term within reach keeps its trade date", () => {
    // Stored Wednesday 21 Oct 2026 for 30 Dec 2026: 70 days out, and the
    // six days back (70 to 76 days) touch neither a term nor a term give
    // or take a day, so the price stays on the trade date. Hand yield at
    // 99.00: (1/99) x (365/70) x 100 = 5.26696%.
    expect(billSettlementDate("2026-10-21", "2026-12-30")).toBe("2026-10-21");
    const bought = purchaseYield(
      trade("2026-10-21", "B", "2026-12-30", null, "99.00", "100", "TBILL")
    );
    expect(bought).toBe(
      billInvestmentYield(new Decimal("99.00"), "2026-10-21", "2026-12-30")
    );
    expect(bought).toBeCloseTo(5.267, 3);
  });

  test("US-513 metric 2: a note is not shifted", () => {
    // A 10-year 2% note stored Wednesday 21 Oct 2026 prices on that day,
    // whatever the bill terms say: purchaseYield is exactly the street
    // yield from the trade date.
    const row = trade(
      "2026-10-21",
      "N",
      "2036-10-15",
      "2.00",
      "99.00",
      "100",
      "TREASURY_NOTE"
    );
    expect(purchaseYield(row)).toBe(
      streetYield(
        new Decimal("99.00"),
        new Decimal("2.00"),
        "2026-10-21",
        "2036-10-15"
      )
    );
  });

  test("US-513 pass order: an exact term at shift 5 beats a holiday term at shift 4", () => {
    // Stored Wednesday 21 Oct 2026 for 15 Jan 2027: 86 days out. Four days
    // back leaves 90 days (91 give or take a day), five back leaves
    // exactly 91, and the exact pass runs first, so the smaller shift
    // loses. (An exact match at shift 5 with a holiday match at shift 1
    // cannot happen: the terms sit at least 14 days apart, so a window
    // holding both would need two terms 3 to 5 days apart. Shift 4 is the
    // nearest smaller shift that can.)
    expect(billSettlementDate("2026-10-21", "2027-01-15")).toBe("2026-10-16");
    expect(
      purchaseYield(
        trade("2026-10-21", "B", "2027-01-15", null, "99.00", "100", "TBILL")
      )
    ).toBe(
      billInvestmentYield(new Decimal("99.00"), "2026-10-16", "2027-01-15")
    );
  });
});

describe("somaBookYieldWeeks", () => {
  test("metric 1 (R1): a note bought above par averages alone at its hand-worked 1.7225%, fully covered", () => {
    const weeks = weeksOf(
      [trade("2019-03-15", "N", "2029-01-15", "2.00", "102.50", "100")],
      "2019-04-03"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weeks.leftOutBadFrom).toBeNull();
    const mar = weekOf(weeks, "2019-03-27");
    expect(mar.face).toBe("100");
    expect(mar.coveredPct).toBe(100);
    // The streetYield hand working above: 2% note at 102.50.
    expect(Math.abs((mar.avgYieldPct as number) - 1.7225)).toBeLessThan(0.001);
  });

  test("metric 1: a security bought twice then partly sold keeps the mean yield on half the face", () => {
    // One bill CUSIP, maturing 15 Jan 2020: 100 bought 15 Oct 2019 at
    // 99.00 and 100 bought 15 Nov 2019 at 99.25. Hand yields: 92 days at
    // (1/99) x (366/92) = 4.01845% (29 Feb 2020 falls within the 12
    // months after, so B is 366), and 61 days at (0.75/99.25) x (366/61)
    // = 4.53401%. The 15 Dec sale of 100 shrinks both lots to 50, so the
    // mean, 4.27623%, holds on half the face.
    const trades = [
      trade("2019-10-15", "B", "2020-01-15", null, "99.00", "100", "TBILL"),
      trade("2019-11-15", "B", "2020-01-15", null, "99.25", "100", "TBILL"),
      trade(
        "2019-12-15",
        "B",
        "2020-01-15",
        null,
        null,
        "100",
        "TBILL",
        "SELL"
      ),
    ];
    const weeks = weeksOf(trades, "2020-01-15");
    expect(weeks.badFrom).toBeNull();
    const mean = (4.0184 + 4.534) / 2;
    const before = weekOf(weeks, "2019-11-20");
    expect(before.face).toBe("200");
    expect(before.coveredPct).toBe(100);
    expect(Math.abs((before.avgYieldPct as number) - mean)).toBeLessThan(0.001);
    const after = weekOf(weeks, "2019-12-18");
    expect(after.face).toBe("100");
    expect(after.coveredPct).toBe(100);
    expect(Math.abs((after.avgYieldPct as number) - mean)).toBeLessThan(0.001);
  });

  test("metric 1: a matured security drops out on its week and is in before", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade("2019-01-02", "D", "2019-01-30", "2.00", "99.00", "100"),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weekOf(weeks, "2019-01-23").face).toBe("200");
    const jan = weekOf(weeks, "2019-01-30");
    expect(jan.face).toBe("100");
    expect(jan.coveredPct).toBe(100);
  });

  test("metric 1: a purchase stored at 100 is left out, and the covered share falls by its face", () => {
    const weeks = weeksOf(
      [
        trade("2019-03-15", "N", "2029-01-15", "2.00", "102.50", "100"),
        trade("2019-03-15", "U", "2029-01-15", "2.00", "100", "300"),
      ],
      "2019-04-03"
    );
    expect(weeks.badFrom).toBeNull();
    const mar = weekOf(weeks, "2019-03-27");
    expect(mar.face).toBe("400");
    expect(mar.coveredPct).toBe(25);
    // The average is the priced lot's hand-worked 1.7225% alone.
    expect(Math.abs((mar.avgYieldPct as number) - 1.7225)).toBeLessThan(0.001);
  });

  test("a partial sale over a lot stored at 100 shrinks every lot pro rata; the 100-lot stays uncovered", () => {
    // 100 priced at 102.50 and 100 at 100, then 100 sold: each lot falls
    // to 50, so the covered share is 50% and the average is still the
    // priced lot's 1.7225%.
    const weeks = weeksOf(
      [
        trade("2019-03-15", "N", "2029-01-15", "2.00", "102.50", "100"),
        trade("2019-03-15", "U", "2029-01-15", "2.00", "100", "100"),
        trade(
          "2019-03-20",
          "N",
          "2029-01-15",
          "2.00",
          null,
          "50",
          "TREASURY_NOTE",
          "SELL"
        ),
        trade(
          "2019-03-20",
          "U",
          "2029-01-15",
          "2.00",
          null,
          "50",
          "TREASURY_NOTE",
          "SELL"
        ),
      ],
      "2019-04-03"
    );
    expect(weeks.badFrom).toBeNull();
    const mar = weekOf(weeks, "2019-03-27");
    expect(mar.face).toBe("100");
    expect(mar.coveredPct).toBe(50);
    expect(Math.abs((mar.avgYieldPct as number) - 1.7225)).toBeLessThan(0.001);
  });

  test("a week with no in-scope face has a null covered share, not 0 or NaN", () => {
    const weeks = weeksOf(
      [trade("2019-03-05", "N", "2029-01-15", "2.00", "99.00", "100")],
      "2019-04-03"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weekOf(weeks, "2019-01-02")).toEqual({
      week: "2019-01-02",
      avgYieldPct: null,
      face: "0",
      coveredPct: null,
      leftOut: { tips: "0", frns: "0" },
    });
    const mar = weekOf(weeks, "2019-03-27");
    expect(mar.face).toBe("100");
    expect(mar.coveredPct).toBe(100);
  });

  test("an unknown transaction type blanks the weeks from its date, never skipped silently", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade(
          "2019-06-04",
          "X",
          "2030-01-15",
          "2.00",
          "99.00",
          "50",
          "TREASURY_NOTE",
          "DEPOSIT"
        ),
      ],
      "2019-07-03"
    );
    expect(weeks.badFrom).toBe("2019-06-04");
    expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-05-29");
  });

  test("guardrail: a row with no trade date leaves out every week", () => {
    expect(
      somaBookYieldWeeks(
        [
          trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
          trade(null, "X", "2030-01-15", "2.00", "99.00", "50"),
        ],
        "2019-07-03"
      )
    ).toBeNull();
  });

  test.each([
    [
      "no product type",
      trade("2019-06-04", "X", "2030-01-15", "2.00", "99.00", "50", null),
    ],
    [
      "no CUSIP",
      trade("2019-06-04", null, "2030-01-15", "2.00", "99.00", "50"),
    ],
    ["no maturity", trade("2019-06-04", "X", null, "2.00", "99.00", "50")],
    [
      "no quantity",
      trade("2019-06-04", "X", "2030-01-15", "2.00", "99.00", null),
    ],
    [
      "no price on a purchase",
      trade("2019-06-04", "X", "2030-01-15", "2.00", null, "50"),
    ],
    [
      "no coupon on a note purchase",
      trade("2019-06-04", "X", "2030-01-15", null, "99.00", "50"),
    ],
  ])(
    "guardrail: a row with %s leaves out the weeks from its trade date on",
    (_, bad) => {
      const weeks = weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"), bad],
        "2019-07-03"
      );
      expect(weeks.badFrom).toBe(bad.tradeDate ?? "");
    }
  );

  test("guardrail: a sale needs no price and a bill purchase needs no coupon", () => {
    const weeks = weeksOf(
      [
        trade("2019-10-15", "B", "2020-01-15", null, "99.00", "200", "TBILL"),
        trade(
          "2019-12-15",
          "B",
          "2020-01-15",
          null,
          null,
          "100",
          "TBILL",
          "SELL"
        ),
      ],
      "2020-01-15"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weekOf(weeks, "2019-12-18").face).toBe("100");
  });

  test("guardrail: zero-quantity rows are skipped, whatever they lack", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade(null, null, null, null, null, "0"),
        trade("2019-06-04", null, null, null, null, "0", "TIPS"),
      ],
      "2019-07-03"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weeks.leftOutBadFrom).toBeNull();
    expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-07-03");
  });

  test("TIPS and floating-rate notes are summed as face left out; mortgage bonds and cash are dropped outright", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade("2019-01-02", "T", "2030-01-15", "2.00", "99.00", "5000", "TIPS"),
        trade(
          "2019-01-02",
          "F",
          "2021-06-01",
          null,
          null,
          "700",
          "TREASURY_FRN"
        ),
        trade(
          "2019-01-02",
          "M",
          "2050-01-15",
          "3.00",
          "99.00",
          "10000",
          "MORTGAGE_BACKED"
        ),
        trade("2019-01-02", null, null, null, null, "-10000", "CURRENCY"),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    expect(weeks.leftOutBadFrom).toBeNull();
    const jan = weekOf(weeks, "2019-01-30");
    expect(jan.face).toBe("100");
    expect(jan.leftOut).toEqual({ tips: "5000", frns: "700" });
  });

  test("a TIPS maturing on the week is out there and in before; an FRN maturing the next day is in", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade("2019-01-02", "T", "2019-01-30", "2.00", "99.00", "5000", "TIPS"),
        trade(
          "2019-01-02",
          "F",
          "2019-01-31",
          null,
          null,
          "700",
          "TREASURY_FRN"
        ),
      ],
      "2019-03-06"
    );
    expect(weeks.leftOutBadFrom).toBeNull();
    expect(weekOf(weeks, "2019-01-23").leftOut).toEqual({
      tips: "5000",
      frns: "700",
    });
    expect(weekOf(weeks, "2019-01-30").leftOut).toEqual({
      tips: "0",
      frns: "700",
    });
    expect(weekOf(weeks, "2019-02-06").leftOut).toEqual({
      tips: "0",
      frns: "0",
    });
  });

  test.each([
    [
      "a TIPS with no maturity",
      trade("2019-06-04", "X", null, null, null, "5000", "TIPS"),
    ],
    [
      "an FRN with no CUSIP",
      trade(
        "2019-06-04",
        null,
        "2021-06-01",
        null,
        null,
        "700",
        "TREASURY_FRN"
      ),
    ],
    [
      "a TIPS of an unknown type",
      trade(
        "2019-06-04",
        "X",
        "2030-01-15",
        null,
        null,
        "5000",
        "TIPS",
        "SPLIT"
      ),
    ],
  ])(
    "guardrail: %s blanks only the left-out figure from its trade date on; the SOMA line is unaffected",
    (_, bad) => {
      const weeks = weeksOf(
        [
          trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
          trade(
            "2019-01-02",
            "T",
            "2030-01-15",
            "2.00",
            "99.00",
            "5000",
            "TIPS"
          ),
          bad,
        ],
        "2019-07-03"
      );
      expect(weeks.badFrom).toBeNull();
      expect(weeks.leftOutBadFrom).toBe("2019-06-04");
      expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-07-03");
      const before = somaBookYieldView(weeks, "2019-05-01", [], []);
      expect(before?.fed.length).toBeGreaterThan(0);
      expect(before?.leftOut).toEqual({ tips: "5000", frns: "0" });
      const after = somaBookYieldView(weeks, "2019-06-05", [], []);
      expect(after?.fed.length).toBeGreaterThan(0);
      expect(after?.leftOut).toBeNull();
    }
  );

  test("a sale with nothing held is ignored, never spread over other securities", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade(
          "2019-02-05",
          "Z",
          "2030-01-15",
          "2.00",
          null,
          "50",
          "TREASURY_NOTE",
          "SELL"
        ),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    const feb = weekOf(weeks, "2019-02-27");
    expect(feb.face).toBe("100");
    expect(feb.coveredPct).toBe(100);
  });

  test("null when no week holds priced face", () => {
    expect(
      somaBookYieldWeeks(
        [trade("2019-01-02", "U", "2030-01-15", "2.00", "100", "100")],
        "2019-03-06"
      )
    ).toBeNull();
    expect(somaBookYieldWeeks([], "2019-03-06")).toBeNull();
  });
});

describe("somaBookYieldView", () => {
  test("metric 1: one note's points, low, rises, face, covered share and marketable month", () => {
    const weeks = weeksOf(
      [trade("2019-03-15", "N", "2029-01-15", "2.00", "102.50", "100")],
      "2019-04-03"
    );
    const view = somaBookYieldView(
      weeks,
      "2019-04-03",
      [
        { date: "2019-03-27", pct: 2.5 },
        { date: "2019-04-03", pct: 2.5 },
      ],
      [
        { date: "2019-02-28", pct: 2.4 },
        { date: "2019-03-31", pct: 2.45 },
      ]
    );
    // January and February have no priced face: left out, never carried.
    expect(view?.fed).toEqual([
      { date: "2019-03-27", pct: 1.72, face: "100", coveredPct: 100 },
      { date: "2019-04-03", pct: 1.72, face: "100", coveredPct: 100 },
    ]);
    expect(view?.low).toEqual({ date: "2019-03-27", pct: 1.72 });
    expect(view?.risingMonths).toBe(0);
    expect(view?.faceNow).toBe("100");
    expect(view?.coveredPctNow).toBe(100);
    expect(view?.marketable).toEqual([
      { date: "2019-02-28", pct: 2.4 },
      { date: "2019-03-31", pct: 2.45 },
    ]);
    expect(view?.marketableNow).toEqual({
      date: "2019-03-31",
      pct: 2.45,
    });
    expect(view?.effr).toEqual([
      { date: "2019-03-27", pct: 2.5 },
      { date: "2019-04-03", pct: 2.5 },
    ]);
    expect(view?.missing).toEqual([]);
  });

  test("guardrail: a bad row after the page's week leaves its view intact; on or before it there is no view", () => {
    const weeks = weeksOf(
      [
        trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100"),
        trade("2019-06-04", "X", "2030-01-15", null, "99.00", "50"),
      ],
      "2019-07-03"
    );
    expect(
      somaBookYieldView(weeks, "2019-05-01", [], [])?.fed.map((p) => p.date)
    ).toEqual([
      "2019-01-30",
      "2019-02-27",
      "2019-03-27",
      "2019-04-24",
      "2019-05-01",
    ]);
    expect(somaBookYieldView(weeks, "2019-06-05", [], [])).toBeNull();
  });

  test("a tie for the lowest point goes to the earliest date", () => {
    const weeks: SomaBookYieldWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      latestHoldings: null,
      weeks: [
        {
          week: "2019-01-30",
          avgYieldPct: 2,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgYieldPct: 1.5,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2019-03-27",
          avgYieldPct: 1.5,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
      ],
    };
    expect(somaBookYieldView(weeks, "2019-04-03", [], [])?.low).toEqual({
      date: "2019-02-27",
      pct: 1.5,
    });
  });

  test("metric 1: 1.4300 then 1.4285 marks the second month", () => {
    const weeks: SomaBookYieldWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      latestHoldings: null,
      weeks: [
        {
          week: "2019-01-30",
          avgYieldPct: 1.43,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgYieldPct: 1.4285,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
      ],
    };
    const view = somaBookYieldView(weeks, "2019-02-27", [], []);
    expect(view?.fed).toEqual([
      { date: "2019-01-30", pct: 1.43, face: "100", coveredPct: 100 },
      { date: "2019-02-27", pct: 1.43, face: "100", coveredPct: 100 },
    ]);
    expect(view?.low).toEqual({ date: "2019-02-27", pct: 1.43 });
    expect(view?.risingMonths).toBe(0);
  });

  test("metric 1: 2.7417 then 2.7440 counts as a rise", () => {
    const weeks: SomaBookYieldWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      latestHoldings: null,
      weeks: [
        {
          week: "2019-01-30",
          avgYieldPct: 2.7417,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2019-02-27",
          avgYieldPct: 2.744,
          face: "100",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
      ],
    };
    const view = somaBookYieldView(weeks, "2019-02-27", [], []);
    expect(view?.fed.map((p) => p.pct)).toEqual([2.74, 2.74]);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 2.74 });
    expect(view?.risingMonths).toBe(1);
  });

  test("guardrail: a holiday Wednesday gives no EFFR point, and the lines never bridge a gap", () => {
    const view = somaBookYieldView(
      weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100")],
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
    const spec = somaBookYieldSpec(view);
    for (const trace of spec.data) {
      expect(trace.connectgaps).toBe(false);
    }
    const effr = spec.data.find(
      (t) => t.name === SOMA_BOOK_YIELD_LINE_NAMES.effr
    ) as { x: string[] };
    expect(effr.x).not.toContain("2024-12-25");
  });

  test("guardrail: the marketable line ends at its last record_date, and its end label shows that value and date", () => {
    const view = somaBookYieldView(
      weeksOf(
        [trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100")],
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
    expect(view?.marketable).toEqual([
      { date: "2026-10-31", pct: 3.61 },
      { date: "2026-11-30", pct: 3.63 },
    ]);
    expect(view?.marketableNow).toEqual({
      date: "2026-11-30",
      pct: 3.63,
    });
    if (!view) throw new Error("expected a view");
    const spec = somaBookYieldSpec(view);
    const label = (
      spec.layout.annotations as {
        xref?: string;
        x: number;
        xshift?: number;
        text: string;
      }[]
    ).find((a) => a.text.endsWith(SOMA_BOOK_YIELD_LINE_NAMES.marketable));
    // In the right margin, off the date axis: the axis ends at the last
    // point.
    expect(label?.xref).toBe("paper");
    expect(label?.x).toBe(1);
    expect(label?.xshift).toBe(6);
    expect(label?.text).toContain("3.63%");
  });

  test("a missing series names its source and leaves marketableNow null", () => {
    const weeks = weeksOf(
      [trade("2019-01-02", "A", "2030-01-15", "2.00", "99.00", "100")],
      "2019-04-03"
    );
    const view = somaBookYieldView(weeks, "2019-04-03", null, null);
    expect(view?.effr).toEqual([]);
    expect(view?.marketable).toEqual([]);
    expect(view?.marketableNow).toBeNull();
    expect(view?.missing).toEqual([
      "Fed funds target not shown: the New York Fed's rates API could not be read.",
      "Treasury marketable debt not shown: the Treasury's Fiscal Data series could not be read.",
    ]);
  });
});

describe("latestHoldings", () => {
  const ISSUE = "2016-01-15";

  test("US-509: two lots bought then partly sold give priced face and the face-weighted lot yield", () => {
    const a = trade(
      "2019-01-02",
      "C1",
      "2030-01-15",
      "2.00",
      "99.00",
      "100",
      "TREASURY_NOTE",
      "BUY",
      ISSUE
    );
    const b = trade(
      "2019-02-05",
      "C1",
      "2030-01-15",
      "2.00",
      "101.00",
      "100",
      "TREASURY_NOTE",
      "BUY",
      ISSUE
    );
    const weeks = weeksOf([a, b], "2019-04-03");
    const ya = purchaseYield(a) as number;
    const yb = purchaseYield(b) as number;
    expect(weeks.latestHoldings?.map((h) => h.cusip)).toEqual(["C1"]);
    const [holding] = weeks.latestHoldings ?? [];
    expect(holding.face).toBe(200);
    expect(holding.yieldPct).toBeCloseTo((ya + yb) / 2, 6);
    expect(holding.issueDate).toBe(ISSUE);
    expect(holding.maturityDate).toBe("2030-01-15");

    // A sale shrinks every lot by the same share: half the face, the
    // same average.
    const sold = weeksOf(
      [
        a,
        b,
        trade(
          "2019-03-05",
          "C1",
          "2030-01-15",
          "2.00",
          "100.00",
          "100",
          "TREASURY_NOTE",
          "SELL",
          ISSUE
        ),
      ],
      "2019-04-03"
    );
    expect(sold.latestHoldings?.[0].face).toBe(100);
    expect(sold.latestHoldings?.[0].yieldPct).toBeCloseTo((ya + yb) / 2, 6);
  });

  test("US-509: a purchase at 100, a matured CUSIP and TIPS are left out", () => {
    const weeks = weeksOf(
      [
        trade(
          "2019-01-02",
          "C1",
          "2030-01-15",
          "2.00",
          "99.00",
          "100",
          "TREASURY_NOTE",
          "BUY",
          ISSUE
        ),
        // No known price: in the face held, out of the holdings.
        trade(
          "2019-01-02",
          "C1",
          "2030-01-15",
          "2.00",
          "100",
          "50",
          "TREASURY_NOTE",
          "BUY",
          ISSUE
        ),
        // Matured before the last week.
        trade(
          "2019-01-02",
          "C2",
          "2019-02-15",
          null,
          "99.00",
          "100",
          "TBILL",
          "BUY",
          "2018-11-15"
        ),
        // Left out of the line.
        trade(
          "2019-01-02",
          "C3",
          "2030-01-15",
          null,
          "99.00",
          "100",
          "TIPS",
          "BUY",
          ISSUE
        ),
      ],
      "2019-04-03"
    );
    expect(weeks.latestHoldings?.map((h) => h.cusip)).toEqual(["C1"]);
    expect(weeks.latestHoldings?.[0].face).toBe(100);
  });

  test("US-509: null when a held CUSIP has no issue date or badFrom is set", () => {
    const noIssue = weeksOf(
      [trade("2019-01-02", "C1", "2030-01-15", "2.00", "99.00", "100")],
      "2019-04-03"
    );
    expect(noIssue.weeks.length).toBeGreaterThan(0);
    expect(noIssue.latestHoldings).toBeNull();

    // An unusable row after the last week still sets badFrom: the weeks
    // draw, but the holdings are null.
    const bad = weeksOf(
      [
        trade(
          "2019-01-02",
          "C1",
          "2030-01-15",
          "2.00",
          "99.00",
          "100",
          "TREASURY_NOTE",
          "BUY",
          ISSUE
        ),
        trade(
          "2030-01-15",
          "C9",
          "2035-01-15",
          "2.00",
          "99.00",
          "100",
          "TREASURY_NOTE",
          "SPLIT"
        ),
      ],
      "2019-04-03"
    );
    expect(bad.badFrom).toBe("2030-01-15");
    expect(bad.weeks.length).toBeGreaterThan(0);
    expect(bad.latestHoldings).toBeNull();
  });
});
