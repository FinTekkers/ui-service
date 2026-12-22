/**
 * US-405 metric 2: the "Price used" control round-trips through the URL.
 * A reload of ?priceUsed=true shows it checked; unchecking it and fetching
 * drops priceUsed. The URL has no positionView, so the first load sends no
 * request, and the Fetch is scoped to a probe CUSIP: this spec asserts URL
 * shape only, not host data.
 *
 * Named portfolio-* so scripts/checks/e2e.sh's tests/e2e/portfolio*.spec.ts
 * glob runs it: the farm runs main's copy of that script.
 */
import { test, expect } from "@playwright/test";

const PROBE_CUSIP = "ZZZZZZZZZ";

test.describe("/data/positions Price used (US-405)", () => {
  test("?priceUsed=true reloads checked; unchecking and fetching drops it", async ({
    page,
  }) => {
    await page.goto(
      `/data/positions?priceUsed=true` +
        `&identifier=${PROBE_CUSIP}&identifierType=CUSIP` +
        `&fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY`
    );
    const toggle = page.getByLabel("Price used");
    await expect(toggle, "Price used loaded from the URL").toBeChecked({
      timeout: 15_000,
    });

    await toggle.uncheck();
    await page.getByRole("button", { name: "Fetch" }).click();
    await page.waitForURL((url) => url.searchParams.has("positionView"), {
      timeout: 30_000,
    });

    const params = new URL(page.url()).searchParams;
    expect(
      params.get("priceUsed"),
      "Price used off: not in the URL"
    ).toBeNull();
    expect(params.get("identifier")).toBe(PROBE_CUSIP);
  });
});
