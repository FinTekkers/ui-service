/**
 * US-373: /free/btc-vs-spy's server load. BTCUSD's and SPY's daily series
 * from HISTORY_START (US-382: the whole history, Dec 2016 on, so the
 * date-range slider spans it), aligned on the dates both have
 * ($lib/free/btcVsSpy). The browser gets [date, BTCUSD, SPY] rows and
 * computes each range from them, plus (US-383) BTCUSD's own [date, value]
 * rows for its $10k line.
 *
 * US-396: the series come from Security.GetPriceSeries
 * ($lib/server/price-series), one read per ticker through the broker with
 * the server-held homepage key (FT_HOMEPAGE_API_KEY), never a visitor's.
 * Each read carries both bases; the load returns the page data once per
 * basis, so the page's toggle never reloads.
 *
 * Nothing here throws: an unset key, a failed read, a ticker with no
 * series, or no shared date makes that basis unavailable with that reason.
 * Nothing is filled, and one basis never stands in for the other.
 */
import {
  BTC_TICKER,
  SPY_TICKER,
  alignBtcSpy,
  fetchRange,
  type BtcVsSpyPageData,
  type Close,
  type CloseRange,
} from "$lib/free/btcVsSpy";
import type { ByBasis } from "$lib/free/basis";
import {
  fetchPriceSeries,
  type FetchPriceSeries,
} from "$lib/server/price-series";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 6 significant digits: far below the 0.1% the page shows. */
function round(close: number): number {
  return Number(close.toPrecision(6));
}

/**
 * US-383: one series' own usable closes in `range`, oldest first, weekends
 * included, from the read already made: its $10k line starts at its own
 * first close. A repeated date keeps its last close, as alignBtcSpy does.
 */
function ownCloses(closes: Close[], range: CloseRange): [string, number][] {
  const byDate = new Map<string, number>();
  for (const c of closes) {
    if (!Number.isFinite(c.close) || c.close <= 0) continue;
    if (c.date < range.start || c.date > range.end) continue;
    byDate.set(c.date, c.close);
  }
  return [...byDate]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, close]) => [date, round(close)]);
}

export async function loadFreeBtcVsSpy(
  apiKey: string | undefined,
  fetchSeries: FetchPriceSeries = fetchPriceSeries,
  now = new Date()
): Promise<ByBasis<BtcVsSpyPageData>> {
  const unavailable = (message: string): BtcVsSpyPageData => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  const both = (page: BtcVsSpyPageData): ByBasis<BtcVsSpyPageData> => ({
    price: page,
    total: page,
  });
  if (!apiKey)
    return both(unavailable("price data is not configured on this server."));

  const asOf = now.toISOString().slice(0, 10);
  const range = fetchRange(asOf);
  let btc: ByBasis<Close[]>;
  let spy: ByBasis<Close[]>;
  try {
    [btc, spy] = await Promise.all([
      fetchSeries(BTC_TICKER, apiKey, range),
      fetchSeries(SPY_TICKER, apiKey, range),
    ]);
  } catch (e) {
    return both(
      unavailable(`the price service could not be read (${errorText(e)}).`)
    );
  }

  const page = (btc: Close[], spy: Close[]): BtcVsSpyPageData => {
    for (const [ticker, closes] of [
      [BTC_TICKER, btc],
      [SPY_TICKER, spy],
    ] as const) {
      if (!closes.length) {
        return unavailable(`no closes are stored for ${ticker}.`);
      }
    }
    const aligned = alignBtcSpy(btc, spy);
    if (!aligned.length) {
      return unavailable(
        `${BTC_TICKER} and ${SPY_TICKER} have no close on the same date since ${range.start}.`
      );
    }
    return {
      ok: true,
      data: {
        asOf,
        rows: aligned.map((p) => [p.date, round(p.btc), round(p.spy)]),
        btcRows: ownCloses(btc, range),
      },
    };
  };
  return {
    price: page(btc.price, spy.price),
    total: page(btc.total, spy.total),
  };
}
