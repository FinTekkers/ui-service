/**
 * US-523: one card, one row per portfolio. The ID and As Of columns are
 * gone; each row has the name (which opens the portfolio), Positions,
 * Transactions, Elections and a quiet Delete. The name sort and the
 * requestDelete event stay as they were.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test, vi } from "vitest";
import PortfolioGrid from "../components/widgets/PortfolioGrid.svelte";

const mockRows = [
  {
    portfolioName: "Growth Fund",
    portfolioId: "portfolio-001",
    portfolioAsOf: "2025-06-15",
    uuidHex: "001",
  },
  {
    portfolioName: "Income Fund",
    portfolioId: "portfolio-002",
    portfolioAsOf: "2025-07-01",
    uuidHex: "002",
  },
  {
    portfolioName: "Balanced Fund",
    portfolioId: "portfolio-003",
    portfolioAsOf: "2025-05-20",
    uuidHex: "003",
  },
];

afterEach(() => cleanup());

describe("PortfolioGrid", () => {
  test("renders the Portfolios heading with the count", () => {
    render(PortfolioGrid, { props: { rows: mockRows } });
    expect(
      screen.getByRole("heading", { name: "Portfolios" })
    ).toBeInTheDocument();
    expect(screen.getByText("3 portfolios")).toBeInTheDocument();
  });

  test("one portfolio reads '1 portfolio'", () => {
    render(PortfolioGrid, { props: { rows: mockRows.slice(0, 1) } });
    expect(screen.getByText("1 portfolio")).toBeInTheDocument();
  });

  test("a large book groups the count with commas", () => {
    const rows = Array.from({ length: 1234 }, (_, i) => ({
      portfolioName: `Fund ${i}`,
      portfolioId: `portfolio-${i}`,
      portfolioAsOf: "2025-06-15",
      uuidHex: `${i}`,
    }));
    render(PortfolioGrid, { props: { rows } });
    expect(screen.getByText("1,234 portfolios")).toBeInTheDocument();
  });

  test("no ID or As Of column, and no id or date text in the rows", () => {
    render(PortfolioGrid, { props: { rows: mockRows } });
    // The Portfolio head carries role=button for sorting, so the heads
    // are read from the markup, not by columnheader role.
    const headers = Array.from(
      screen.getByRole("table").querySelectorAll("thead th")
    ).map((h) => h.textContent?.trim());
    expect(headers).toHaveLength(5);
    expect(headers[0]).toMatch(/^Portfolio/);
    expect(headers.slice(1, 4)).toEqual([
      "Positions",
      "Transactions",
      "Elections",
    ]);
    expect(headers[4]).toBe("Delete");
    for (const row of mockRows) {
      expect(screen.queryByText(row.portfolioId)).toBeNull();
      expect(screen.queryByText(row.portfolioAsOf)).toBeNull();
    }
    expect(screen.queryByText("ID")).toBeNull();
    expect(screen.queryByText("As Of")).toBeNull();
  });

  test("each row's links point at that row's portfolio", () => {
    render(PortfolioGrid, { props: { rows: mockRows } });
    for (const row of mockRows) {
      const name = screen.getByRole("link", { name: row.portfolioName });
      expect(name.getAttribute("href")).toBe(
        `/data/portfolios/${row.portfolioId}`
      );
      const positions = screen
        .getAllByRole("link", { name: "Positions" })
        .find((l) => l.getAttribute("title")?.endsWith(row.portfolioName));
      const positionsUrl = new URL(
        positions!.getAttribute("href")!,
        "http://localhost"
      );
      expect(positionsUrl.pathname).toBe("/data/positions");
      expect(positionsUrl.searchParams.get("portfolioId")).toBe(
        row.portfolioId
      );
      expect(positionsUrl.searchParams.get("fields")).toBe(
        "SECURITY_DESCRIPTION,PORTFOLIO_NAME"
      );
      expect(positionsUrl.searchParams.get("positionView")).toBe(
        "DEFAULT_VIEW"
      );
      expect(positionsUrl.searchParams.get("positionType")).toBe("TRANSACTION");
      expect(positionsUrl.searchParams.get("businessDate")).toMatch(
        /^\d{4}-\d{2}-\d{2}$/
      );
      const transactions = screen
        .getAllByRole("link", { name: "Transactions" })
        .find((l) => l.getAttribute("title")?.endsWith(row.portfolioName));
      expect(transactions!.getAttribute("href")).toBe(
        `/data/transactions?portfolioId=${row.portfolioId}`
      );
      const elections = screen
        .getAllByRole("link", { name: "Elections" })
        .find((l) => l.getAttribute("title")?.endsWith(row.portfolioName));
      expect(elections!.getAttribute("href")).toBe(
        `/data/portfolios/${row.portfolioId}#elections`
      );
    }
  });

  test("Delete is still there and sends requestDelete with the row's id", async () => {
    const onDelete = vi.fn();
    const { component } = render(PortfolioGrid, { props: { rows: mockRows } });
    component.$on("requestDelete", onDelete);
    const deletes = screen.getAllByRole("button", { name: "Delete" });
    expect(deletes).toHaveLength(3);
    const income = deletes.find(
      (b) => b.getAttribute("title") === "Delete Income Fund"
    );
    expect(income).toBeTruthy();
    await fireEvent.click(income!);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete.mock.calls[0][0].detail).toEqual({
      name: "Income Fund",
      uuidHex: "002",
    });
  });

  test("clicking the Portfolio header sorts by name, again to reverse", async () => {
    render(PortfolioGrid, { props: { rows: mockRows } });
    const names = () =>
      screen
        .getAllByRole("row")
        .slice(1)
        .map((r) => r.querySelector("td a")?.textContent?.trim());
    const header = screen.getByRole("button", { name: /^Portfolio/ });
    await fireEvent.click(header);
    expect(names()).toEqual(["Balanced Fund", "Growth Fund", "Income Fund"]);
    await fireEvent.click(header);
    expect(names()).toEqual(["Income Fund", "Growth Fund", "Balanced Fund"]);
  });

  test("renders one row per portfolio plus the header", () => {
    render(PortfolioGrid, { props: { rows: mockRows } });
    expect(screen.getAllByRole("row")).toHaveLength(4);
  });
});

describe("PortfolioGrid with empty rows", () => {
  test("shows an empty state, not a table with only headings", () => {
    render(PortfolioGrid, { props: { rows: [] } });
    expect(screen.getByText("No portfolios yet.")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText("0 portfolios")).toBeInTheDocument();
  });
});
