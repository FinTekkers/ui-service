import { loadFreeSigma } from "$lib/server/free-sigma";
import { loadFreeChop, memoCloses } from "$lib/server/free-chop";
import { fetchClosesByTicker } from "$lib/server/closes";
import type { SigmaPageData } from "$lib/free/sigma";
import type { ChopSection } from "$lib/free/chop";

// US-341: SPY's and TQQQ's stored closes for /free/sigma-moves, with each
// day's σ move computed on the server. A server-held key, read at call time
// (never $env/static/private, which bakes it into the build), as
// /free/tech-vs-sp500 does, so logged-out visitors see it. No `locals`: it
// never uses a visitor's key. An unset key or a failed read makes a fund
// unavailable; nothing falls back to a mock.
// US-367: the chop panel uses the same SPY closes. Both loads share one
// per-request memo, so SPY is read once; each fails on its own.
export async function load(): Promise<SigmaPageData & { chop: ChopSection }> {
  const apiKey = process.env.FT_HOMEPAGE_API_KEY?.trim();
  const fetchCloses = memoCloses(fetchClosesByTicker);
  const [sigma, chop] = await Promise.all([
    loadFreeSigma(apiKey, fetchCloses),
    loadFreeChop(apiKey, fetchCloses),
  ]);
  return { ...sigma, chop };
}
