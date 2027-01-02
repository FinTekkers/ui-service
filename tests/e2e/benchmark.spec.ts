/**
 * US-386: /benchmark, logged out. Reached from /free by the nav's one new
 * link, "AI Benchmark", it returns 200 in the public-site shell with no
 * form. Its leaderboard comes from the published leaderboard.json, which
 * the server may not reach (or which may not be published yet), so the
 * check accepts the live leaderboard or "Results unavailable" and logs
 * which branch ran. In both, How it works links to the benchmark repo and
 * Contact us to /contactus. Live: Analyst and a second row's button change
 * the convention-error heading, which proves the page hydrated.
 */
import { test, expect } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

// Third-party requests (gtag, Google Fonts) could hold off "networkidle".
// The leaderboard is read server-side, so this doesn't touch it.
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

const REPO = "https://github.com/FinTekkers/Valuation-bench";

test("journey: /free → AI Benchmark → /benchmark, live leaderboard or Results unavailable", async ({
  page,
}) => {
  await page.goto("/free");
  const nav = page.getByRole("navigation", { name: "Primary" });
  await nav.getByRole("link", { name: "AI Benchmark" }).click();
  await expect(page).toHaveURL(/\/benchmark\/?$/);
  await expect(
    page.getByRole("heading", { level: 1, name: "Valuation Bench" })
  ).toBeVisible();
  await expect(page.locator(".navigation_bar")).toBeHidden();

  const response = await page.goto("/benchmark");
  expect(response?.status()).toBe(200);
  await page.waitForLoadState("networkidle");

  await expect(
    page
      .getByRole("region", { name: "How it works" })
      .getByRole("link", { name: /Valuation-bench/ })
  ).toHaveAttribute("href", REPO);
  await expect(
    page
      .getByRole("region", { name: "Contact us" })
      .getByRole("link", { name: "Contact us" })
  ).toHaveAttribute("href", "/contactus");
  await expect(page.locator("form")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link")
  ).toHaveText([
    "Fintekkers",
    "Free data explorer",
    "AI Benchmark",
    "Pro register/login",
    "Contact",
  ]);

  const unavailable = page.getByText("Results unavailable");
  if (await unavailable.isVisible()) {
    console.log("US-386 e2e branch: Results unavailable (no leaderboard.json)");
    await expect(page.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByRole("table")).toHaveCount(0);
    return;
  }

  console.log("US-386 e2e branch: live leaderboard");
  await expect(page.getByRole("tab", { name: "Closed-book" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  const rowButtons = page.getByRole("table").locator("td button");
  await expect(rowButtons.first()).toBeVisible();

  await page.getByRole("tab", { name: "Analyst" }).click();
  await expect(page.getByRole("tab", { name: "Analyst" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  const count = await rowButtons.count();
  test.skip(count < 2, "Analyst has fewer than two rows to choose between");
  const second = rowButtons.nth(1);
  // The button's name is "<model> (<reasoning>)", as the heading names it:
  // the model text, then a visually hidden span. Its textContent has no
  // space between the two, so join them here.
  const name = await second.evaluate((b) =>
    [b.firstChild?.textContent, b.querySelector("span")?.textContent]
      .map((t) => (t ?? "").replace(/\s+/g, " ").trim())
      .join(" ")
  );
  await second.click();
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("heading", { level: 2, name: `Why ${name} misses` })
  ).toBeVisible();
});

/**
 * US-532: one leaderboard table per tab with no version text, at desktop
 * and phone widths. Holds whatever the live data is: when a tab has no
 * rows it says so, and the Analyst kits table (if any) is the only second
 * table allowed. Clicking a model still shows where it loses points.
 */
test("one table per tab, unique rows, no version text, at 1440 and 375 px", async ({
  page,
}) => {
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
    const response = await page.goto("/benchmark");
    expect(response?.status()).toBe(200);
    await page.waitForLoadState("networkidle");
    await expect(
      page.getByRole("heading", { level: 1, name: "Valuation Bench" })
    ).toBeVisible();

    const unavailable = page.getByText("Results unavailable");
    if (await unavailable.isVisible()) {
      console.log(
        `US-532 e2e branch at ${width}px: Results unavailable (no leaderboard.json)`
      );
      await expect(page.getByRole("tablist")).toHaveCount(0);
      await expect(page.getByRole("table")).toHaveCount(0);
      continue;
    }

    for (const tab of ["Closed-book", "Analyst"]) {
      await page.getByRole("tab", { name: tab }).click();
      await expect(page.getByRole("tab", { name: tab })).toHaveAttribute(
        "aria-selected",
        "true"
      );
      const panel = page.getByRole("tabpanel");
      const tables = panel.getByRole("table");
      const kitsCount = await panel
        .getByRole("table", { name: "Analyst scores by kit" })
        .count();
      expect(kitsCount).toBeLessThanOrEqual(1);
      expect(await tables.count()).toBe(1 + kitsCount);
      const buttons = tables.first().locator("td button");
      if ((await buttons.count()) === 0) {
        await expect(
          panel.getByText("No results on this track.")
        ).toBeVisible();
      } else {
        await expect(buttons.first()).toBeVisible();
        const names = await buttons.evaluateAll((bs) =>
          bs.map((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim())
        );
        expect(new Set(names).size).toBe(names.length);
      }
      const main = await page.locator("#page-content").innerText();
      expect(main).not.toMatch(/v\d+\.\d+/);
      expect(main).not.toMatch(/test set v/i);
    }

    await page.getByRole("tab", { name: "Analyst" }).click();
    await expect(page.getByRole("tab", { name: "Analyst" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    const rowButtons = page
      .getByRole("tabpanel")
      .getByRole("table")
      .first()
      .locator("td button");
    if ((await rowButtons.count()) < 2) {
      console.log(
        `US-532 e2e at ${width}px: Analyst has fewer than two rows to choose between`
      );
    } else {
      const second = rowButtons.nth(1);
      const name = await second.evaluate((b) =>
        [b.firstChild?.textContent, b.querySelector("span")?.textContent]
          .map((t) => (t ?? "").replace(/\s+/g, " ").trim())
          .join(" ")
      );
      expect(name).not.toContain("test set");
      await second.click();
      await expect(second).toHaveAttribute("aria-pressed", "true");
      const heading = page.getByRole("heading", {
        level: 2,
        name: `Why ${name} misses`,
      });
      await expect(heading).toBeVisible();
      expect(await heading.textContent()).not.toContain("test set");
    }

    if (width === 375) {
      const overflow = await page.evaluate(() =>
        [document.documentElement, document.querySelector(".ft-free")].map(
          (el) => (el ? el.scrollWidth - el.clientWidth : null)
        )
      );
      expect(overflow).toEqual([0, 0]);
    }
  }
});
