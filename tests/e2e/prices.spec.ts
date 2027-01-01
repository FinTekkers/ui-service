/**
 * Reference Playwright test for /data/prices.
 *
 * Exercises the parts that the vitest "e2e" tests can't: the JS-driven
 * identifier-type dropdown, the autocomplete suggestion list, and the chart
 * re-rendering after a navigation. The vitest e2e covers the load() function
 * and the SSR HTML; this one covers what happens once the browser hydrates.
 *
 * Pattern for new browser tests: import { test, expect } from '@playwright/test',
 * write a test that authenticates implicitly via storageState (set in
 * playwright.config.ts), and use page.* APIs to drive the UI.
 */
import { test, expect } from "@playwright/test";
import {
  e2eSessionOrSkip,
  skipUnlessE2ECredentials,
  type StorageState,
} from "./fixtures/auth";

skipUnlessE2ECredentials(test);
// Traces and failure screenshots would record the session cookie.
test.use({ trace: "off", screenshot: "off", video: "off" });

// US-209: the price client reaches the price service through the broker.
// Before @fintekkers/ledger-models 0.4.31 it called ledger-service on 8082 and
// the page showed "UNIMPLEMENTED: Method not found: …Price/Search".
test.describe("/data/prices?type=ticker&id=AAPL (US-209)", () => {
  // Reuses the run's saved session, or logs in itself when there is none,
  // so it also runs with --no-deps (no setup project). A fresh login here
  // would revoke the saved session's key for the specs that follow.
  test.use({ storageState: { cookies: [], origins: [] } });

  let session: StorageState;
  test.beforeAll(async ({ playwright }) => {
    session = await e2eSessionOrSkip(
      test,
      playwright,
      test.info().project.use.baseURL!
    );
  });

  test("logged-in user sees AAPL price rows and no Price/Search error", async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      storageState: session,
    });
    const page = await context.newPage();
    try {
      await page.goto("/data/prices?type=ticker&id=AAPL");

      await expect(page.locator("p.pro-lede")).toContainText("AAPL");
      // US-460: the price table only, not the events table.
      const priceRows = page
        .getByRole("table", { name: "Daily closes" })
        .getByRole("row")
        .filter({ has: page.getByRole("cell") });
      await expect(priceRows.first()).toBeVisible({ timeout: 15_000 });

      await expect(page.getByText(/UNIMPLEMENTED/)).toHaveCount(0);
      await expect(page.getByText(/Method not found/)).toHaveCount(0);
      await expect(page).toHaveURL(/\/data\/prices\?type=ticker&id=AAPL$/);
    } finally {
      await context.close();
    }
  });
});

test.describe("/data/prices", () => {
  // Uses the setup project's session; skips, naming the reason, when the
  // e2e API key is missing or rejected.
  test.beforeAll(async ({ playwright }) => {
    await e2eSessionOrSkip(test, playwright, test.info().project.use.baseURL!);
  });

  test("default landing renders the AAPL chart and price table", async ({
    page,
  }) => {
    await page.goto("/data/prices");

    // Default identifier is AAPL ticker (set in +page.server.ts after PR #110).
    await expect(
      page.getByRole("heading", { name: /Price History/i })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /Price Chart/ })
    ).toContainText("AAPL");

    // Chart is plotly-rendered; the container is populated client-side after
    // the dynamic import resolves. The svg.main-svg is plotly's root.
    await expect(page.locator(".price-chart svg.main-svg").first()).toBeVisible(
      { timeout: 15_000 }
    );

    // Table renders the price rows. AAPL has 10k+ daily bars; US-525
    // shows the latest 100 with a pager rather than every row, so confirm
    // 100 plus the pager (which only renders while rows remain) instead of
    // an exact count (the upstream price service can grow).
    const priceTable = page.getByRole("table", { name: "Daily closes" });
    await expect(priceTable.locator("tbody tr")).toHaveCount(100);
    await expect(
      page.getByRole("button", { name: "Show 100 more" })
    ).toBeVisible();

    // US-450: one close per day (GetPriceSeries), never a date twice.
    const dates = (
      await priceTable.locator("tbody tr td:first-child").allTextContents()
    ).map((d) => d.trim());
    const repeated = dates.filter((d, i) => dates.indexOf(d) !== i);
    expect(repeated, "dates listed more than once").toEqual([]);
  });

  test("US-450: the Price view switch goes to As traded and back, kept in the URL", async ({
    page,
  }) => {
    await page.goto("/data/prices?type=ticker&id=AAPL");

    const views = page.getByRole("group", { name: "Price view" });
    const adjusted = views.getByRole("link", { name: "Split-adjusted" });
    const asTraded = views.getByRole("link", { name: "As traded" });
    const asOf = page.locator("p.as-of");
    const tableTitle = page.getByRole("heading", { name: /Daily closes/ });
    const priceRows = page
      .getByRole("table", { name: "Daily closes" })
      .getByRole("row")
      .filter({ has: page.getByRole("cell") });

    await expect(asOf).toContainText("split-adjusted closes", {
      timeout: 15_000,
    });
    await expect(tableTitle).toContainText("Daily closes · split-adjusted");
    await expect(adjusted).toHaveAttribute("aria-current", "true");
    await expect(asTraded).not.toHaveAttribute("aria-current", "true");

    await asTraded.click();
    await expect(page).toHaveURL(
      /\/data\/prices\?type=ticker&id=AAPL&view=as-traded$/
    );
    await expect(asOf).toContainText("as-traded closes");
    await expect(tableTitle).toContainText("Daily closes · as traded");
    await expect(asTraded).toHaveAttribute("aria-current", "true");
    await expect(priceRows.first()).toBeVisible({ timeout: 15_000 });

    await page.reload();
    await expect(page).toHaveURL(/view=as-traded$/);
    await expect(asOf).toContainText("as-traded closes");
    await expect(asTraded).toHaveAttribute("aria-current", "true");

    await adjusted.click();
    await expect(page).toHaveURL(/\/data\/prices\?type=ticker&id=AAPL$/);
    await expect(asOf).toContainText("split-adjusted closes");
    await expect(tableTitle).toContainText("Daily closes · split-adjusted");
    await expect(adjusted).toHaveAttribute("aria-current", "true");
  });

  test("switching the identifier-type dropdown clears the input", async ({
    page,
  }) => {
    await page.goto("/data/prices");

    // Universe is streamed; the {#await} block can transiently render two
    // matching inputs while the promise settles. Wait for the network to
    // go idle so we operate on a stable DOM.
    await page.waitForLoadState("networkidle");

    const input = page.locator("input.cusip-input");

    // Default landing is AAPL → input is pre-populated.
    await expect(input).toHaveValue("AAPL");

    // Switching to CUSIP fires handleTypeChange which clears the input
    // and updates the placeholder. The dropdown values are now proto names
    // (IdentifierTypeName) since Phase 2 of #226 moved the controls into
    // the IdentifierFilter primitive — the URL convention is still
    // ?type=cusip, but the form's internal state speaks proto names.
    await page.locator("select.type-select").selectOption("CUSIP");
    await expect(input).toHaveValue("");
    // The per-type placeholder hint comes from ledger-models (US-207), so
    // don't pin its example: just require a 9-character CUSIP example.
    await expect(input).toHaveAttribute("placeholder", /^e\.g\. [0-9A-Z]{9}$/);
  });

  test("autocomplete suggests TSLA and selecting it navigates to /data/prices?id=TSLA (#239)", async ({
    page,
  }) => {
    // What this test exercises: the autocomplete dropdown surfaces a
    // matching ticker and clicking the suggestion navigates to that
    // ticker's prices URL. Chart rendering is covered by the AAPL
    // default-landing test above; deliberately NOT re-asserted here
    // because price-history availability is a seed-data concern, not
    // something the autocomplete-and-navigate flow controls.
    //
    // Pre-#239 this test asserted h3.chart-title + svg.main-svg + 100+
    // table rows on TSLA. The seed (correctly) has no TSLA prices, so
    // the page shows the empty-state ("No price history found for
    // TSLA") and the chart selectors don't match. Test drift, not a
    // product bug — the user-facing flow works as intended.
    await page.goto("/data/prices");
    await page.waitForLoadState("networkidle");

    const input = page.locator("input.cusip-input");
    await expect(input).toBeEnabled({ timeout: 15_000 });

    // Type to surface the suggestion. The autocomplete prefix-matches on
    // identifier, so TSL → TSLA.
    await input.click();
    await input.fill("TSL");

    const suggestion = page
      .locator("ul.suggestions li")
      .filter({ hasText: "TSLA" })
      .first();
    await expect(suggestion, "autocomplete surfaces TSLA").toBeVisible({
      timeout: 10_000,
    });
    await suggestion.click();

    // The select navigates via window.location.href; assert the new URL.
    await page.waitForURL(/\/data\/prices\?type=ticker&id=TSLA/, {
      timeout: 10_000,
    });

    // After navigation: input reflects the picked ticker, page renders
    // TSLA in the security description (whether or not a price chart
    // accompanies it). These assertions prove the autocomplete →
    // navigation → SSR-hydration round-trip without coupling to
    // price-data availability for TSLA.
    await expect(input, "input mirrors the picked ticker").toHaveValue("TSLA");
    await expect(
      page.locator("p.pro-lede"),
      "security description renders TSLA"
    ).toContainText("TSLA");
  });
});
