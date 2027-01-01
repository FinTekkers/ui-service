/**
 * US-487 metrics 1-3: quantities show as plain numbers with separators and
 * no $, in the trade grid, the trade history and the positions view, totals
 * included, while prices and market values keep their $; a never-saved
 * elections panel says so instead of "Last saved 1970-01-01"; implied
 * volatility shows as a percent and greeks with at most 4 decimals.
 */
import { render, screen } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import TransactionGrid from "../components/widgets/TransactionGrid.svelte";
import TransactionHistoryGrid from "../components/widgets/TransactionHistoryGrid.svelte";
import PositionGrid from "../components/widgets/PositionGrid.svelte";
import ElectionsPanel from "../components/widgets/ElectionsPanel.svelte";
import type { TransactionData } from "../lib/transactions";
import {
  formatAmount,
  formatGreek,
  formatOptionMeasure,
  formatQuantity,
  formatVolatility,
} from "$lib/formatUtils";
import { bodyRows, positionRows, totalRow } from "./helpers/previewPnlGrid";

function txn(id: string, quantity: string): TransactionData {
  return {
    transactionId: id,
    uuidHex: id,
    transactionPortfolioId: "11111111-2222-3333-4444-555555555555",
    transactionPortfolioName: "Growth Fund",
    transactionSettlementDate: "2026-05-12",
    transactionIssuerName: "Treasury",
    transactionIssueDate: "2026-01-01",
    transactionQuantity: quantity,
    transactionProductType: "TREASURY_NOTE",
    transactionTenor: "10Y",
    transactionCouponFrequency: "SEMI_ANNUAL",
    transactionCouponRate: "0.045",
    transactionCouponType: "FIXED",
    transactionMaturityDate: "2036-01-01",
    transactionTradeDate: "2026-05-10",
    transactionSide: "BUY",
    transactionPrice: "100",
  };
}

function cellsOf(row: HTMLTableRowElement): string[] {
  return [...row.querySelectorAll("td")].map(
    (td) => td.textContent?.replace(/\s+/g, " ").trim() ?? ""
  );
}

describe("the shared formatters", () => {
  test("a quantity has separators and no $", () => {
    expect(formatQuantity(885)).toBe("885");
    expect(formatQuantity("1000000")).toBe("1,000,000");
    expect(formatQuantity("-1234.5")).toBe("-1,234.5");
    expect(formatQuantity("n/a")).toBe("n/a");
    expect(formatQuantity(undefined)).toBe("");
    // formatAmount still adds its $.
    expect(formatAmount("1000000")).toBe("$1,000,000.00");
  });

  test("a 28-digit volatility shows as 29.67%", () => {
    expect(formatVolatility("0.2967123456789012345678901234")).toBe("29.67%");
    expect(formatOptionMeasure("IMPLIED_VOLATILITY", "0.386")).toBe("38.60%");
  });

  test("a greek has at most 4 decimals; a tiny one keeps 4 significant digits", () => {
    expect(formatGreek("0.123456789012")).toBe("0.1235");
    expect(formatGreek("-0.086")).toBe("-0.086");
    expect(formatGreek("0.00012345678")).toBe("0.0001235");
    expect(formatGreek("-0.0000098765")).toBe("-0.000009877");
    expect(formatGreek("0")).toBe("0");
    for (const v of ["0.5432198", "12.3456789", "-0.0123456"]) {
      expect(formatGreek(v).split(".")[1]?.length ?? 0).toBeLessThanOrEqual(4);
    }
    expect(formatGreek("")).toBe("");
  });

  test("DELTA_SHARES is a share count, formatted as a quantity", () => {
    expect(formatOptionMeasure("DELTA_SHARES", "-1234")).toBe("-1,234");
    expect(formatOptionMeasure("DELTA", "0.123456789")).toBe("0.1235");
  });
});

describe("the trade grid", () => {
  test("quantities have separators and no $; no Total row (US-524)", () => {
    const { container } = render(TransactionGrid, {
      props: { rows: [txn("TXN-A", "885"), txn("TXN-B", "1000000")] },
    });
    const text = container.querySelector("tbody")!.textContent!;
    expect(text).toContain("885");
    expect(text).toContain("1,000,000");
    expect(text).not.toContain("$");
    // US-524: the Total added buys, sales and cash together, so it is gone.
    expect(container.querySelector("tfoot")).toBeNull();
    expect(container.textContent).not.toMatch(/Total/);
  });
});

describe("the trade history", () => {
  test("quantities have separators and no $", () => {
    const { container } = render(TransactionHistoryGrid, {
      props: {
        portfolioId: "p",
        transactions: [txn("TXN-A", "885"), txn("TXN-B", "1000000")],
      },
    });
    // US-523: the card table's Quantity column (Date, Security, Type,
    // Quantity, Price).
    const quantities = [...container.querySelectorAll("tbody tr")].map((tr) =>
      tr.querySelectorAll("td")[3].textContent?.trim()
    );
    expect(quantities).toEqual(["885", "1,000,000"]);
  });
});

describe("the positions view", () => {
  test("quantity has no $; market value and price keep theirs", () => {
    render(PositionGrid, {
      props: {
        positions: [
          { desc: "SPY", qty: "885", mv: "600000" },
          { desc: "UST", qty: "1000000", mv: "1012500" },
        ],
        requestData: { fields: ["desc"], measures: ["qty", "mv"] },
        metadata: {
          fields: ["SECURITY_DESCRIPTION"],
          measures: ["DIRECTED_QUANTITY", "MARKET_VALUE"],
        },
      },
    });
    const rows = positionRows();
    const byDesc = (d: string) =>
      rows.find((r) => r["Security Description"] === d)!;
    expect(byDesc("SPY")["Directed Quantity"]).toBe("885");
    expect(byDesc("UST")["Directed Quantity"]).toBe("1,000,000");
    expect(byDesc("SPY")["Market Value"]).toBe("$600,000.00");
    const total = totalRow();
    expect(total["Directed Quantity"]).not.toContain("$");
    expect(total["Market Value"]).toBe("$1,612,500.00");
    expect(bodyRows()).toHaveLength(3);
  });
});

describe("Amortization elections save date", () => {
  const values = {
    bondPremium: 0,
    marketDiscountInclusion: 0,
    marketDiscountAccrual: 0,
  };
  function panel(asOf: string) {
    return render(ElectionsPanel, {
      props: { portfolioId: "p", elections: { asOf, elections: values } },
    });
  }

  test.each(["", "1970-01-01T00:00:00.000Z"])(
    "never saved (%j) shows no save text at all (US-523: no Not saved yet)",
    (asOf) => {
      const { container } = panel(asOf);
      expect(container.textContent).not.toContain("Last saved");
      expect(container.textContent).not.toContain("Not saved yet");
      expect(container.textContent).not.toContain("1970");
    }
  );

  test("a saved portfolio shows its date", () => {
    const { container } = panel("2026-10-23T10:00:00.000Z");
    expect(container.querySelector(".saved")!.textContent).toContain(
      "Last saved 2026-10-23 10:00 UTC."
    );
    expect(screen.queryByText(/Not saved yet/)).toBeNull();
  });
});

describe("the positions view's option cells", () => {
  test("a missing greek still shows its reason, never 0", () => {
    const { container } = render(PositionGrid, {
      props: {
        positions: [{ desc: "AMZN call", qty: "2", d: "", rowId: "r1" }],
        requestData: { fields: ["desc"], measures: ["qty", "d"] },
        metadata: {
          fields: ["SECURITY_DESCRIPTION"],
          measures: ["DIRECTED_QUANTITY", "DELTA"],
        },
      },
    });
    const row = container.querySelector("tbody tr") as HTMLTableRowElement;
    const delta = cellsOf(row)[2];
    expect(delta).not.toBe("0");
    expect(delta).toBe("No reason returned");
  });
});
