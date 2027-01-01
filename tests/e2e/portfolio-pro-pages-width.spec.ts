/**
 * US-526: the last Pro pages in the new frame — data catalog, profile,
 * /preview/positions-pnl and the signed-in not-found page. At 1440 and
 * 375 px each one fits the viewport and only the page scrolls up and
 * down. The signed-in 404 links to /data/portfolios.
 *
 * Signed in through the config's storageState. The catalog is static
 * data, the profile and preview need no ledger rows, and the 404 needs
 * none — no data skip can hide these. (The name matches e2e.sh's
 * portfolio glob, so the gate runs it.)
 */
import { test, expect, type Page } from "@playwright/test";
import { skipUnlessE2ECredentials } from "./fixtures/auth";
import { expectNoVerticalScrollers } from "./fixtures/no-vertical-scrollers";

skipUnlessE2ECredentials(test);

// storageState is provided by the chromium project (auth.setup.ts dependency).

async function expectFitsAndSingleScroll(
  page: Page,
  where: string
): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        ),
      { timeout: 10_000 }
    )
    .toBe(true);
  await expectNoVerticalScrollers(page, where);
}

const PRO_PAGES: [string, (page: Page) => Promise<void>][] = [
  [
    "/data/catalog",
    async (page) => {
      await page.goto("/data/catalog");
      await expect(
        page.getByRole("heading", { name: "Data Catalog" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.locator("#page-content table tbody tr").first()
      ).toBeVisible({ timeout: 15_000 });
    },
  ],
  [
    "/data/profile",
    async (page) => {
      await page.goto("/data/profile");
      await expect(page.getByRole("heading", { name: "Profile" })).toBeVisible({
        timeout: 15_000,
      });
    },
  ],
  [
    "/preview/positions-pnl",
    async (page) => {
      await page.goto("/preview/positions-pnl");
      await expect(
        page.getByRole("heading", { name: /Positions with P&L/ }).first()
      ).toBeVisible({ timeout: 15_000 });
      await expect(
        page.locator("#page-content table tbody tr").first()
      ).toBeVisible({ timeout: 15_000 });
    },
  ],
];

for (const [path, open] of PRO_PAGES) {
  for (const width of [1440, 375]) {
    test(`${path} at ${width}px fits the viewport and only it scrolls vertically`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page);
      await expectFitsAndSingleScroll(page, `${path} at ${width}px`);
    });
  }
}

for (const width of [1440, 375]) {
  test(`signed in, an unknown address at ${width}px is the not-found page linking to /data/portfolios`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/us-526-no-such-page");
    expect(response?.status()).toBe(404);
    // The public shell: one .ft-free, nav and footer by role.
    await expect(page.locator(".ft-free")).toHaveCount(1);
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible(
      { timeout: 10_000 }
    );
    // FreeFooter sits inside the app shell's <main>, so it is not a
    // contentinfo landmark in the browser.
    await expect(page.locator(".free-footer")).toBeVisible();
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    const link = page.getByRole("link", { name: "Go to your portfolios" });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/data/portfolios");
    await expectFitsAndSingleScroll(page, `signed-in 404 at ${width}px`);
  });
}
