/**
 * US-367: the chop panel's server load for /free/sigma-moves. SPY's daily
 * series, the same read the sigma chart uses (US-396: the route shares one
 * GetPriceSeries read through memoPriceSeries), turned into per-week
 * [date, count, flag, return] values ($lib/free/chop), once per basis. The
 * browser gets those weeks and the latest fall from the high, never the
 * series.
 *
 * Nothing here throws: an unset key, a failed read, no series, or too few
 * weeks make the panel (or that basis) unavailable with the reason, worded
 * as the sigma chart's. Nothing is filled or defaulted, and one basis
 * never stands in for the other.
 */
import {
  CHOP_WINDOW,
  chopWeeks,
  drawdownNow,
  type ChopSection,
} from "$lib/free/chop";
import type { Close } from "$lib/free/sigma";
import type { ByBasis } from "$lib/free/basis";
import {
  fetchPriceSeries,
  type FetchPriceSeries,
} from "$lib/server/price-series";

const TICKER = "SPY";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function section(closes: Close[]): ChopSection {
  const failed = (message: string): ChopSection => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  if (!closes.length) return failed(`no closes are stored for ${TICKER}.`);
  const weeks = chopWeeks(closes);
  if (!weeks.length) {
    return failed(
      `${TICKER} has too few weekly returns stored; ${CHOP_WINDOW} are needed.`
    );
  }
  return { ok: true, data: { weeks, now: drawdownNow(closes) } };
}

export async function loadFreeChop(
  apiKey: string | undefined,
  fetchSeries: FetchPriceSeries = fetchPriceSeries
): Promise<ByBasis<ChopSection>> {
  const both = (message: string): ByBasis<ChopSection> => {
    const failed: ChopSection = {
      ok: false,
      message: `Unavailable: ${message}`,
    };
    return { price: failed, total: failed };
  };
  if (!apiKey) return both("price data is not configured on this server.");
  let series: ByBasis<Close[]>;
  try {
    series = await fetchSeries(TICKER, apiKey);
  } catch (e) {
    return both(`the price service could not be read (${errorText(e)}).`);
  }
  return { price: section(series.price), total: section(series.total) };
}
