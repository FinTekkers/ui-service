/**
 * US-389: /benchmark/methodology, logged out. The journey from /benchmark's
 * "How it works" card to the page and back; at 1280 px every paragraph on
 * the page has computed max-width none (the lede included); at 375 px the
 * page never scrolls sideways, while the products table scrolls inside
 * its card and the cards stay on screen. Each layout test then saves
 * a screenshot of the whole page (the app layout scrolls an inner div,
 * so a fullPage shot would stop at the viewport; the viewport grows to
 * the page's height instead) under test-results/, so after deploy the
 * same spec run with PLAYWRIGHT_BASE_URL=https://www.fintekkers.org
 * gives the metric-5 evidence.
 */
import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

// Third-party requests (gtag, Google Fonts) could hold off "networkidle".
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

const TITLE = "How the Valuation Bench works";

/** The whole page, nav to footer, as one image. Call it last: it resizes
 * the viewport to the page's height at the current width. */
async function shoot(page: Page, path: string) {
  const height = await page
    .locator(".ft-free")
    .evaluate((el) => Math.ceil(el.getBoundingClientRect().height));
  const width = page.viewportSize()?.width ?? 1280;
  await page.setViewportSize({ width, height });
  await page.screenshot({ path });
}

async function openMethodology(page: Page) {
  const response = await page.goto("/benchmark/methodology");
  expect(response?.status()).toBe(200);
  await expect(
    page.getByRole("heading", { level: 1, name: TITLE })
  ).toBeVisible();
}

test("journey: /benchmark → How the benchmark works → back to the leaderboard", async ({
  page,
}) => {
  await page.goto("/benchmark");
  await page
    .getByRole("region", { name: "How it works" })
    .getByRole("link", { name: "How the benchmark works →" })
    .click();
  await expect(page).toHaveURL(/\/benchmark\/methodology\/?$/);
  await expect(
    page.getByRole("heading", { level: 1, name: TITLE })
  ).toBeVisible();

  await page.getByRole("link", { name: "← Back to the leaderboard" }).click();
  await expect(page).toHaveURL(/\/benchmark\/?$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Valuation Bench" })
  ).toBeVisible();
});

test("1280 px: every paragraph on the page spans its container (max-width none)", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openMethodology(page);
  const widths = await page
    .locator("body p")
    .evaluateAll((ps) => ps.map((p) => getComputedStyle(p).maxWidth));
  expect(widths.length).toBeGreaterThan(0);
  expect(widths.every((w) => w === "none")).toBe(true);
  await expect(page.locator(".lede")).toHaveCSS("max-width", "none");
  await shoot(page, testInfo.outputPath("methodology-1280.png"));
});

test("US-532: no removed wording and no version text", async ({ page }) => {
  await openMethodology(page);
  const text = await page.locator("#page-content").innerText();
  expect(text).not.toContain("Earlier results called this track tool-use");
  expect(text).not.toContain("latest version's");
  expect(text).toContain("The practice set is public");
  expect(text).not.toMatch(/v\d+\.\d+/);
});

test("375 px: no sideways page scroll; tables scroll inside their cards", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openMethodology(page);

  // The document, and the shell inside the layout's scrolling div (which
  // clips sideways overflow rather than scrolling), are no wider than the
  // screen.
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector(".ft-free")].map((el) =>
      el ? el.scrollWidth - el.clientWidth : null
    )
  );
  expect(overflow).toEqual([0, 0]);

  const scrollers = page.locator(".table-scroll");
  await expect(scrollers).toHaveCount(1);
  for (const name of ["Products covered"]) {
    const card = page.getByRole("region", { name });
    const scroller = card.locator(".table-scroll");
    await expect(scroller).toHaveCSS("overflow-x", "auto");
    const box = await scroller.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
    }));
    expect(box.scrollWidth).toBeGreaterThan(box.clientWidth);
    const right = await card.evaluate((el) => el.getBoundingClientRect().right);
    const viewport = await page.evaluate(() => window.innerWidth);
    expect(right).toBeLessThanOrEqual(viewport);
  }
  await shoot(page, testInfo.outputPath("methodology-375.png"));
});
