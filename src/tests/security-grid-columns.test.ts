/**
 * US-524: the rebuilt grid's 5 columns — Identifier, Name, Asset class,
 * Product type (the friendly label, never the code) and Issue date — plus
 * a quiet Delete. No Product Class column (no EquitySecurity) and no As
 * Of column. A missing value renders "–". Clicking a row opens
 * /data/securities/<uuid>; Delete does not.
 */
import { render, screen, fireEvent, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ goto: vi.fn() }));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import SecurityGrid from "../components/widgets/SecurityGrid.svelte";
import { US417_SECURITIES } from "./fixtures/securities-us417";
import { us417Row, type Us417Key } from "./helpers/us417Securities";

const COLUMNS = [
  "Identifier",
  "Name",
  "Asset class",
  "Product type",
  "Issue date",
];

function headers(): string[] {
  return Array.from(document.querySelectorAll("thead th")).map((th) =>
    (th.textContent ?? "").replace(/[▲▼↕↑↓]/g, "").trim()
  );
}

function cellsOf(identifier: string): Record<string, string> {
  const link = screen.getByRole("link", { name: identifier });
  const row = link.closest("tr")!;
  const cells = Array.from(row.querySelectorAll("td")).map((td) =>
    (td.textContent ?? "").trim()
  );
  const names = [...headers()].filter((h) => h !== "Delete");
  return Object.fromEntries(names.map((h, i) => [h, cells[i]]));
}

describe("US-524: SecurityGrid columns", () => {
  beforeEach(() => {
    mocks.goto.mockReset();
    render(SecurityGrid, {
      props: {
        rows: (
          ["bond", "tips", "equity", "equityNoDate", "cash"] as Us417Key[]
        ).map(us417Row),
      },
    });
  });

  test("shows the 5 headers in order, then Delete", () => {
    expect(headers()).toEqual([...COLUMNS, "Delete"]);
  });

  test("no Product Class or As Of column", () => {
    expect(headers().join(" ")).not.toMatch(/product class|as of/i);
    expect(document.body.textContent).not.toMatch(/\b\w+Security\b/);
  });

  test.each([
    ["equity", "AAPL"],
    ["cash", "USD"],
  ])("every column of the %s row is filled", (_key, identifier) => {
    const cells = cellsOf(identifier);
    for (const column of COLUMNS) {
      expect(cells[column], `${identifier} ${column}`).toBeTruthy();
      expect(cells[column], `${identifier} ${column}`).not.toBe("–");
    }
  });

  test("COMMON_STOCK reads Common Stock and Name is the issuer", () => {
    expect(cellsOf("AAPL")["Product type"]).toBe("Common Stock");
    expect(cellsOf("AAPL")["Name"]).toBe("Apple Inc");
    expect(cellsOf("USD")["Product type"]).toBe("Currency");
  });

  test("an equity's issue date is its first_trade_date; with none it shows missing", () => {
    expect(cellsOf("AAPL")["Issue date"]).toBe("1980/12/12");
    expect(cellsOf("MSFT")["Issue date"]).toBe("–");
  });

  test("the Identifier cell links to the security's page", () => {
    expect(screen.getByRole("link", { name: "AAPL" })).toHaveAttribute(
      "href",
      `/data/securities/${US417_SECURITIES.equity.uuid}`
    );
  });

  test("clicking a row's cell opens its page", async () => {
    const row = screen.getByRole("link", { name: "USD" }).closest("tr")!;
    await fireEvent.click(within(row).getByText("US Government"));
    expect(mocks.goto).toHaveBeenCalledWith(
      `/data/securities/${US417_SECURITIES.cash.uuid}`
    );
  });

  test("clicking Delete does not navigate", async () => {
    const row = screen.getByRole("link", { name: "AAPL" }).closest("tr")!;
    await fireEvent.click(within(row).getByRole("button", { name: /^Delete/ }));
    expect(mocks.goto).not.toHaveBeenCalled();
  });
});
