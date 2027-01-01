/**
 * US-524: the "only the page scrolls up and down" check, shared by the
 * transactions and securities specs (from single-page-scrollbar.spec.ts).
 * Fails with the offending elements when anything inside .auth-shell but
 * outside the page itself can scroll vertically and does.
 * US-526: the calculators, catalog, profile, preview, expired-options,
 * campaign-statement and signed-in 404 specs share it too. The 404 has
 * no .auth-shell (an unknown URL never runs the Pro layout), so the
 * check falls back to the public shell's .ft-free root there.
 */
import { expect, type Page } from "@playwright/test";

export async function expectNoVerticalScrollers(
  page: Page,
  label: string
): Promise<void> {
  const rogueScrollers = await page.evaluate(() => {
    const shell =
      document.querySelector(".auth-shell") ??
      document.querySelector(".ft-free");
    if (!shell) return [".auth-shell and .ft-free missing"];
    const offenders: string[] = [];
    const all = shell.querySelectorAll<HTMLElement>("*");
    for (const el of all) {
      if (el.closest('.suggestions, [class*="suggestion"]')) continue;
      const cs = getComputedStyle(el);
      const hasOverflowY =
        cs.overflowY === "auto" ||
        cs.overflowY === "scroll" ||
        cs.overflow === "auto" ||
        cs.overflow === "scroll";
      if (!hasOverflowY) continue;
      if (el.scrollHeight - el.clientHeight > 1) {
        offenders.push(
          `${el.tagName}.${el.className}: scrollH=${el.scrollHeight} clientH=${el.clientHeight}`
        );
      }
    }
    return offenders;
  });
  expect(
    rogueScrollers,
    `${label}: only the page may scroll vertically`
  ).toEqual([]);
}
