/**
 * US-393: "Look through ETFs" on /data/positions, against the host ledger
 * (LS-261), for the ValuationTest portfolio on one pinned business date.
 * US-523: the switch is a tick box in the filters' row; the handler is
 * unchanged.
 *
 *   1. The box is kept in the URL: turning it on adds lookthrough=1, a
 *      reload keeps it on, turning it off removes it (metric 2).
 *   2. The Market value total is the same with the box off and on, and
 *      the P&L total reads "n/a with look-through" (metric 3).
 *   3. The ledger's page-level warnings show in the banner (metric 5).
 *   4. ETF lines show "via <ETF>" with the cash & other and premium/discount
 *      lines, or the "no holdings for …" warning shows (metrics 2 and 5).
 *      The log says which branch ran. It skips only when the ledger ignores
 *      the flag (LS-261 not live) or the portfolio holds no ETF; the
 *      ledger is asked over the broker, never through the page.
 *
 * Named portfolio-* so scripts/checks/e2e.sh's portfolio*.spec.ts glob
 * runs it.
 */
import { test, expect, type Page } from "@playwright/test";
import { utcToday, valuationTestPortfolioId } from "./fixtures/business-date";
import { ledgerLookthrough } from "./fixtures/data-preconditions";

const FIELDS = ["SECURITY_DESCRIPTION", "SECURITY"];
const MEASURES = ["DIRECTED_QUANTITY", "MARKET_VALUE", "PROFIT_LOSS"];
const LS_261_IGNORED =
  "the ledger ignored lookthrough: LS-261 is not live on this host";

function positionsUrl(
  portfolioId: string,
  businessDate: string,
  extra: Record<string, string> = {}
): string {
  const params = new URLSearchParams({
    portfolioId,
    fields: FIELDS.join(","),
    measures: MEASURES.join(","),
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
    businessDate,
    ...extra,
  });
  return `/data/positions?${params}`;
}

const lookthroughBox = (page: Page) =>
  page.getByRole("checkbox", { name: "Look through ETFs" });

// US-523: the results table in its Pro card.
const grid = (page: Page) => page.locator("section.pro-card table");

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("alert"), "no error banner").toHaveCount(0);
  await expect(grid(page).locator("tr.summary-row")).toBeVisible({
    timeout: 30_000,
  });
}

/** The Portfolio Total row's cell under the header `name`. */
async function totalCell(page: Page, name: string): Promise<string> {
  const headers = (await grid(page).locator("thead th").allTextContents()).map(
    (h) => h.replace(/[↑↓]/g, "").trim()
  );
  const index = headers.indexOf(name);
  expect(index, `a "${name}" column in ${headers.join(" | ")}`).not.toBe(-1);
  const text = await grid(page)
    .locator("tr.summary-row td")
    .nth(index)
    .textContent();
  return (text ?? "").replace(/\s+/g, " ").trim();
}

test.describe("/data/positions Look through ETFs (US-393)", () => {
  let portfolioId = "";
  // One date for every load in a test, so a price tick can't move a total.
  let businessDate = "";

  test.beforeEach(async ({ page, baseURL }) => {
    // Third-party scripts (gtag, fonts) can hold networkidle open.
    const origin = new URL(baseURL ?? "http://localhost").origin;
    await page.route(
      (url) => url.origin !== origin,
      (route) => route.abort()
    );
    businessDate = utcToday();
    portfolioId = await valuationTestPortfolioId(page);
  });

  test("the box is kept in the URL", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, positionsUrl(portfolioId, businessDate));
    await expect(lookthroughBox(page)).not.toBeChecked();

    await lookthroughBox(page).click();
    await page.waitForURL(/[?&]lookthrough=1(&|$)/, { timeout: 30_000 });
    await expect(lookthroughBox(page)).toBeChecked({ timeout: 30_000 });

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(lookthroughBox(page)).toBeChecked();

    await lookthroughBox(page).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.has("lookthrough"), {
        message: "lookthrough leaves the URL",
        timeout: 30_000,
      })
      .toBe(false);
    await expect(lookthroughBox(page)).not.toBeChecked();
    expect(new URL(page.url()).searchParams.get("portfolioId")).toBe(
      portfolioId
    );
  });

  test("Market value total is the same on and off; P&L total reads n/a", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await open(page, positionsUrl(portfolioId, businessDate));
    const offMarketValue = await totalCell(page, "Market Value");
    const offPnl = await totalCell(page, "Unrealized P&L");
    expect(offMarketValue).toMatch(/^-?\$[\d,]+\.\d{2}$/);
    expect(offPnl).not.toBe("n/a with look-through");

    await open(
      page,
      positionsUrl(portfolioId, businessDate, { lookthrough: "1" })
    );
    await expect(lookthroughBox(page)).toBeChecked();
    expect(await totalCell(page, "Market Value")).toBe(offMarketValue);
    expect(await totalCell(page, "Unrealized P&L")).toBe(
      "n/a with look-through"
    );
    await expect(grid(page)).not.toContainText("NaN");
  });

  test("the ledger's warnings show in the banner", async ({ page }) => {
    test.setTimeout(120_000);
    const probe = await ledgerLookthrough(
      portfolioId,
      businessDate,
      FIELDS,
      MEASURES
    );
    test.skip(!probe.honoured, LS_261_IGNORED);
    await open(
      page,
      positionsUrl(portfolioId, businessDate, { lookthrough: "1" })
    );
    if (probe.warnings.length === 0) {
      console.log("US-393 e2e: the ledger sent no warnings; no banner");
      await expect(page.getByRole("status")).toHaveCount(0);
      return;
    }
    console.log(
      `US-393 e2e: ${probe.warnings.length} ledger warning(s); first: ${probe.warnings[0]}`
    );
    const banner = page.getByRole("status");
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(probe.warnings[0]);
  });

  test("ETF lines show via <ETF>, or the no-holdings warning shows", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const probe = await ledgerLookthrough(
      portfolioId,
      businessDate,
      FIELDS,
      MEASURES
    );
    test.skip(!probe.honoured, LS_261_IGNORED);
    const noHoldings = probe.warnings.find((w) => /^no holdings for /.test(w));
    test.skip(
      !probe.etfLines && !noHoldings,
      "ValuationTest holds no ETF on this host, so there is nothing to look through"
    );

    await open(
      page,
      positionsUrl(portfolioId, businessDate, { lookthrough: "1" })
    );
    if (probe.etfLines) {
      console.log("US-393 e2e: badge branch (the ledger returned ETF lines)");
      await expect(grid(page).locator(".via-badge").first()).toContainText(
        /^via \S+/
      );
      await expect(grid(page).getByText("Cash & other").first()).toBeVisible();
      await expect(
        grid(page).getByText("ETF premium/discount").first()
      ).toBeVisible();
    } else {
      console.log(`US-393 e2e: banner branch (${noHoldings})`);
      await expect(page.getByRole("status")).toContainText(
        noHoldings as string
      );
    }
  });
});
