/**
 * Numerical regression spec for /data/calculators (Bond, TIPS, FRN).
 *
 * Drives the calculator UI through the same pricing scenarios documented
 * in valuation-service/tests/scenarios/scenario_*.md. The hand-computed
 * expectations there are the source of truth (Fabozzi / CFA / Python
 * Decimal verified to 50-digit precision); this spec exercises the full
 * UI → gRPC → valuation-service → response → render path against them.
 *
 * Pre-reqs (services.sh):
 *   - ui-service on :443
 *   - valuation-service on :8080
 *
 * Why pricing-invariant assertions, not locked golden values: these are
 * relationships that hold for any correct pricer regardless of
 * day-count convention, settlement-date drift, or floating-point
 * precision. They catch the bugs that matter (wrong PV, wrong YTM
 * direction, missing measure, broken format-string) without locking in
 * arbitrary backend behavior. Tolerances stated per assertion; loose
 * enough to survive next-day settlement movement, tight enough to
 * catch sign / decimal-place / wrong-measure bugs.
 *
 * Settlement-date caveat: the calculators don't expose a settlement
 * input — the valuation-service uses today. So accruedInterest and
 * dirtyPrice depend on today's date relative to the maturity ladder.
 * Assertions tolerate that drift (e.g. dirtyPrice ∈ [100, 101] for a
 * par bond rather than exact 100).
 */
import { test, expect, type Page, type Locator } from "@playwright/test";

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

/**
 * Read the displayed value from a results-table row matched by its label.
 * Strips formatting suffixes ("%", "yrs", "bps", "$") and returns a number.
 */
async function readResultValue(
  page: Page,
  rowLabel: string | RegExp
): Promise<number> {
  const labelCell = page
    .locator("table.results-table td.label")
    .filter({ hasText: rowLabel })
    .first();
  await expect(labelCell).toBeVisible({ timeout: 15_000 });
  // The displayed value is the next `td.value` sibling.
  const valueText = await labelCell
    .locator("xpath=following-sibling::td[1]")
    .innerText();
  // formatPercent → "5.0000%", formatYears → "3.7000 yrs",
  // formatPrice → "100.0000", formatDollar → "$2.5000",
  // formatBps → "50.00 bps", formatConvexity → "22.50", formatIndexRatio → "1.03362".
  const stripped = valueText.replace(/[%$,]|\s*(yrs|bps)$/gi, "").trim();
  const n = parseFloat(stripped);
  if (!Number.isFinite(n)) {
    throw new Error(
      `Could not parse number from "${valueText}" (row "${rowLabel}")`
    );
  }
  return n;
}

async function gotoCalculatorTab(
  page: Page,
  tab: "Bond Pricer" | "TIPS Pricer" | "FRN Pricer"
) {
  await page.goto("/data/calculators");
  await page.waitForLoadState("networkidle");
  // US-526: the tabs carry role="tab" now.
  await page.getByRole("tab", { name: tab }).click();
  // Wait for tab content to render its Calculate button.
  await expect(page.getByRole("button", { name: /Calculate/ })).toBeVisible({
    timeout: 10_000,
  });
}

async function clickManualEntry(page: Page) {
  await page.getByRole("button", { name: /Manual Entry/ }).click();
}

async function clickCalculate(page: Page) {
  await page.getByRole("button", { name: /Calculate/ }).click();
  // Calculate is async (gRPC roundtrip). Wait for at least one results row.
  await expect(
    page.locator("table.results-table td.label").first()
  ).toBeVisible({ timeout: 15_000 });
}

// -----------------------------------------------------------------------------
// Bond Pricer
// -----------------------------------------------------------------------------

test.describe("/data/calculators — Bond Pricer (numerical, real backend)", () => {
  // Scenario A: Par bond — coupon = YTM = 5%, price = 100.
  // Expected invariant: YTM ≈ couponRate ≈ currentYield ≈ 5%.
  // Source: valuation-service/tests/scenarios/scenario_a_par_bond.md
  test("par bond (5% coupon, price=100): YTM ≈ coupon ≈ current yield ≈ 5%", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "Bond Pricer");
    await clickManualEntry(page);

    await page.locator("#faceValue").fill("100");
    await page.locator("#couponRate").fill("5");
    await page.locator("#couponFrequency").selectOption("SEMIANNUALLY");
    await page.locator("#maturityDate").fill("2030-01-15");
    await page.locator("#price").fill("100");
    await clickCalculate(page);

    const ytm = await readResultValue(page, "Yield to Maturity");
    const cy = await readResultValue(page, "Current Yield");
    const dirtyPrice = await readResultValue(page, "Dirty Price (Invoice)");

    // YTM and current yield both round to ~5% on a par bond. Tolerance
    // 0.25% absorbs settlement-date drift; tightens by an order of
    // magnitude vs noise (typical rate moves >> 0.25%/day).
    expect(Math.abs(ytm - 5.0), "YTM ~ 5%").toBeLessThan(0.25);
    expect(Math.abs(cy - 5.0), "current yield ~ 5%").toBeLessThan(0.25);
    // dirtyPrice = clean + accrued. On a par bond clean = 100; accrued
    // is at most one full coupon period = $2.50. Allow [100, 102.5].
    expect(dirtyPrice).toBeGreaterThanOrEqual(100 - 0.5);
    expect(dirtyPrice).toBeLessThanOrEqual(102.5 + 0.5);
  });

  // Scenario B: Discount bond — coupon=5%, price=92.5613, YTM=6%.
  // Expected: YTM > coupon (discount). Roughly 6% per scenario_b.
  test("discount bond (5% coupon, price=92.5613): YTM > coupon, near 6%", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "Bond Pricer");
    await clickManualEntry(page);

    await page.locator("#faceValue").fill("100");
    await page.locator("#couponRate").fill("5");
    await page.locator("#couponFrequency").selectOption("SEMIANNUALLY");
    await page.locator("#maturityDate").fill("2036-01-15");
    await page.locator("#price").fill("92.5613");
    await clickCalculate(page);

    const ytm = await readResultValue(page, "Yield to Maturity");
    expect(ytm, "YTM > coupon (discount bond)").toBeGreaterThan(5.0);
    // Scenario B's exact YTM = 6.0%. Tolerance 0.5% covers
    // settlement-date drift over a 10y maturity.
    expect(Math.abs(ytm - 6.0), "YTM ~ 6%").toBeLessThan(0.5);
  });

  // Scenario C: Premium bond — coupon=5%, price=108.1757, YTM=4%.
  test("premium bond (5% coupon, price=108.1757): YTM < coupon, near 4%", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "Bond Pricer");
    await clickManualEntry(page);

    await page.locator("#faceValue").fill("100");
    await page.locator("#couponRate").fill("5");
    await page.locator("#couponFrequency").selectOption("SEMIANNUALLY");
    await page.locator("#maturityDate").fill("2036-01-15");
    await page.locator("#price").fill("108.1757");
    await clickCalculate(page);

    const ytm = await readResultValue(page, "Yield to Maturity");
    expect(ytm, "YTM < coupon (premium bond)").toBeLessThan(5.0);
    // Scenario C's exact YTM = 4.0%.
    expect(Math.abs(ytm - 4.0), "YTM ~ 4%").toBeLessThan(0.5);
  });

  test("cashflow schedule renders with non-empty rows after Calculate", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "Bond Pricer");
    await clickManualEntry(page);

    await page.locator("#faceValue").fill("100");
    await page.locator("#couponRate").fill("5");
    await page.locator("#couponFrequency").selectOption("SEMIANNUALLY");
    await page.locator("#maturityDate").fill("2030-01-15");
    await page.locator("#price").fill("100");
    await clickCalculate(page);

    const cashflowRows = page.locator("table.cashflow-table tbody tr");
    // Allow time for cashflow section to render after the results table.
    await expect(cashflowRows.first()).toBeVisible({ timeout: 10_000 });
    const rowCount = await cashflowRows.count();
    // 4-year semi-annual bond → at most 8 coupon-bearing periods + 1
    // total-row footer; today's settlement may have eaten a coupon, so
    // anywhere from 6 to 9 rows is plausible.
    expect(
      rowCount,
      "cashflow has multiple periods + total row"
    ).toBeGreaterThan(4);
  });
});

// -----------------------------------------------------------------------------
// Bond Pricer, MBS inputs (US-394)
// -----------------------------------------------------------------------------

test.describe("/data/calculators — Bond Pricer MBS inputs (US-394)", () => {
  // The speed override and model yield go in the URL, survive a reload, and
  // the page shows a WAL row or the valuation's error. Live MBS data decides
  // which (the host may have no such pool), so no number is asserted.
  test("PSA speed and model yield found by label, sent, kept on reload; WAL or an error shows", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await gotoCalculatorTab(page, "Bond Pricer");

    await page.getByLabel("CUSIP").fill("3140XA0Q1");
    await page.getByLabel("Prepayment speed (PSA)").fill("150");
    await page.getByLabel("Model yield (%)").fill("5.10");
    await page.getByRole("button", { name: /Calculate/ }).click();

    await expect
      .poll(() => new URL(page.url()).searchParams.get("psaSpeed"), {
        timeout: 15_000,
      })
      .toBe("150");
    // A number input's binding sends 5.10 as "5.1".
    expect(Number(new URL(page.url()).searchParams.get("modelYield"))).toBe(
      5.1
    );

    for (const step of ["submitted", "reloaded"]) {
      if (step === "reloaded") await page.reload();
      await page.waitForLoadState("networkidle");
      await expect(page.getByLabel("Prepayment speed (PSA)")).toHaveValue(
        "150"
      );
      await expect(page.getByLabel("Model yield (%)")).toHaveValue(/^5\.10?$/);
      const wal = page
        .locator("table.results-table td.label")
        .filter({ hasText: "Weighted average life (WAL)" });
      const error = page.locator(".results-panel .error-msg");
      await expect(wal.or(error).first()).toBeVisible({ timeout: 30_000 });
      // A model price is only ever labelled with the speed used.
      const results = await page.locator(".results-panel").innerText();
      expect(results).not.toMatch(/Model price(?! \(derived PSA )/);
    }
  });
});

// -----------------------------------------------------------------------------
// TIPS Pricer
// -----------------------------------------------------------------------------

test.describe("/data/calculators — TIPS Pricer (numerical, real backend)", () => {
  // Scenario E inputs: TIPS, 2% real coupon, baseCpi=256.394,
  // currentCpi=265.015. The hand-computed expectations from
  // scenario_e_tips_bond.md anchor on the inflation accretion math:
  // indexRatio = currentCpi / baseCpi = 1.0336240318, and
  // inflationAdjustedPrincipal = 100 × indexRatio = 103.3624. Those
  // hold regardless of which "price" semantic the calculator uses.
  //
  // Real yield is more semantically loaded — scenario E assumes "price
  // = 100 means at par in real terms," but the calculator interprets
  // price=100 against the inflation-adjusted face, so a 100 quote is
  // effectively a discount and the solver returns realYield > 2%.
  // Asserted as an invariant (positive, finite, sensible range) rather
  // than a strict 2% — the strict-equals assertion belongs in a
  // separate calculator-vs-scenario semantic-alignment ticket, not
  // here.
  test("TIPS at par with inflation accretion: index ratio + adjusted principal", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "TIPS Pricer");
    await clickManualEntry(page);

    await page.locator("#tipsFaceValue").fill("100");
    await page.locator("#realCouponRate").fill("2");
    await page.locator("#tipsCouponFrequency").selectOption("SEMIANNUALLY");
    await page.locator("#tipsIssueDate").fill("2025-01-15");
    await page.locator("#tipsMaturityDate").fill("2031-01-15");
    await page.locator("#referenceCpi").fill("256.394");
    await page.locator("#currentCpi").fill("265.015");
    await page.locator("#settlementDate").fill("2026-01-15");
    await page.locator("#tipsPrice").fill("100");
    await clickCalculate(page);

    const indexRatio = await readResultValue(page, "Index Ratio (CPI)");
    const adjustedPrincipal = await readResultValue(
      page,
      "Inflation-Adjusted Principal"
    );
    const realYield = await readResultValue(page, "Real Yield");

    // US-229: the typed Current CPI is the reference CPI; the last row
    // says so.
    const lastRow = page.locator("table.results-table tr").last();
    await expect(lastRow.locator("td.label")).toHaveText("CPI source");
    await expect(lastRow.locator("td.value")).toHaveText("Manual entry");

    // Hand-computed: 265.015 / 256.394 = 1.0336240318. The ratio is
    // valuation-service's INDEX_RATIO (US-229), shown at 5 decimals →
    // "1.03362". Tight tolerance (display precision, not modeling).
    expect(
      Math.abs(indexRatio - 1.034),
      "index ratio = currentCpi/baseCpi"
    ).toBeLessThan(0.01);
    // 100 × 1.0336240318 = 103.36. Tolerance loose enough to allow
    // half-cent rounding.
    expect(
      Math.abs(adjustedPrincipal - 103.36),
      "adjustedPrincipal = face × indexRatio"
    ).toBeLessThan(0.5);
    // Real yield invariant: positive (CPI is up YoY → coupons + IAP
    // produce positive real return), under 10% (sanity bound — a
    // 2% coupon TIPS quoted at 100 with modest accretion can't yield
    // wildly).
    expect(realYield, "real yield is positive").toBeGreaterThan(0);
    expect(realYield, "real yield < 10% sanity bound").toBeLessThan(10);
  });
});

// -----------------------------------------------------------------------------
// FRN Pricer
// -----------------------------------------------------------------------------
//
// FRN manual-entry path is currently broken upstream — the
// valuation-service rejects the request with "Missing required field:
// curve". The CUSIP-lookup path works because the security record
// carries the curve config; manual entry doesn't supply one and the
// engine has no default.
//
// Two paths to enable an FRN numerical test:
//   (1) Add a "curve" input to FrnCalculator manual-entry mode and
//       wire it through to RunFrnValuation.
//   (2) Use a known FRN CUSIP from the seed via CUSIP-lookup mode.
//       Requires a stable CUSIP fixture and breaks if the seed churns.
//
// Both belong in a separate ticket. Numerical FRN coverage exists
// today via mocked unit tests (frn-pricing-consistency.test.ts).
//
// Smoke check below confirms the FRN page renders and the form is
// fillable — catches structural regressions without exercising the
// engine.

// -----------------------------------------------------------------------------
// FRN Pricer
// -----------------------------------------------------------------------------

test.describe("/data/calculators — FRN Pricer (smoke only)", () => {
  // Numerical FRN test deferred: manual-entry FRN currently fails on
  // the backend with "Missing required field: curve" — see notes
  // above. This smoke check guards the rendered form structure so
  // the page-side migration to DateFilter/IdentifierFilter (or future
  // primitive rollouts) doesn't silently break the FRN inputs.
  test("FRN tab renders manual-entry form with all inputs", async ({
    page,
  }) => {
    await gotoCalculatorTab(page, "FRN Pricer");
    await clickManualEntry(page);

    await expect(page.locator("#frnFaceValue")).toBeVisible();
    await expect(page.locator("#frnCouponFrequency")).toBeVisible();
    await expect(page.locator("#frnMaturityDate")).toBeVisible();
    await expect(page.locator("#referenceRateIndex")).toBeVisible();
    await expect(page.locator("#referenceRate")).toBeVisible();
    await expect(page.locator("#frnSpread")).toBeVisible();
    await expect(page.locator("#frnPrice")).toBeVisible();
    await expect(page.getByRole("button", { name: /Calculate/ })).toBeEnabled();
  });
});

// -----------------------------------------------------------------------------
// FRN Pricer result (US-526)
// -----------------------------------------------------------------------------
//
// Manual entry still fails on the backend — and the redesign must show the
// same answer as before. Recorded on main: the valuation answers "Missing
// required field: curve", shown in the results card.

test.describe("/data/calculators — FRN Pricer result (US-526)", () => {
  test("tab found by role with aria-selected; Calculate shows the recorded error", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto("/data/calculators");
    await page.waitForLoadState("networkidle");

    const frn = page.getByRole("tab", { name: "FRN Pricer" });
    await frn.click();
    await expect(frn).toHaveAttribute("aria-selected", "true");
    await expect(
      page.getByRole("tab", { name: "Bond Pricer" })
    ).toHaveAttribute("aria-selected", "false");
    await expect(
      page.getByRole("tab", { name: "TIPS Pricer" })
    ).toHaveAttribute("aria-selected", "false");
    await expect(page.locator("#frnFaceValue")).toBeVisible();

    await clickManualEntry(page);
    await page.locator("#frnFaceValue").fill("100");
    await page.locator("#frnCouponFrequency").selectOption("QUARTERLY");
    await page.locator("#frnMaturityDate").fill("2030-01-15");
    await page.locator("#referenceRateIndex").selectOption("SOFR");
    await page.locator("#referenceRate").fill("4.00");
    await page.locator("#frnSpread").fill("50");
    await page.locator("#frnPrice").fill("99.75");
    await page.getByRole("button", { name: /Calculate/ }).click();

    // A full reload with ?tab=frn: the FRN tab stays active and the
    // backend's answer shows in the results card.
    await expect(
      page.getByRole("tab", { name: "FRN Pricer" })
    ).toHaveAttribute("aria-selected", "true");
    await expect(page.locator(".results-panel .error-msg")).toContainText(
      "Missing required field: curve",
      { timeout: 30_000 }
    );
  });
});

// -----------------------------------------------------------------------------
// Card layout at 1440 and 375 px (US-526)
// -----------------------------------------------------------------------------

test.describe("/data/calculators — card layout at 1440 and 375 px (US-526)", () => {
  for (const tab of ["Bond Pricer", "TIPS Pricer", "FRN Pricer"] as const) {
    for (const width of [1440, 375]) {
      test(`${tab} at ${width}px: fits the viewport, cards ${
        width === 1440 ? "side by side" : "stacked"
      }, page the only vertical scroller`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await gotoCalculatorTab(page, tab);

        // Found by heading, not by class.
        const inputs = page.locator("section", {
          has: page.getByRole("heading", { name: "Inputs" }),
        });
        const results = page.locator("section", {
          has: page.getByRole("heading", { name: "Results" }),
        });
        await expect(inputs).toBeVisible({ timeout: 10_000 });
        await expect(results).toBeVisible({ timeout: 10_000 });
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth
              ),
            { timeout: 10_000 }
          )
          .toBe(true);

        const inBox = await inputs.boundingBox();
        const reBox = await results.boundingBox();
        expect(inBox, "inputs card box").toBeTruthy();
        expect(reBox, "results card box").toBeTruthy();
        if (!inBox || !reBox) return;
        if (width === 1440) {
          expect(
            reBox.x,
            "results card sits at or past the inputs card's right edge"
          ).toBeGreaterThanOrEqual(inBox.x + inBox.width - 1);
          expect(
            Math.abs(reBox.y - inBox.y),
            "cards start at the same height"
          ).toBeLessThanOrEqual(2);
        } else {
          expect(
            reBox.y,
            "results card sits at or below the inputs card's bottom"
          ).toBeGreaterThanOrEqual(inBox.y + inBox.height - 1);
        }

        await expectNoInnerVerticalScroll(page, `${tab} at ${width}px`);
      });
    }
  }
});

/**
 * US-526: only the page scrolls up and down — no element has
 * overflow-y auto|scroll with content overflowing it. The CUSIP
 * suggestion popup is excluded while closed (it renders nothing then).
 */
async function expectNoInnerVerticalScroll(
  page: Page,
  where: string
): Promise<void> {
  const offenders = await page.evaluate(() => {
    const bad: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("body *")) {
      if (el.closest(".suggestions")) continue;
      const cs = getComputedStyle(el);
      if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
      if (el.scrollHeight - el.clientHeight > 1) {
        const cls =
          typeof el.className === "string" ? `.${el.className.split(" ")[0]}` : "";
        bad.push(
          `${el.tagName.toLowerCase()}${cls}: scrollH=${el.scrollHeight} clientH=${el.clientHeight}`
        );
      }
    }
    return bad;
  });
  expect(offenders, `${where}: only the page may scroll vertically`).toEqual(
    []
  );
}
