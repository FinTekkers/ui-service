/**
 * US-523: the portfolio page's dividends-owed figure ($lib/income owedTotal).
 * Only adds up the page's own owed dividend lines; a missing value nulls
 * the figure (shown "—"), never a partial total.
 */
import { describe, expect, test } from "vitest";
import {
  owedTotal,
  type OwedPayment,
  type PortfolioIncomeSummary,
} from "$lib/income";

const P = "52300000-0000-4000-8000-000000000001";
const OTHER = "52300000-0000-4000-8000-000000000002";

function payment(over: Partial<OwedPayment>): OwedPayment {
  return {
    portfolioId: P,
    securityId: null,
    dividendId: null,
    security: "AAA",
    amount: "100",
    payDate: null,
    ...over,
  };
}

function summary(
  payments: OwedPayment[],
  owedPayments: PortfolioIncomeSummary["owedPayments"] | null = null
): PortfolioIncomeSummary {
  return {
    rows: [],
    owedUnavailable: false,
    settledUnavailable: false,
    owedPayments: owedPayments ?? {
      status: "ok",
      data: { payments, truncated: false },
    },
  };
}

describe("owedTotal", () => {
  test("sums the owed lines and notes the earliest pay date", () => {
    const total = owedTotal(
      summary([
        payment({ security: "AAA", amount: "409.06", payDate: "2027-03-01" }),
        payment({ security: "CCC", amount: "10", payDate: null }),
        payment({ security: "BBB", amount: "90.94", payDate: "2027-01-29" }),
      ]),
      P
    );
    expect(Number(total.amount)).toBeCloseTo(510, 6);
    expect(total.next).toEqual({ security: "BBB", date: "2027-01-29" });
  });

  test("no dated owed line: a total with no date", () => {
    const total = owedTotal(
      summary([payment({ amount: "409.06", payDate: null })]),
      P
    );
    expect(total.amount).toBe("409.06");
    expect(total.next).toBeNull();
  });

  test("no owed lines: 0, a real value, not a missing one", () => {
    expect(owedTotal(summary([]), P)).toEqual({
      amount: "0",
      next: null,
    });
  });

  test("owed payments failed to load: no figure", () => {
    expect(owedTotal(summary([], { status: "unavailable" }), P)).toEqual({
      amount: null,
      next: null,
    });
  });

  test("any owed amount unknown: no figure, never a partial total", () => {
    const total = owedTotal(
      summary([
        payment({ security: "AAA", amount: "409.06", payDate: "2027-03-01" }),
        payment({ security: "BBB", amount: null, payDate: "2027-01-29" }),
      ]),
      P
    );
    expect(total.amount).toBeNull();
    expect(total.next).toEqual({ security: "BBB", date: "2027-01-29" });
  });

  test("ignores another portfolio's payments and settled holdings", () => {
    const total = owedTotal(
      summary([
        payment({ security: "AAA", amount: "100", payDate: null }),
        payment({
          portfolioId: OTHER,
          security: "ZZZ",
          amount: "9999",
          payDate: "2027-01-01",
        }),
      ]),
      P
    );
    expect(total.amount).toBe("100");
    expect(total.next).toBeNull();
  });
});
