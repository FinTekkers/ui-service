import { loadFreeSigma } from "$lib/server/free-sigma";
import { loadFreeChop } from "$lib/server/free-chop";
import { fetchPriceSeries, memoPriceSeries } from "$lib/server/price-series";
import type { SigmaPageData } from "$lib/free/sigma";
import type { ChopSection } from "$lib/free/chop";
import type { ByBasis } from "$lib/free/basis";

// US-341: SPY's and TQQQ's series for /free/sigma-moves, with each day's σ
// move computed on the server. A server-held key, read at call time
// (never $env/static/private, which bakes it into the build), as
// /free/tech-vs-sp500 does, so logged-out visitors see it. No `locals`: it
// never uses a visitor's key. An unset key or a failed read makes a fund
// unavailable; nothing falls back to a mock.
// US-367: the chop panel uses the same SPY series. Both loads share one
// per-request memo, so SPY is read once; each fails on its own.
// US-396: from Security.GetPriceSeries, both bases, so the page's price /
// total-return toggle never reloads.
export async function load(): Promise<
  SigmaPageData & { chop: ByBasis<ChopSection> }
> {
  const apiKey = process.env.FT_HOMEPAGE_API_KEY?.trim();
  const fetchSeries = memoPriceSeries(fetchPriceSeries);
  const [sigma, chop] = await Promise.all([
    loadFreeSigma(apiKey, fetchSeries),
    loadFreeChop(apiKey, fetchSeries),
  ]);
  return { ...sigma, chop };
}
