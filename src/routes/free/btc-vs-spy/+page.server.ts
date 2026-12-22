import { loadFreeBtcVsSpy } from "$lib/server/free-btc-vs-spy";
import type { BtcVsSpyPageData } from "$lib/free/btcVsSpy";
import type { ByBasis } from "$lib/free/basis";

// US-373: BTCUSD's and SPY's series for /free/btc-vs-spy, aligned on the
// dates both have; the range and scale buttons compute from them in the
// browser. A server-held key, read at call time (never
// $env/static/private, which bakes it into the build), as
// /free/tech-vs-sp500 does, so logged-out visitors see it. No `locals`: it
// never uses a visitor's key. An unset key or a failed read makes the page
// unavailable; nothing falls back to a mock.
// US-396: from Security.GetPriceSeries, both bases, so the page's price /
// total-return toggle never reloads.
export async function load(): Promise<ByBasis<BtcVsSpyPageData>> {
  return loadFreeBtcVsSpy(process.env.FT_HOMEPAGE_API_KEY?.trim());
}
