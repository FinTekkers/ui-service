/**
 * US-524: the transactions grid's columns, through its pure builder. No
 * Portfolio ID column and no Total row (the outcome removes both); the
 * "Show bond details" tick box adds exactly the seven bond columns; the
 * Portfolio column shows only with 2+ portfolios listed; and Trade date
 * sorts on the raw ISO value, never on the "21 Dec 2026" display text
 * (which would order 18 Dec before 21 Dec before 25 Nov).
 */
import { describe, expect, test } from "vitest";
import {
  sentenceCase,
  transactionColumns,
} from "../components/widgets/TransactionGrid.svelte";
import type { TransactionData } from "../lib/transactions";
import { compareValues } from "$lib/sortUtils";

function row(overrides: Partial<TransactionData> = {}): TransactionData {
  return {
    transactionId: "TXN-1",
    uuidHex: "deadbeef",
    transactionPortfolioId: "11111111-2222-3333-4444-555555555555",
    transactionPortfolioName: "Growth Fund",
    transactionSettlementDate: "2026-05-12",
    transactionIssuerName: "Treasury",
    transactionIssueDate: "2026-01-01",
    transactionQuantity: "1000",
    transactionProductType: "TREASURY_NOTE",
    transactionTenor: "10Y",
    transactionCouponFrequency: "SEMI_ANNUAL",
    transactionCouponRate: "0.045",
    transactionCouponType: "FIXED",
    transactionMaturityDate: "2036-01-01",
    transactionTradeDate: "2026-05-10",
    transactionSide: "BUY",
    transactionPrice: "100",
    ...overrides,
  };
}

const labels = (rows: TransactionData[], bondDetails: boolean) =>
  transactionColumns(rows, bondDetails).map((c) => c.label);

describe("US-524: transactionColumns", () => {
  test("defaults are Trade date, Settles, Security, Issuer, Side, Quantity", () => {
    expect(labels([row()], false)).toEqual([
      "Trade date",
      "Settles",
      "Security",
      "Issuer",
      "Side",
      "Quantity",
    ]);
  });

  test("no Portfolio ID column and no Total anywhere", () => {
    for (const bondDetails of [false, true]) {
      const names = labels([row()], bondDetails);
      expect(names).not.toContain("Portfolio ID");
      expect(names).not.toContain("Total");
      expect(names.join(" ")).not.toMatch(/portfolio id|total/i);
    }
  });

  test("the tick box adds the seven bond columns after Quantity", () => {
    expect(labels([row()], true)).toEqual([
      "Trade date",
      "Settles",
      "Security",
      "Issuer",
      "Side",
      "Quantity",
      "Issue date",
      "Maturity",
      "Term",
      "Coupon frequency",
      "Coupon type",
      "Coupon rate",
      "Product type",
    ]);
  });

  test("the Portfolio column shows only with 2+ portfolios listed", () => {
    expect(labels([row(), row({ transactionId: "TXN-2" })], false)).not.toContain(
      "Portfolio"
    );
    const two = labels(
      [
        row({ transactionPortfolioName: "Growth Fund" }),
        row({
          transactionId: "TXN-2",
          transactionPortfolioName: "Income Fund",
        }),
      ],
      false
    );
    expect(two).toContain("Portfolio");
    expect(two.indexOf("Portfolio")).toBe(2);
  });

  test("Side reads in sentence case", () => {
    expect(sentenceCase("DEPOSIT")).toBe("Deposit");
    expect(sentenceCase("BUY")).toBe("Buy");
    expect(sentenceCase("OPTION_ASSIGNMENT")).toBe("Option assignment");
  });

  test("Trade date sorts on raw ISO values, not display text", () => {
    const rows = [
      row({ transactionId: "dec21", transactionTradeDate: "2026-12-21" }),
      row({ transactionId: "nov25", transactionTradeDate: "2026-11-25" }),
      row({ transactionId: "dec18", transactionTradeDate: "2026-12-18" }),
    ];
    const column = transactionColumns(rows, false).find(
      (c) => c.key === "transactionTradeDate"
    )!;
    // Display text would order them 18 Dec, 21 Dec, 25 Nov.
    expect(rows.map((r) => column.text(r))).toEqual([
      "21 Dec 2026",
      "25 Nov 2026",
      "18 Dec 2026",
    ]);
    const sorted = [...rows].sort((a, b) =>
      compareValues(column.sortValue!(a), column.sortValue!(b), "asc")
    );
    expect(sorted.map((r) => r.transactionTradeDate)).toEqual([
      "2026-11-25",
      "2026-12-18",
      "2026-12-21",
    ]);
  });
});
