/**
 * US-404: P&L % renders the PROFIT_LOSS_PERCENT measure's 0-1 value as a
 * percent (0.05 shows as 5.00%), on both pages that show it.
 *
 *   1. /preview/positions-pnl: the fixtures hold 0-1 values, so the bond row
 *      reads 1.76% in TAX_LOT and AAPL reads 22.22% in TRANSACTION.
 *   2. /data/positions, ValuationTest on one pinned business date: each P&L %
 *      cell is a blank (—) or a plain percent, never a ×100 value. A row
 *      whose P&L % is shown must also show its P&L, so a blank stays a blank.
 *
 * Named portfolio-* so scripts/checks/e2e.sh's portfolio*.spec.ts glob
 * runs it.
 */
import { test, expect, type Locator, type Page } from "@playwright/test";
import { utcToday, valuationTestPortfolioId } from "./fixtures/business-date";

const PNL_PERCENT = "P&L %";
// At most 999.99% and no thousands separator: a 0-1 value scaled ×100 twice
// shows as e.g. "1,760.00%" for 17.6%.
const PERCENT = /^-?\d{1,3}\.\d{2}%$/;
const BLANK = "—";

// US-523: /data/positions renders its results table in a Pro card; the
// preview keeps the old container. Exactly one matches on each page.
const grid = (page: Page) =>
  page.locator("section.pro-card table, .portfolio_container table");

function cellText(text: string | null): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

/** "-$2,296.89" or "-2.23%" as a number; NaN for "—" or "$NaN". */
function amount(text: string): number {
  return Number(text.replace(/[$,%]/g, ""));
}

/** The column index of the header `name`, sort arrows dropped. */
async function columnIndex(table: Locator, name: string): Promise<number> {
  const headers = (await table.locator("thead th").allTextContents()).map((h) =>
    h.replace(/[↑↓]/g, "").trim()
  );
  const index = headers.indexOf(name);
  expect(index, `a "${name}" column in ${headers.join(" | ")}`).not.toBe(-1);
  return index;
}

/** The P&L % cell of the one body row that contains `description`. */
async function pnlPercentOf(page: Page, description: string): Promise<string> {
  const table = grid(page);
  const index = await columnIndex(table, PNL_PERCENT);
  const row = table.locator("tbody tr", {
    has: page.getByRole("cell", { name: description, exact: true }),
  });
  await expect(row, `one "${description}" row`).toHaveCount(1);
  return cellText(await row.locator("td").nth(index).textContent());
}

test.describe("P&L % on the 0-1 scale (US-404)", () => {
  test.beforeEach(async ({ page, baseURL }) => {
    // Third-party scripts (gtag, fonts) can hold networkidle open.
    const origin = new URL(baseURL ?? "http://localhost").origin;
    await page.route(
      (url) => url.origin !== origin,
      (route) => route.abort()
    );
  });

  test("/preview/positions-pnl shows the fixtures' 0-1 values as percents", async ({
    page,
  }) => {
    await page.goto("/preview/positions-pnl");
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("heading", { name: "Preview · Positions with P&L" })
    ).toBeVisible({ timeout: 15_000 });

    await expect
      .poll(() => pnlPercentOf(page, "UST 4.25% 2031-08-15"))
      .toBe("1.76%");

    await page
      .getByRole("button", { name: "TRANSACTION", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "TRANSACTION", exact: true })
    ).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => pnlPercentOf(page, "AAPL")).toBe("22.22%");
  });

  test("/data/positions shows P&L % as Unrealized P&L over cost", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const portfolioId = await valuationTestPortfolioId(page);
    const params = new URLSearchParams({
      portfolioId,
      fields: "SECURITY_DESCRIPTION",
      measures: "MARKET_VALUE,PROFIT_LOSS,PROFIT_LOSS_PERCENT",
      positionView: "DEFAULT_VIEW",
      positionType: "TAX_LOT",
      businessDate: utcToday(),
    });
    await page.goto(`/data/positions?${params}`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("alert"), "no error banner").toHaveCount(0);

    const table = grid(page);
    const rows = table.locator("tbody tr:not(.summary-row)");
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    const indexes = [
      await columnIndex(table, "Security Description"),
      await columnIndex(table, "Market Value"),
      await columnIndex(table, "Unrealized P&L"),
      await columnIndex(table, PNL_PERCENT),
    ];
    const cells = await rows.evaluateAll(
      (trs, columns) =>
        trs.map((tr) => {
          const tds = tr.querySelectorAll("td");
          return columns.map((i) => tds[i]?.textContent ?? "");
        }),
      indexes
    );
    const shown = cells
      .map((row) => row.map(cellText))
      .filter(([, , , pct]) => pct !== "" && pct !== BLANK);
    console.log(
      `US-404: ${shown.length} of ${cells.length} rows show P&L %: ` +
        shown.map(([name, , , pct]) => `${name} ${pct}`).join(", ")
    );
    expect(
      shown.length,
      "at least one ValuationTest lot shows P&L %"
    ).toBeGreaterThan(0);

    for (const [name, marketValue, pnl, pct] of shown) {
      expect(pct, `${name}: P&L % is a plain percent`).toMatch(PERCENT);
      // A lot with no sales: cost = market value - unrealized P&L. A 0-1
      // value read as percent points would show 100 times too small.
      const mv = amount(marketValue);
      const unrealised = amount(pnl);
      expect(
        Number.isFinite(mv) && Number.isFinite(unrealised),
        `${name}: Market Value ${marketValue} and Unrealized P&L ${pnl} shown with P&L % ${pct}`
      ).toBe(true);
      const expected = (unrealised / (mv - unrealised)) * 100;
      expect(
        Math.abs(amount(pct) - expected),
        `${name}: P&L % ${pct} vs ${expected.toFixed(4)}% from the grid`
      ).toBeLessThanOrEqual(0.01);
    }
  });
});
