/**
 * US-475 metric 1 on real data: the ValuationTest portfolio's Recent
 * transactions, from the ledger on tenant `test` (the e2e session's key),
 * are newest first, at most 20, and none dated after today. Its maturities
 * (2028–2045) are stored as future-dated trades, so they must not show.
 * The mock-broker spec proves what the page asks for; this one proves the
 * ledger honours it.
 *
 * Uses the storageState session from scripts/checks/e2e.sh (no login
 * here). Fails, never skips, when ValuationTest is missing
 * (valuationTestPortfolioId).
 */
import { expect, test } from "@playwright/test";
import {
  VALUATION_TEST,
  utcToday,
  valuationTestPortfolioId,
} from "./fixtures/business-date";

test("ValuationTest's recent transactions: newest first, at most 20, none after today", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const id = await valuationTestPortfolioId(page);
  await page
    .locator("table tbody tr", { hasText: VALUATION_TEST })
    .first()
    .getByRole("link", { name: VALUATION_TEST, exact: true })
    .click();
  await expect(page).toHaveURL(new RegExp(`/data/portfolios/${id}$`));

  const recent = page.getByRole("region", { name: "Recent transactions" });
  await expect(recent).toBeVisible({ timeout: 60_000 });
  await expect(recent.getByRole("alert")).toHaveCount(0);
  const rows = recent.locator("tbody tr");
  await expect(rows.first()).toBeVisible({ timeout: 30_000 });
  const dates = await rows.evaluateAll((trs) =>
    trs.map((tr) => tr.querySelector("td")?.textContent?.trim() ?? "")
  );
  expect(dates.length, "ValuationTest has more than one trade").toBeGreaterThan(
    1
  );
  expect(dates.length).toBeLessThanOrEqual(20);
  for (const date of dates) expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  // Never increasing down the table.
  expect(dates).toEqual([...dates].sort().reverse());
  // Read after the page loaded: the server's UTC today is no later.
  const today = utcToday();
  for (const date of dates) expect(date <= today).toBe(true);
});
