/**
 * US-419 metric 5: on the host, a Treasury note's /data/securities/<uuid>
 * page shows its cashflow schedule: dated coupon rows and the principal on
 * the maturity date, valued by RunValuation (PRESENT_VALUE_CASHFLOWS) at its
 * latest stored price. The journey: the securities grid, the identifier
 * link, the schedule, then a reload rendered on the server.
 *
 * 91282CMM0 (4.625% note, 15 Feb 2035) had a stored price on 22 Dec 2026.
 * The precondition asks the price service through the broker first and
 * skips when it holds none; a broker error fails the test.
 */
import { test, expect, type Page } from "@playwright/test";
import { priceServiceHasCusipPrices } from "./fixtures/data-preconditions";

const CUSIP = "91282CMM0";
const MATURITY = "2035-02-15";
// A grid (more than one match) that lists the note: its issue date, and
// the issuer and product type so the search stays one narrow query.
const GRID_URL =
  "/data/securities?issueDate=2025-02-18&issueDateOperator=EQUALS" +
  "&issuerName=US%20Government&productType=TREASURY_NOTE";

test.beforeEach(async ({ page, baseURL }) => {
  // US-252: third-party tags must not stall the page under host load.
  const origin = new URL(baseURL!).origin;
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

async function expectSchedule(page: Page) {
  const card = page.getByRole("region", { name: "Cashflows", exact: true });
  const table = card.getByRole("table", { name: "Cashflows" });
  await expect(table).toBeVisible({ timeout: 30_000 });
  await expect(table.getByRole("columnheader")).toHaveText([
    "Date",
    "Coupon / interest",
    "Principal",
  ]);
  await expect(
    page.getByText(
      /^Valued at stored price \S+ · price as of \d{4}-\d{2}-\d{2}$/
    )
  ).toBeVisible();

  const rows = table.locator("tbody tr");
  // The first row: a date and a coupon amount.
  await expect(rows.first().locator("td").nth(0)).toHaveText(
    /^\d{4}-\d{2}-\d{2}$/
  );
  await expect(rows.first().locator("td").nth(1)).toHaveText(/^\d+(\.\d+)?$/);
  // The maturity row: a coupon and the principal, both from valuation.
  const maturity = rows.filter({ hasText: MATURITY });
  await expect(maturity).toHaveCount(1);
  await expect(maturity.locator("td").nth(1)).toHaveText(/^\d+(\.\d+)?$/);
  await expect(maturity.locator("td").nth(2)).toHaveText(/^\d+(\.\d+)?$/);
  await expect(page.getByRole("alert")).toHaveCount(0);
}

test.describe("/data/securities/<uuid> cashflow schedule (US-419)", () => {
  test("a Treasury note's page shows dated coupon and principal rows, after a reload too", async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    test.skip(
      !(await priceServiceHasCusipPrices(CUSIP)),
      `the price service holds no stored price for ${CUSIP}`
    );

    await page.goto(GRID_URL);
    await page.waitForLoadState("networkidle");
    const link = page.getByRole("link", { name: CUSIP, exact: true });
    await expect(link).toBeVisible({ timeout: 30_000 });
    await link.click();
    await page.waitForURL(/\/data\/securities\/[0-9a-f-]{36}$/, {
      timeout: 30_000,
    });
    const securityId = new URL(page.url()).pathname.split("/").pop();
    console.log(`US-419 metric 5: ${CUSIP} is security ${securityId}`);
    testInfo.annotations.push({
      type: "security id",
      description: `${CUSIP} ${securityId}`,
    });

    await expectSchedule(page);
    await page.screenshot({
      path: testInfo.outputPath("us419-cashflows.png"),
      fullPage: true,
    });

    await page.reload();
    await expectSchedule(page);
  });
});
