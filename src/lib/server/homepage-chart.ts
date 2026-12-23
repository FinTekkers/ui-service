/**
 * US-250: the homepage's "Live from the price service" chart data.
 *
 * AAPL's daily closes, oldest first. The caller passes the server-held
 * homepage key (FT_HOMEPAGE_API_KEY), never the visitor's. Lives under
 * src/lib/server/ so SvelteKit refuses any client import of it. Errors
 * propagate; the homepage loader catches them.
 * US-450: the split-adjusted (PRICE_RETURN) series from GetPriceSeries,
 * one close per day, through fetchCloseSeries ($lib/server/price-series).
 * No switch, and never a fallback to the stored Price.Search rows.
 */
import { securityIdByTicker } from "$lib/server/closes";
import {
  fetchCloseSeries,
  getPriceSeries,
  type Close,
  type GetPriceSeries,
} from "$lib/server/price-series";

export type { Close } from "$lib/server/price-series";

export const HOMEPAGE_TICKER = "AAPL";

export async function fetchAaplCloses(
  apiKey: string,
  call: GetPriceSeries = getPriceSeries
): Promise<Close[]> {
  const securityId = await securityIdByTicker(HOMEPAGE_TICKER, apiKey);
  if (!securityId) return [];
  return fetchCloseSeries(
    securityId,
    "split-adjusted",
    apiKey,
    undefined,
    call
  );
}
