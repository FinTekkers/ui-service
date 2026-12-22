/**
 * US-418 host probe, read only: AAPL's dividends and splits from
 * Security.SearchCorporateActions through the broker, on the security
 * page's own reader (fetchCorporateActions, every page), with nothing
 * mocked. Confirms the broker routes the RPC and logs whether the
 * 2020-08-31 4-for-1 split is stored (metric 1's data), and what the
 * page's sections would show for AAPL.
 *
 * Run against the host broker, e.g.
 *   BROKER_HOST=127.0.0.1:8085 FT_E2E_API_KEY=… npx vitest run \
 *     --config vitest.integration.config.js src/tests/corporate-actions-e2e.test.ts
 * Skips without FT_E2E_API_KEY; a skip is not a pass.
 */
import { describe, expect, test } from "vitest";
import { securityIdByTicker } from "$lib/server/closes";
import { fetchCorporateActions } from "$lib/server/corporate-actions";
import { securityExtras } from "$lib/server/security-extras";
import { splitRatio } from "$lib/securityExtras";

const API_KEY = process.env.FT_E2E_API_KEY;

describe.skipIf(!API_KEY)("US-418: AAPL corporate actions", () => {
  test("the broker serves AAPL's 2020-08-31 4-for-1 split", async () => {
    const id = await securityIdByTicker("AAPL", API_KEY as string);
    expect(id).toBeTruthy();
    const { dividends, splits } = await fetchCorporateActions(
      id as string,
      API_KEY as string
    );
    console.log(
      `US-418 probe: AAPL ${id} ${dividends.length} dividends, ${
        splits.length
      } splits: ${splits
        .map((s) => `${s.exDate} ${splitRatio(s)}`)
        .join(", ")}; newest dividend ${JSON.stringify(dividends[0])}`
    );
    expect(
      splits.map((s) => [s.exDate, splitRatio(s)]),
      "AAPL's 2020-08-31 4-for-1 split is not stored on the host"
    ).toContainEqual(["2020-08-31", "4-for-1"]);
  }, 120_000);

  test("AAPL's page sections: corporate actions and price history load", async () => {
    const id = await securityIdByTicker("AAPL", API_KEY as string);
    const extras = await securityExtras(
      {
        uuidStr: id as string,
        productType: "COMMON_STOCK",
        identifier: "AAPL",
      },
      API_KEY as string
    );
    const ph = extras.priceHistory;
    console.log(
      `US-418 probe: AAPL corporate actions ${
        extras.corporateActions?.status
      }, price history ${ph?.status ?? "absent"}${
        ph?.status === "ok"
          ? ` (${ph.data.length} points, ${ph.data[0].date} to ${
              ph.data[ph.data.length - 1].date
            })`
          : ""
      }`
    );
    expect(extras.corporateActions?.status).toBe("ok");
    expect(ph?.status).toBe("ok");
  }, 120_000);
});
