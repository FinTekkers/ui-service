/**
 * US-373: /free/btc-vs-spy's server load. BTCUSD's and SPY's stored daily
 * closes from HISTORY_START (US-382: the whole history, Dec 2016 on, so
 * the date-range slider spans it), read once each from PriceService through
 * the broker with the server-held homepage key (FT_HOMEPAGE_API_KEY), never
 * a visitor's, aligned on the dates both have ($lib/free/btcVsSpy). The
 * browser gets [date, BTCUSD, SPY] rows and computes each range from them,
 * plus (US-383) BTCUSD's own [date, close] rows for its $10k line.
 *
 * Nothing here throws: an unset key, a failed read (a
 * PriceHistoryIncompleteError too), a ticker with no closes, or no shared
 * date makes the page unavailable with that reason. Nothing is filled.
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
import { fetchClosesByTicker, type CloseDateRange } from "$lib/server/closes";

export type FetchCloses = (
  ticker: string,
  apiKey: string,
  dateRange?: CloseDateRange
) => Promise<Close[]>;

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
  fetchCloses: FetchCloses = fetchClosesByTicker,
  now = new Date()
): Promise<BtcVsSpyPageData> {
  const unavailable = (message: string): BtcVsSpyPageData => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  if (!apiKey)
    return unavailable("price data is not configured on this server.");

  const asOf = now.toISOString().slice(0, 10);
  const range = fetchRange(asOf);
  let btc: Close[];
  let spy: Close[];
  try {
    [btc, spy] = await Promise.all([
      fetchCloses(BTC_TICKER, apiKey, range),
      fetchCloses(SPY_TICKER, apiKey, range),
    ]);
  } catch (e) {
    return unavailable(
      `the price service could not be read (${errorText(e)}).`
    );
  }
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
}
