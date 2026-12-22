/**
 * US-417: every product type shares the grid's 7 generic columns, and none
 * of them is blank by design for an equity or a cash row. A missing value
 * (an equity with no first_trade_date) renders "-". Clicking a row opens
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
  "Issuer Name",
  "Asset Class",
  "Product Type",
  "Product Class",
  "Issue Date",
  "As Of",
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
  const names = headers();
  return Object.fromEntries(names.map((h, i) => [h, cells[i]]));
}

describe("US-417: SecurityGrid generic columns", () => {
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

  test("shows the 7 headers in order, after Actions", () => {
    expect(headers()).toEqual(["Actions", ...COLUMNS]);
  });

  test.each([
    ["equity", "AAPL"],
    ["cash", "USD"],
  ])("every column of the %s row is filled", (_key, identifier) => {
    const cells = cellsOf(identifier);
    for (const column of COLUMNS) {
      expect(cells[column], `${identifier} ${column}`).toBeTruthy();
      expect(cells[column], `${identifier} ${column}`).not.toBe("-");
    }
  });

  test("an equity's issue date is its first_trade_date; with none it shows missing", () => {
    expect(cellsOf("AAPL")["Product Class"]).toBe("EquitySecurity");
    expect(cellsOf("AAPL")["Issue Date"]).toBe("1980/12/12");
    expect(cellsOf("MSFT")["Product Class"]).toBe("EquitySecurity");
    expect(cellsOf("MSFT")["Issue Date"]).toBe("-");
  });

  test("the Identifier cell links to the security's page", () => {
    expect(screen.getByRole("link", { name: "AAPL" })).toHaveAttribute(
      "href",
      `/data/securities/${US417_SECURITIES.equity.uuid}`
    );
  });

  test("clicking a row's cell opens its page", async () => {
    const row = screen.getByRole("link", { name: "USD" }).closest("tr")!;
    await fireEvent.click(within(row).getByText("CashSecurity"));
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
