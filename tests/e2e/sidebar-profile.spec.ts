/**
 * US-201 — the profile link: keyboard reachable, visibly focused, readable.
 * US-522: it lives in the top bar now — the user's name, or "Profile" when
 * there is none (the e2e user has none) — linking to /data/profile. The
 * sidebar greeting, avatar and collapse button are gone.
 *
 * Assertions:
 *   1. Keyboard: Tab reaches the top-bar profile link, it shows a focus
 *      outline, and Enter lands on /data/profile.
 *   2. Contrast: the link colour against the white header is at least
 *      WCAG AA (4.5:1), at rest and on hover.
 */

import { test, expect, type Locator, type Page } from "@playwright/test";

// storageState is provided by the chromium project (auth.setup.ts dependency).
test.use({
  viewport: { width: 1920, height: 1080 },
});

const header = (page: Page) => page.locator("header.free-nav");
const primaryNav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" });
const profileLink = (page: Page) =>
  primaryNav(page).getByRole("link", { name: "Profile", exact: true });

async function openPortfolios(page: Page) {
  await page.goto("/data/portfolios");
  await expect(profileLink(page)).toBeVisible({ timeout: 10_000 });
}

/** WCAG 2.x contrast ratio between the text colour and the header bg. */
async function linkContrast(page: Page, link: Locator): Promise<number> {
  const textColor = await link.evaluate((el) => getComputedStyle(el).color);
  const bgColor = await header(page).evaluate(
    (el) => getComputedStyle(el).backgroundColor
  );
  const luminance = (rgb: string) => {
    const [r, g, b] = (rgb.match(/\d+(\.\d+)?/g) ?? []).map(Number);
    const lin = (c: number) => {
      const s = c / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const [hi, lo] = [luminance(textColor), luminance(bgColor)].sort(
    (a, b) => b - a
  );
  const ratio = (hi + 0.05) / (lo + 0.05);
  console.log(
    `profile link ${textColor} on ${bgColor}: contrast ${ratio.toFixed(2)}:1`
  );
  return ratio;
}

test("keyboard: Tab reaches the profile link, focus is visible, Enter opens profile", async ({
  page,
}) => {
  await openPortfolios(page);
  const link = profileLink(page);

  let reached = false;
  for (let i = 0; i < 15 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await link.evaluate((el) => el === document.activeElement);
  }
  expect(reached, "Tab never reached the profile link").toBe(true);

  const outline = await link.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
  });
  expect(outline.style).not.toBe("none");
  expect(outline.width).toBeGreaterThan(0);

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/data\/profile$/);
});

test("contrast: profile link meets WCAG AA at rest and on hover", async ({
  page,
}) => {
  await openPortfolios(page);
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);

  const link = profileLink(page);
  expect(await linkContrast(page, link)).toBeGreaterThanOrEqual(4.5);

  await link.hover();
  await expect
    .poll(() => linkContrast(page, link), { timeout: 2_000 })
    .toBeGreaterThanOrEqual(4.5);
});
