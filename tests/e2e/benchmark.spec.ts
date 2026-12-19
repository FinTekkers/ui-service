/**
 * US-386: /benchmark, logged out. Reached from /free by the nav's one new
 * link, "AI Benchmark", it returns 200 in the public-site shell with no
 * form. Its leaderboard comes from the published leaderboard.json, which
 * the server may not reach (or which may not be published yet), so the
 * check accepts the live leaderboard or "Results unavailable" and logs
 * which branch ran. In both, How it works links to the benchmark repo and
 * Contact us to /contactus. Live: Tool-use and a second row's button change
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

  await page.getByRole("tab", { name: "Tool-use" }).click();
  await expect(page.getByRole("tab", { name: "Tool-use" })).toHaveAttribute(
    "aria-selected",
    "true"
  );
  const count = await rowButtons.count();
  test.skip(count < 2, "Tool-use has fewer than two rows to choose between");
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
