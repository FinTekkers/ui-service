/**
 * US-507 metric 5: the SOMA book yield reads live after the deploy.
 * Read-only and signed out, against our own site only (PLAYWRIGHT_BASE_URL):
 * it opens the page at three weeks and checks the Fed's headline against
 * the owner's figures, and the government line for November 2026. A miss
 * over 0.03 points goes back to the owner; no figure is tuned to fit.
 */
import { expect, test, type Page } from "@playwright/test";

const REGION = "The Fed's book yield and the Treasury's marketable rate";

/** The Fed's headline figure (%), with the card settled. */
async function fedHeadline(page: Page, asOf: string): Promise<number> {
  await page.goto(`/free/soma-coupon?asOf=${asOf}`);
  const section = page.getByRole("region", { name: REGION });
  await expect(section.getByTestId("coupon-plot")).toBeVisible({
    timeout: 60_000,
  });
  const text = await section.locator(".headline .figure").first().textContent();
  return Number((text ?? "").replace("%", ""));
}

test("the Fed's headline is within 0.03 points at the three owner dates", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const [asOf, expected] of [
    ["2026-12-23", 2.93],
    ["2024-12-25", 2.19],
    ["2022-03-30", 1.25],
  ] as const) {
    expect(
      Math.abs((await fedHeadline(page, asOf)) - expected),
      `Fed book yield at ${asOf}`
    ).toBeLessThan(0.03);
  }
});

test("the government line reads 3.63% for November 2026", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/free/soma-coupon?asOf=2026-12-23");
  const section = page.getByRole("region", { name: REGION });
  await expect(section.getByTestId("coupon-plot")).toBeVisible({
    timeout: 60_000,
  });
  const marketable = (await section
    .locator(".js-plotly-plot")
    .evaluate(
      (el: any) =>
        (el.data as any[]).find(
          (t) => t.name === "Treasury marketable debt"
        ) as { x: string[]; y: number[] }
    )) as { x: string[]; y: number[] };
  const at = marketable.x.indexOf("2026-11-30");
  expect(at).toBeGreaterThanOrEqual(0);
  expect(marketable.y[at]).toBeCloseTo(3.63, 2);
  // The government headline shows the latest marketable month's value.
  const figures = section.locator(".headline .figure");
  const gov = Number(
    ((await figures.nth(1).textContent()) ?? "").replace("%", "")
  );
  expect(gov).toBeCloseTo(
    marketable.y[marketable.y.length - 1],
    2
  );
});
