/**
 * US-521 (R8): the row "Delete" buttons became quiet text buttons, but the
 * action and confirmation are unchanged. Render-only: nothing here submits
 * a form or calls a service, so no live ledger write is possible.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import DeleteConfirmModal from "../components/widgets/DeleteConfirmModal.svelte";
import PortfolioGrid from "../components/widgets/PortfolioGrid.svelte";
import SecurityDetail from "../components/widgets/SecurityDetail.svelte";
import SecurityGrid from "../components/widgets/SecurityGrid.svelte";
import TransactionGrid from "../components/widgets/TransactionGrid.svelte";

function securityRow(overrides = {}) {
  return {
    identifier: "91282CMM0",
    identifierType: "CUSIP",
    settlementCurrency: "USD",
    cusip: "91282CMM0",
    uuidHex: "aa01",
    issueDate: "2024-01-01",
    maturityDate: "2034-01-01",
    issuerName: "US Treasury",
    assetClass: "RATES",
    productType: "TREASURY_NOTE",
    productClass: "Bond",
    asOf: "2026-06-15",
    ...overrides,
  };
}

function transactionRow(overrides = {}) {
  return {
    transactionId: "TXN-1",
    uuidHex: "bb02",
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

describe("Pro quiet Delete – grids still request the row's delete", () => {
  test("SecurityGrid Delete fires requestDelete for that row", async () => {
    const rows = [
      securityRow(),
      securityRow({ identifier: "91282CNB2", cusip: "91282CNB2" }),
    ];
    const { component } = render(SecurityGrid, { props: { rows } });
    let detail: unknown;
    component.$on("requestDelete", (e: CustomEvent) => (detail = e.detail));
    const buttons = screen.getAllByRole("button", { name: "Delete" });
    expect(buttons).toHaveLength(2);
    await fireEvent.click(buttons[1]);
    expect(detail).toEqual({
      identifier: "91282CNB2",
      cusip: "91282CNB2",
      uuidHex: "aa01",
      issuerName: "US Treasury",
    });
  });

  test("TransactionGrid Delete fires requestDelete for that row", async () => {
    const rows = [
      transactionRow(),
      transactionRow({ transactionId: "TXN-2", uuidHex: "cc03" }),
    ];
    const { component } = render(TransactionGrid, { props: { rows } });
    let detail: unknown;
    component.$on("requestDelete", (e: CustomEvent) => (detail = e.detail));
    const buttons = screen.getAllByRole("button", { name: "Delete" });
    expect(buttons).toHaveLength(2);
    await fireEvent.click(buttons[1]);
    expect(detail).toEqual({ id: "TXN-2", uuidHex: "cc03" });
  });

  test("PortfolioGrid Delete fires requestDelete for that row", async () => {
    const rows = [
      { portfolioName: "Growth Fund", portfolioId: "p-1" },
      { portfolioName: "Income Fund", portfolioId: "p-2", uuidHex: "dd04" },
    ];
    const { component } = render(PortfolioGrid, { props: { rows } });
    let detail: unknown;
    component.$on("requestDelete", (e: CustomEvent) => (detail = e.detail));
    const buttons = screen.getAllByRole("button", { name: "Delete" });
    expect(buttons).toHaveLength(2);
    await fireEvent.click(buttons[1]);
    expect(detail).toEqual({ name: "Income Fund", uuidHex: "dd04" });
  });
});

describe("Pro quiet Delete – detail and confirmation", () => {
  test("SecurityDetail Delete fires requestDelete for that security", async () => {
    const security = {
      ...securityRow(),
      cards: { fixedIncome: true, equity: false, cash: false },
    };
    const { component } = render(SecurityDetail, { props: { security } });
    let detail: unknown;
    component.$on("requestDelete", (e: CustomEvent) => (detail = e.detail));
    await fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(detail).toEqual({
      cusip: "91282CMM0",
      uuidHex: "aa01",
      issuerName: "US Treasury",
    });
  });

  test("DeleteConfirmModal keeps its text and type-DELETE confirmation", () => {
    render(DeleteConfirmModal, {
      props: {
        show: true,
        entityName: "91282CMM0",
        uuidHex: "aa01",
        dryRunResult: {
          success: true,
          totalCount: 1,
          affectedEntities: [],
          warnings: ["Security is referenced by portfolio Growth Fund"],
        },
      },
    });
    expect(screen.getByText("Confirm Delete")).toBeInTheDocument();
    expect(screen.getByText("91282CMM0")).toBeInTheDocument();
    // The label's "DELETE" sits in a <strong>, so match the labelled input.
    const confirmInput = screen.getByLabelText(/to confirm:/);
    expect(confirmInput).toBeInTheDocument();
    expect(confirmInput).toHaveAttribute("placeholder", "DELETE");
    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    const form = screen.getByRole("button", { name: "Delete" }).closest("form");
    expect(form?.getAttribute("action")).toBe("?/confirmDelete");
  });
});
