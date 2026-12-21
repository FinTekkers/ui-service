/**
 * US-396 metric 5: BTCUSD's price and total-return series from
 * Security.GetPriceSeries through the broker, on /free/btc-vs-spy's own
 * request path (fetchPriceSeries over fetchRange), with nothing mocked.
 * Bitcoin pays no dividends, so the two series must match point for point:
 * the same dates and the same values. The date range checked is logged.
 *
 * Run against the host broker, e.g.
 *   BROKER_HOST=127.0.0.1:8085 FT_E2E_API_KEY=… npx vitest run \
 *     --config vitest.integration.config.js src/tests/btc-price-series-e2e.test.ts
 * Skips without FT_E2E_API_KEY; a skip is not a pass.
 */
import { describe, expect, test } from "vitest";
import { BTC_TICKER, fetchRange } from "$lib/free/btcVsSpy";
import { fetchPriceSeries } from "$lib/server/price-series";

const API_KEY = process.env.FT_E2E_API_KEY;

describe.skipIf(!API_KEY)("US-396: BTCUSD price vs total return", () => {
  test("the two series match point for point", async () => {
    const range = fetchRange(new Date().toISOString().slice(0, 10));
    const { price, total } = await fetchPriceSeries(
      BTC_TICKER,
      API_KEY as string,
      range
    );
    expect(price.length).toBeGreaterThan(0);
    expect(total.map((p) => p.date)).toEqual(price.map((p) => p.date));
    expect(total.map((p) => p.close)).toEqual(price.map((p) => p.close));
    console.log(
      `US-396 metric 5: ${BTC_TICKER} ${price.length} points, ${
        price[0].date
      } to ${price[price.length - 1].date}, price = total return`
    );
  }, 120_000);
});
