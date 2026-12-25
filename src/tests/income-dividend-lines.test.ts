/**
 * US-475: the portfolio page's dividend sentences ($lib/income).
 */
import { describe, expect, test } from "vitest";
import {
  dividendLines,
  dividendSentence,
  hasDividends,
  type IncomeRow,
  type PortfolioIncomeSummary,
} from "$lib/income";

const P = "47500000-0000-4000-8000-000000000001";

function row(over: Partial<IncomeRow>): IncomeRow {
  return {
    portfolioId: P,
    portfolioName: "Sample income",
    security: "SPY",
    securityId: "sec-spy",
    income: "0",
    owed: "0",
    settled: "0",
    ...over,
  };
}

function summary(
  rows: IncomeRow[],
  payments: PortfolioIncomeSummary["owedPayments"] = {
    status: "ok",
    data: { payments: [], truncated: false },
  }
): PortfolioIncomeSummary {
  return {
    rows,
    owedUnavailable: false,
    settledUnavailable: false,
    owedPayments: payments,
  };
}

describe("dividendSentence", () => {
  test.each([
    [
      {
        security: "SPY",
        amount: "1628.89",
        status: "owed",
        date: "2027-01-29",
      },
      "SPY: $1,628.89 owed, due 29 Jan 2027",
    ],
    [
      { security: "JEPI", amount: "409.06", status: "owed", date: null },
      "JEPI: $409.06 owed, pay date not known yet",
    ],
    [
      {
        security: "JEPI",
        amount: "398.12",
        status: "paid",
        date: "2026-12-03",
      },
      "JEPI: $398.12 paid 3 Dec 2026",
    ],
    [
      { security: "JEPI", amount: "409.06", status: "paid", date: null },
      "JEPI: $409.06 paid",
    ],
    [
      { security: "JEPI", amount: null, status: "owed", date: null },
      "JEPI: — owed, pay date not known yet",
    ],
  ] as const)("%o", (line, sentence) => {
    expect(dividendSentence(line)).toBe(sentence);
  });
});

describe("dividendLines", () => {
  test("owed payments then settled figures; a holding's owed figure makes no line", () => {
    const lines = dividendLines(
      summary(
        [
          row({ security: "SPY", securityId: "sec-spy", owed: "1628.89" }),
          row({
            security: "JEPI",
            securityId: "sec-jepi",
            settled: "398.12",
          }),
        ],
        {
          status: "ok",
          data: {
            payments: [
              {
                portfolioId: P,
                securityId: "sec-spy",
                amount: "1628.89",
                payDate: "2027-01-29",
              },
              {
                portfolioId: "another",
                securityId: "sec-spy",
                amount: "1.00",
                payDate: null,
              },
            ],
            truncated: false,
          },
        }
      ),
      P
    );
    expect(lines.map(dividendSentence)).toEqual([
      "SPY: $1,628.89 owed, due 29 Jan 2027",
      "JEPI: $398.12 paid",
    ]);
  });

  test("a payment on the cash security takes the only holding with owed dividends", () => {
    const payments: PortfolioIncomeSummary["owedPayments"] = {
      status: "ok",
      data: {
        payments: [
          { portfolioId: P, securityId: "sec-usd", amount: "5", payDate: null },
        ],
        truncated: false,
      },
    };
    const one = dividendLines(
      summary(
        [row({ security: "JEPI", owed: "5" }), row({ owed: "0" })],
        payments
      ),
      P
    );
    expect(one.map((l) => l.security)).toEqual(["JEPI"]);
    const two = dividendLines(
      summary(
        [row({ security: "JEPI", owed: "5" }), row({ owed: "3" })],
        payments
      ),
      P
    );
    expect(two.map((l) => l.security)).toEqual(["—"]);
  });
});

describe("hasDividends", () => {
  test("no lines and no income: no section", () => {
    expect(hasDividends(summary([]), P)).toBe(false);
    expect(hasDividends(summary([row({ income: "0" })]), P)).toBe(false);
  });

  test("income to date, or a part that failed, shows the section", () => {
    expect(hasDividends(summary([row({ income: "12.5" })]), P)).toBe(true);
    expect(hasDividends(summary([], { status: "unavailable" }), P)).toBe(true);
  });
});
