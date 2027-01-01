/**
 * US-460 metric 5, on the host broker: /data/prices' events match the data.
 *
 * - 91282CMM0 (4.625% note, 15 Feb 2035) lists its 15 Aug 2025, 15 Feb 2026
 *   and 15 Aug 2026 coupons, from one valuation as of its oldest stored
 *   price. Skips when the price service holds none, or when the stored
 *   history starts after 15 Aug 2025 (no valuation from that far back).
 * - AAPL's dividend and split rows are the same dates and amounts as the
 *   ones in its price range on /data/securities/<uuid>: the two pages are
 *   compared, no values are hard-coded.
 *
 * Read only: page views and the price precondition, no writes.
 */
import { test, expect, type Page } from "@playwright/test";
import { priceServiceHasCusipPrices } from "./fixtures/data-preconditions";

const CUSIP = "91282CMM0";
// AAPL's security id in the ledger (US-418); tenant `test` keeps the live
// UUIDs (US-436).
const AAPL_ID = "832a616f-a9e8-5d4d-a33c-0d5e679a3834";

const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
const dateText = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
const trimZeros = (s: string) =>
  s.includes(".") ? s.replace(/0+$/, "").replace(/\.$/, "") : s;

test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

/** The full price span, oldest to newest. US-525: the table pages 100
 * rows, so the span comes from the chart's own price series (ascending),
 * which holds every close the loader returned. */
async function priceRange(page: Page): Promise<{ from: string; to: string }> {
  const dates = page
    .getByRole("table", { name: "Daily closes" })
    .locator("tbody tr td:first-child");
  await expect(dates.first()).toBeVisible({ timeout: 60_000 });
  await expect(async () => {
    const points = await page
      .getByTestId("prices-plot")
      .evaluate((el: any) => el.data?.[0]?.x?.length ?? 0);
    expect(points).toBeGreaterThan(0);
  }).toPass({ timeout: 60_000 });
  return page.getByTestId("prices-plot").evaluate((el: any) => {
    const x: string[] = el.data[0].x;
    return { from: x[0], to: x[x.length - 1] };
  });
}

/** The events table's rows, or [] once the page has settled without one;
 * fails on the error line. */
async function eventRows(page: Page, name: string): Promise<string[][]> {
  await page.waitForLoadState("networkidle", { timeout: 120_000 });
  await expect(page.getByText(/^Couldn't load /)).toHaveCount(0);
  const table = page.getByRole("table", { name });
  if ((await table.count()) === 0) return [];
  return table
    .locator("tbody tr")
    .evaluateAll((rows) =>
      rows.map((r) =>
        Array.from(r.querySelectorAll("td")).map(
          (td) => td.textContent?.trim() ?? ""
        )
      )
    );
}

test.describe("/data/prices events on the host (US-460 metric 5)", () => {
  test("91282CMM0 lists its Aug 2025, Feb 2026 and Aug 2026 coupons", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    test.skip(
      !(await priceServiceHasCusipPrices(CUSIP)),
      `the price service holds no stored price for ${CUSIP}`
    );
    await page.goto(`/data/prices?type=cusip&id=${CUSIP}`);
    const range = await priceRange(page);
    test.skip(
      range.from > "2025-08-15",
      `${CUSIP}'s stored prices start ${range.from}, after its 15 Aug 2025 coupon`
    );

    const rows = await eventRows(page, "Coupon payments");
    for (const iso of ["2025-08-15", "2026-02-15", "2026-08-15"]) {
      if (iso > range.to) continue;
      expect(
        rows.find((r) => r[0] === dateText(iso)),
        `a coupon row on ${iso}`
      ).toEqual([
        dateText(iso),
        "Coupon",
        expect.stringMatching(/ per \$100$/),
      ]);
    }
    await expect(
      page.getByText(/^Next coupon: \d{1,2} [A-Z][a-z]{2} \d{4}/)
    ).toBeVisible();
  });

  test("AAPL's dividends and splits match its /data/securities page", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const securityPage = await page.goto(`/data/securities/${AAPL_ID}`);
    test.skip(
      securityPage?.status() === 404,
      `no security ${AAPL_ID} (AAPL) in this tenant`
    );
    const section = page.getByTestId("corporate-actions");
    await expect(section).toBeVisible({ timeout: 60_000 });
    await expect(section.getByRole("alert")).toHaveCount(0);
    const read = (name: string) =>
      section
        .getByRole("table", { name, exact: true })
        .locator("tbody tr")
        .evaluateAll((rows) =>
          rows.map((r) =>
            Array.from(r.querySelectorAll("td"))
              .slice(0, 2)
              .map((td) => td.textContent?.trim() ?? "")
          )
        );
    const dividends =
      (await section.getByRole("table", { name: "Dividends" }).count()) > 0
        ? await read("Dividends")
        : [];
    const splits =
      (await section.getByRole("table", { name: "Splits" }).count()) > 0
        ? await read("Splits")
        : [];

    await page.goto("/data/prices?type=ticker&id=AAPL");
    const range = await priceRange(page);
    const inRange = ([date]: string[]) =>
      date >= range.from && date <= range.to;
    const expected = [
      ...dividends.filter(inRange).map(([date, amount]) => {
        const stored = amount.replace(/^[A-Z]{3} /, "");
        return [
          date,
          "Dividend",
          stored === "—" ? "—" : `$${trimZeros(stored)} per share`,
        ];
      }),
      ...splits.filter(inRange).map(([date, ratio]) => [date, "Split", ratio]),
    ]
      .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
      .map(([date, kind, amount]) => [dateText(date), kind, amount]);

    const rows = await eventRows(page, "Dividends and splits");
    const key = (r: string[]) => r.join("|");
    expect(rows.map(key).sort()).toEqual(expected.map(key).sort());
  });
});
