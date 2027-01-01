/**
 * M6 #263 bug 3: /data/securities used to display 'BILL' / 'NOTE' / 'BOND'
 * in the Product Type column for any bond-shape leaf — the BondSecurity
 * wrapper override re-derived a coarse label from tenor and discarded
 * the proto's canonical leaf name. Data-sourcing-dev confirmed zero
 * securities on the wire have product_type=BOND; any 'BOND' visible in
 * the UI was therefore a phantom from the wrapper.
 *
 * Post-fix the grid must show the canonical leaf names — TBILL,
 * TREASURY_NOTE, TREASURY_BOND, TIPS, TREASURY_FRN (the on-the-run
 * cycle), plus the indexes / cash leaves that round through Security.
 *
 * US-524: the Product Type column shows ledger-models' friendly labels
 * ("Treasury Bill", not TBILL), so the leaf check matches labels. The
 * phantom whole-cell strings stay forbidden as before.
 */
import { test, expect } from "@playwright/test";

// Coarse override strings that should NEVER appear in the Product Type
// column post-fix (they are not in ProductTypeProto and the wire never
// carries them).
const FORBIDDEN_OVERRIDE_LABELS = ["BILL", "NOTE", "BOND"];

// Canonical leaf labels we expect to see at least one of in a seeded
// dev DB — keep generous (any single one passes).
const EXPECTED_LEAF_RE =
  /^(Treasury Bill|Treasury Note|Treasury Bond|Treasury STRIPS|Treasury Floating Rate Note|TIPS|Sovereign Bond \(non-US\)|Corporate Bond|Municipal Bond|Money Market Fund|Equity Index|Bond Index|Commodity Index|CPI Series|SOFR Series|VIX \(volatility\)|CASH|EQUITY|UNKNOWN_PRODUCT_TYPE)$/;

test.describe("/data/securities Product Type column (#263 bug 3)", () => {
  test("Product Type cells never show the wrapper-override labels BILL/NOTE/BOND", async ({
    page,
  }) => {
    test.setTimeout(90_000); // expanding every "Show 100 more" page needs the headroom
    // US-225: issuer-filtered, not the full ~15 s per-issuer fanout. The
    // phantom labels came from the bond wrapper, and US Government rows
    // are all bond leaves, so this sample still exercises it.
    await page.goto("/data/securities?issuerName=US%20Government");
    await expect(
      page.getByRole("heading", { level: 1, name: "Securities" })
    ).toBeVisible({
      timeout: 15_000,
    });

    const dataRows = page.locator("table tbody tr");
    await expect(dataRows.first()).toBeVisible({ timeout: 15_000 });

    // US-524: the list shows 100 rows at a time; expand it fully so the
    // phantom check covers every row, as before.
    const more = page.getByRole("button", { name: "Show 100 more" });
    for (let i = 0; i < 40 && (await more.count()) > 0; i++) {
      const before = await dataRows.count();
      await more.click();
      await expect
        .poll(async () => dataRows.count(), { timeout: 10_000 })
        .toBeGreaterThan(before);
    }

    const headerLabels = await page.locator("thead th").allTextContents();
    const cleanLabels = headerLabels.map((s) =>
      s
        .trim()
        .replace(/[▲▼↕↑↓]\s*$/, "")
        .trim()
    );
    const productTypeColIndex = cleanLabels.findIndex(
      (l) => l === "Product type"
    );
    expect(
      productTypeColIndex,
      "Product type column present"
    ).toBeGreaterThanOrEqual(0);

    const count = await dataRows.count();
    expect(count, "seed has at least one security").toBeGreaterThan(0);

    // Batched extract: pull every Product Type cell in one call. With
    // ~2.6k rows of seed data, per-row textContent overflows the
    // default 30s test timeout — this single CSS-driven evaluate stays
    // well under a second.
    const productTypeTexts: string[] = await page.$$eval(
      // nth-child is 1-indexed; productTypeColIndex is the position
      // of 'Product type' in the <thead><tr>, and the <tbody><tr> has
      // the same column ordering, so add 1 to convert the 0-based JS
      // index to 1-based CSS.
      `table tbody tr td:nth-child(${productTypeColIndex + 1})`,
      (cells) => cells.map((c) => (c.textContent ?? "").trim())
    );
    const productTypes = new Set(
      productTypeTexts.filter((t) => t && t !== "-")
    );

    for (const forbidden of FORBIDDEN_OVERRIDE_LABELS) {
      expect(
        productTypes.has(forbidden),
        `phantom override label '${forbidden}' must not appear post-fix`
      ).toBe(false);
    }

    // At least one row's product type must be a canonical leaf — if
    // everything is a dash, something else is broken.
    const anyLeaf = [...productTypes].some((p) => EXPECTED_LEAF_RE.test(p));
    expect(
      anyLeaf,
      `at least one row has a canonical leaf product type (saw: ${[
        ...productTypes,
      ].join(", ")})`
    ).toBe(true);
  });
});
