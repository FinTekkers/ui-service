/**
 * Regression for second-brain#227 (PositionSelect → IdentifierFilter).
 *
 * Two cases:
 *   1. CUSIP — ?identifier+identifierType=CUSIP loads into the form,
 *      Fetch round-trips the URL with portfolioId carried via inheritKeys
 *      (#220-style guard).
 *   2. EXCH_TICKER — same flow with identifierType=EXCH_TICKER.
 *
 * Pre-existing case removed: the "legacy ?cusip= bookmark migrates"
 * test covered the PR #134 deprecation shim that's been removed
 * post-#239 — see the chore: drop-deprecation-shims commit. The
 * "no legacy ?cusip= re-emitted" negative assertions on the canonical
 * cases are kept as harmless regression guards (still meaningful: the
 * form must not accidentally emit ?cusip= on its own).
 *
 * Why URL-load instead of dropdown-then-fill: testing via the dropdown
 * triggers IdentifierFilter's clearOnTypeChange handler, whose bind
 * propagation up through the component boundary races with subsequent
 * DOM operations under Playwright. The load-and-emit form covers the
 * acceptance criterion ("identifier-type-aware filter survives Fetch")
 * without that flakiness, and exercises the same code paths a real user
 * hits when they bookmark or share a positions URL.
 *
 * Identifier values are deliberately unlikely-to-match probes — this
 * spec asserts URL shape, not row contents.
 *
 * US-523: Fetch position sends the same request as before the regrouping,
 * with every toggle on (the fixture was recorded on unchanged main).
 */
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "fs";
import { portfolioIdFromRow } from "./fixtures/portfolio-row";

const PROBE_CUSIP = "ZZZZZZZZZ";
const PROBE_TICKER = "ZZTOP";

// M5 / #260: pre-M5 this helper looked specifically for
// 'Federal Reserve SOMA Holdings' (the deterministic seed name).
// Clean-slate migration regenerated the seed; helper now picks the
// first portfolio in the table. These tests only need a valid
// portfolioId as scope context — they don't assert SOMA-specific
// behaviour.
async function resolvePortfolioId(page: Page): Promise<string> {
  await page.goto("/data/portfolios");
  await expect(
    page.getByRole("heading", { level: 1, name: "Portfolios" })
  ).toBeVisible({
    timeout: 15_000,
  });
  const firstRow = page.locator("table tbody tr").first();
  await expect(firstRow, "at least one portfolio in seed").toBeVisible({
    timeout: 10_000,
  });
  // US-475: the name link opens /data/portfolios/<id>.
  return portfolioIdFromRow(firstRow);
}

test.describe("/data/positions IdentifierFilter (#227)", () => {
  test("CUSIP filter survives Fetch with portfolio scope", async ({ page }) => {
    const portfolioId = await resolvePortfolioId(page);

    await page.goto(
      `/data/positions?portfolioId=${portfolioId}` +
        `&identifier=${PROBE_CUSIP}&identifierType=CUSIP` +
        `&fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY`
    );
    const idInput = page.locator("#position-identifier-input");
    await expect(idInput).toBeVisible({ timeout: 10_000 });
    await expect(idInput, "CUSIP value loaded from URL").toHaveValue(
      PROBE_CUSIP
    );
    await expect(
      page.getByLabel("Identifier type"),
      "CUSIP type loaded from URL"
    ).toHaveValue("CUSIP");

    await page.getByRole("button", { name: "Fetch" }).click();
    await page.waitForURL(/\/data\/positions\?.*identifier=/, {
      timeout: 10_000,
    });

    const params = new URL(page.url()).searchParams;
    expect(params.get("identifier"), "identifier value").toBe(PROBE_CUSIP);
    expect(params.get("identifierType"), "identifierType pinned to CUSIP").toBe(
      "CUSIP"
    );
    expect(params.get("cusip"), "no legacy ?cusip= re-emitted").toBeNull();
    expect(params.get("portfolioId"), "#220 guard: portfolioId preserved").toBe(
      portfolioId
    );
  });

  test("EXCH_TICKER (Ticker) filter survives Fetch with portfolio scope", async ({
    page,
  }) => {
    const portfolioId = await resolvePortfolioId(page);

    await page.goto(
      `/data/positions?portfolioId=${portfolioId}` +
        `&identifier=${PROBE_TICKER}&identifierType=EXCH_TICKER` +
        `&fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY`
    );
    const idInput = page.locator("#position-identifier-input");
    await expect(idInput).toBeVisible({ timeout: 10_000 });
    await expect(idInput, "ticker value loaded from URL").toHaveValue(
      PROBE_TICKER
    );
    await expect(
      page.getByLabel("Identifier type"),
      "EXCH_TICKER type loaded from URL"
    ).toHaveValue("EXCH_TICKER");

    await page.getByRole("button", { name: "Fetch" }).click();
    await page.waitForURL(/\/data\/positions\?.*identifier=/, {
      timeout: 10_000,
    });

    const params = new URL(page.url()).searchParams;
    expect(params.get("identifier"), "identifier value").toBe(PROBE_TICKER);
    expect(
      params.get("identifierType"),
      "identifierType pinned to EXCH_TICKER"
    ).toBe("EXCH_TICKER");
    expect(params.get("cusip"), "no legacy ?cusip= re-emitted").toBeNull();
    expect(params.get("portfolioId"), "#220 guard: portfolioId preserved").toBe(
      portfolioId
    );
  });

  test("US-523: Fetch sends the recorded request with every toggle on", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const portfolioId = await resolvePortfolioId(page);
    const fixture = JSON.parse(
      readFileSync("tests/e2e/fixtures/positions-fetch-request.json", "utf8")
    );
    // The recording's starting point, with this run's portfolio. One field
    // and one measure come from the URL; the second of each is picked
    // below, through the dropdowns.
    const start = new URLSearchParams({
      portfolioId,
      fields: "SECURITY_DESCRIPTION",
      measures: "DIRECTED_QUANTITY",
      positionView: "DEFAULT_VIEW",
      positionType: "TRANSACTION",
      lookthrough: "1",
      combine: "1",
      view: "strategy",
    });
    await page.goto(`/data/positions?${start}`);
    const fetch = page.getByRole("button", { name: "Fetch position" });
    await expect(fetch).toBeVisible({ timeout: 15_000 });
    // Controls do nothing until the page hydrates (US-417).
    await page.waitForLoadState("networkidle");

    // Setting the date navigates at once, and Fetch drops ?view (only
    // lookthrough and combine are inherited), so the date and the
    // Strategy switch go first, before anything else is set.
    await page.getByLabel("Business date", { exact: true }).fill("2026-12-31");
    await page.keyboard.press("Tab");
    await page.waitForURL(/businessDate=2026-12-31/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Strategy" }).click();
    await page.waitForURL(/view=strategy/, { timeout: 15_000 });
    await expect(
      page.getByRole("checkbox", { name: "Look through ETFs" })
    ).toBeChecked();
    expect(
      new URL(page.url()).searchParams.get("combine"),
      "combine=1 survives the reloads (its box is display-only here)"
    ).toBe("1");

    await page.getByRole("checkbox", { name: "Hide zeros" }).check();
    await page.getByRole("checkbox", { name: "Price used" }).check();

    // The multiselects have no accessible name; the cell's heading scopes
    // the user-visible control and its options.
    const fieldsCell = page.locator(".filter-cell", {
      has: page.locator("h4", { hasText: /^Fields$/ }),
    });
    await fieldsCell.locator(".multiselect").click();
    await fieldsCell
      .locator("ul.options li", { hasText: "Product Type" })
      .click();
    await page.keyboard.press("Escape");
    const measuresCell = page.locator(".filter-cell", {
      has: page.locator("h4", { hasText: /^Measures$/ }),
    });
    await measuresCell.locator(".multiselect").click();
    await measuresCell
      .locator("ul.options li", { hasText: "Market Value" })
      .click();
    await page.keyboard.press("Escape");

    // The type first: switching it clears the value (#227).
    await page.getByLabel("Identifier type").selectOption("EXCH_TICKER");
    await page.getByPlaceholder("e.g. AAPL").fill("BBB");
    await page.getByPlaceholder("Enter Asset Class...").fill("Equity");

    await fetch.click();
    await page.waitForURL(/identifier=BBB/, { timeout: 15_000 });

    const params = new URL(page.url()).searchParams;
    expect(params.get("lookthrough"), "lookthrough survives Fetch").toBe("1");
    expect(params.get("combine"), "combine survives Fetch").toBe("1");
    const expected = { ...fixture.params, portfolioId };
    expect(new Set(params.keys())).toEqual(new Set(Object.keys(expected)));
    for (const [key, value] of Object.entries(expected)) {
      expect(params.get(key), `?${key}=`).toBe(value);
    }
  });
});
