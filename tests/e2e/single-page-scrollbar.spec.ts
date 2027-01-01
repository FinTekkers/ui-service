/**
 * Single-page scrollbar — second-brain#223 (brute-force).
 *
 * History:
 *   PR #127  per-grid overflow stripped → two scrollbars still showed.
 *   PR #131  Option 1 (app-shell pinned + content-area scroll) — phantom
 *            gutter on macOS "Always show scrollbars".
 *   PR #132  Option 2 (sticky sidebar + body scroll) — broke in Safari
 *            (sticky + flex + 100vh interaction; not reproducible in
 *            Chromium-headless).
 *   This PR  Brute-force: <html> is the only scroll container.
 *            .main_ui_menu lost its 100vh + overflow:hidden cap;
 *            sidebar is no longer sticky; calculator-layout is no
 *            longer sticky. Trade-off: sidebar/inputs scroll with the
 *            page. Acceptance: works in Safari + Chrome (manual).
 *   US-521   Relaxed to up-and-down only: wide tables scroll sideways
 *            inside their own card (.ft-table-scroll), as the owner
 *            asked for "a single global scrollbar". Only the page may
 *            scroll vertically; nothing may scroll sideways at the page
 *            level (asserted in pro-look.spec.ts).
 *
 * Assertions:
 *   1. <html>.overflowY is 'scroll' (always-visible track).
 *   2. <body>.overflowY is 'visible' (body delegates scroll to html).
 *   3. No descendant of .auth-shell is an active VERTICAL scroll
 *      container (scrollHeight > clientHeight WITH overflow-y
 *      auto|scroll set), apart from autocomplete-suggestion popups
 *      (.suggestions etc. which are absolutely-positioned overlays,
 *      not layout scrollers). .ft-table-scroll sets overflow-x: auto
 *      (which computes overflow-y: auto too) but passes while its
 *      table fits vertically — by design, with no exclusion.
 */

import { test, expect, type Page } from "@playwright/test";

const PAGES = [
  "/data/securities",
  "/data/transactions",
  "/data/positions",
  "/data/calculators",
  // US-523: the redesigned portfolios list and its card scroller.
  "/data/portfolios",
  // US-525: the redesigned market-data pages and their card scrollers.
  "/data/prices",
  "/data/curves",
  "/data/treasury_curve",
  "/data/cpi_index",
];

// US-521: the metric pins 1440 px; keep the original 1920 px pass too.
const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
];

// storageState is provided by the chromium project (auth.setup.ts dependency).

async function expectSingleScrollbar(page: Page, label: string) {
  const rootScroll = await page.evaluate(() => ({
    htmlOverflowY: getComputedStyle(document.documentElement).overflowY,
    bodyOverflowY: getComputedStyle(document.body).overflowY,
  }));
  expect(
    rootScroll.htmlOverflowY,
    `${label}: html.overflow-y must be 'scroll'`
  ).toBe("scroll");
  expect(
    rootScroll.bodyOverflowY,
    `${label}: body.overflow-y must be 'visible'`
  ).toBe("visible");

  const rogueScrollers = await page.evaluate(() => {
    const shell = document.querySelector(".auth-shell");
    if (!shell) return [".auth-shell missing"];
    const offenders: string[] = [];
    const all = shell.querySelectorAll<HTMLElement>("*");
    for (const el of all) {
      if (el.closest('.suggestions, [class*="suggestion"]')) continue;
      const cs = getComputedStyle(el);
      // US-521: vertical scrollers only — sideways in-card scroll
      // (.ft-table-scroll) is allowed now.
      const hasOverflowY =
        cs.overflowY === "auto" ||
        cs.overflowY === "scroll" ||
        cs.overflow === "auto" ||
        cs.overflow === "scroll";
      if (!hasOverflowY) continue;
      const overflowsY = el.scrollHeight - el.clientHeight > 1;
      if (overflowsY) {
        offenders.push(
          `${el.tagName}.${el.className}: scrollH=${el.scrollHeight} clientH=${el.clientHeight}`
        );
      }
    }
    return offenders;
  });
  expect(
    rogueScrollers,
    `${label}: only <html> may scroll vertically; found rogue scrollers`
  ).toEqual([]);
}

for (const viewport of VIEWPORTS) {
  for (const path of PAGES) {
    test(`${path} @${viewport.width}px — single body scrollbar (brute-force)`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.locator(".auth-shell")).toBeVisible({
        timeout: 10_000,
      });
      await expectSingleScrollbar(page, path);
    });
  }
}

// US-522: at 375px with the phone menu open, the panel sits in the page
// flow — still no .auth-shell descendant may scroll vertically.
test("/data/portfolios @375px with the phone menu open — page still the only scroller", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto("/data/portfolios");
  await expect(page.locator(".auth-shell")).toBeVisible({
    timeout: 10_000,
  });
  // The Menu button needs hydration before the click does anything.
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Menu" }).click();
  await expect(page.locator("#pro-phone-menu")).toBeVisible();
  await expectSingleScrollbar(page, "/data/portfolios @375px open menu");
});
