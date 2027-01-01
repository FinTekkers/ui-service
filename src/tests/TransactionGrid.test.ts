/**
 * US-524: the rebuilt transactions grid renders Trade date, Settles,
 * Security, Issuer, Side, Quantity and a quiet Delete; the Portfolio
 * column only with 2+ portfolios; and the seven bond columns behind the
 * "Show bond details" tick box. The Portfolio ID column and the Total
 * row are gone.
 */
import { render, screen, fireEvent } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import TransactionGrid from "../components/widgets/TransactionGrid.svelte";
import type { TransactionData } from "../lib/transactions";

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

function headers(): string[] {
  return Array.from(document.querySelectorAll("thead th")).map((th) =>
    (th.textContent ?? "").replace(/[▲▼↕↑↓]/g, "").trim()
  );
}

describe("US-524: TransactionGrid columns", () => {
  test("one portfolio: Trade date, Settles, Security, Issuer, Side, Quantity, Delete", () => {
    render(TransactionGrid, { props: { rows: [row()] } });
    expect(headers()).toEqual([
      "Trade date",
      "Settles",
      "Security",
      "Issuer",
      "Side",
      "Quantity",
      "Delete",
    ]);
  });

  test("two portfolios: the Portfolio column sits after Settles", () => {
    render(TransactionGrid, {
      props: {
        rows: [
          row({ transactionPortfolioName: "Growth Fund" }),
          row({
            transactionId: "TXN-2",
            transactionPortfolioName: "Income Fund",
          }),
        ],
      },
    });
    expect(headers()).toContain("Portfolio");
    expect(headers().indexOf("Portfolio")).toBe(2);
    expect(screen.getByText("Growth Fund")).toBeInTheDocument();
    expect(screen.getByText("Income Fund")).toBeInTheDocument();
  });

  test("no Portfolio ID column, toggle or Total row", () => {
    const { container } = render(TransactionGrid, {
      props: { rows: [row(), row({ transactionId: "TXN-2" })] },
    });
    expect(headers().join(" ")).not.toMatch(/portfolio id/i);
    expect(container.querySelector("tfoot")).toBeNull();
    expect(container.textContent).not.toMatch(/Total/);
  });

  test("dates read 10 May 2026, Side reads Buy, quantity keeps separators", () => {
    render(TransactionGrid, {
      props: { rows: [row({ transactionQuantity: "1000000" })] },
    });
    const cells = Array.from(document.querySelectorAll("tbody td")).map((td) =>
      (td.textContent ?? "").trim()
    );
    expect(cells).toContain("10 May 2026");
    expect(cells).toContain("12 May 2026");
    expect(cells).toContain("Buy");
    expect(cells).toContain("1,000,000");
  });

  test("an empty date reads –", () => {
    render(TransactionGrid, {
      props: {
        rows: [row({ transactionSettlementDate: "", transactionSide: "" })],
      },
    });
    const cells = Array.from(document.querySelectorAll("tbody td")).map((td) =>
      (td.textContent ?? "").trim()
    );
    expect(cells).toContain("–");
  });

  test("the tick box adds the seven bond columns and takes them away", async () => {
    render(TransactionGrid, { props: { rows: [row()] } });
    const box = screen.getByRole("checkbox", { name: "Show bond details" });
    const bond = [
      "Issue date",
      "Maturity",
      "Term",
      "Coupon frequency",
      "Coupon type",
      "Coupon rate",
      "Product type",
    ];
    for (const name of bond) {
      expect(
        screen.queryByRole("columnheader", { name })
      ).toBeNull();
    }
    await fireEvent.click(box);
    for (const name of bond) {
      expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    await fireEvent.click(box);
    for (const name of bond) {
      expect(
        screen.queryByRole("columnheader", { name })
      ).toBeNull();
    }
  });
});
