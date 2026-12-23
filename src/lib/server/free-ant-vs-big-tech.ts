/**
 * US-458: /free/ant-vs-big-tech's server load. Anthropic's, the ten big
 * tech companies' and SPY's split-adjusted closes over the chosen
 * timeframe, through Security.GetPriceSeries (fetchCloseSeries), and their
 * INTRADAY prices from the last few days through Price.Search
 * (readAllPrices with price_kinds = INTRADAY). All through the broker with
 * the server-held homepage key (FT_HOMEPAGE_API_KEY), never a visitor's.
 * The maths is in $lib/free/antVsBigTech.
 *
 * 1. Each ticker's security id.
 * 2. SPY's closes a little longer than the timeframe, and every name's
 *    intraday prices, in parallel. SPY's dates are the trading days.
 * 3. Today's prices, when all twelve have one (pickTodaysPrices), then the
 *    window.
 * 4. ANT's and the ten's closes over exactly [base, SPY's latest close].
 *
 * Nothing here throws: an unset key, a failed SPY read or too little SPY
 * history makes the page unavailable with that reason. A failed company
 * read makes only its row "Not available yet"; a failed intraday read
 * means closes only. Nothing is filled or estimated.
 */
import {
  ALL_COMPANIES,
  SPY_REF,
  buildPage,
  fetchStart,
  parseRange,
  pickTodaysPrices,
  resolveWindow,
  type AntVsBigTechPage,
  type Close,
  type IntradayPrice,
} from "$lib/free/antVsBigTech";
import {
  asOfMillis,
  createPriceSearch,
  priceValueOf,
  readAllPrices,
  securityIdByTicker,
  MAX_SEARCH_RESULTS,
  type PriceSearch,
} from "$lib/server/closes";
import { latestBy, securityIdFilter } from "$lib/server/latest-price";
import {
  fetchCloseSeries,
  type CloseDateRange,
} from "$lib/server/price-series";
import price_kind_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_kind_pb.js";

const { PriceKindProto } = price_kind_pkg;

/** How far back intraday prices are read. */
export const INTRADAY_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000;

export type { AntVsBigTechPage } from "$lib/free/antVsBigTech";

export interface AntVsBigTechDeps {
  securityIdByTicker: (
    ticker: string,
    apiKey: string
  ) => Promise<string | null>;
  fetchCloseSeries: (
    securityId: string,
    view: "split-adjusted",
    apiKey: string,
    range: CloseDateRange
  ) => Promise<Close[]>;
  readIntraday: (
    securityId: string,
    apiKey: string,
    now: Date
  ) => Promise<IntradayPrice[]>;
}

/**
 * A security's INTRADAY prices from the last INTRADAY_LOOKBACK_MS. The
 * request asks for INTRADAY only, and any other kind that comes back is
 * dropped too, so a close is never taken for an intraday price. A row
 * with no value is skipped.
 */
export async function readIntraday(
  search: PriceSearch,
  securityId: string,
  now: Date
): Promise<IntradayPrice[]> {
  const prices = await readAllPrices(
    search,
    securityIdFilter(securityId),
    now,
    MAX_SEARCH_RESULTS,
    new Date(now.getTime() - INTRADAY_LOOKBACK_MS),
    [PriceKindProto.INTRADAY]
  );
  const out: IntradayPrice[] = [];
  for (const p of prices) {
    if (p.getPriceKind() !== PriceKindProto.INTRADAY) continue;
    let value: number;
    try {
      value = Number(priceValueOf(p));
    } catch {
      continue;
    }
    if (Number.isFinite(value) && value > 0) {
      out.push({ at: asOfMillis(p), value });
    }
  }
  return out;
}

export const DEFAULT_DEPS: AntVsBigTechDeps = {
  securityIdByTicker,
  fetchCloseSeries: (id, view, apiKey, range) =>
    fetchCloseSeries(id, view, apiKey, range),
  readIntraday: (id, apiKey, now) =>
    readIntraday(createPriceSearch(apiKey), id, now),
};

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function loadFreeAntVsBigTech(
  apiKey: string | undefined,
  rawRange: string | null,
  deps: AntVsBigTechDeps = DEFAULT_DEPS,
  now: Date = new Date()
): Promise<AntVsBigTechPage> {
  const tf = parseRange(rawRange);
  const unavailable = (message: string): AntVsBigTechPage => ({
    ok: false,
    message: `Unavailable: ${message}`,
    range: tf,
  });
  if (!apiKey) {
    return unavailable("price data is not configured on this server.");
  }

  const ids = await Promise.all(
    ALL_COMPANIES.map((c) =>
      deps.securityIdByTicker(c.ticker, apiKey).catch(() => null)
    )
  );
  const idOf = new Map(ALL_COMPANIES.map((c, i) => [c.ticker, ids[i]]));
  const spyId = idOf.get(SPY_REF.ticker);
  if (!spyId)
    return unavailable(`no security is stored for ${SPY_REF.ticker}.`);

  const today = now.toISOString().slice(0, 10);
  let spy: Close[];
  let intraday: (IntradayPrice[] | null)[];
  try {
    [spy, intraday] = await Promise.all([
      deps.fetchCloseSeries(spyId, "split-adjusted", apiKey, {
        start: fetchStart(today, tf),
        end: today,
      }),
      Promise.all(
        ALL_COMPANIES.map((c) => {
          const id = idOf.get(c.ticker);
          return id
            ? deps.readIntraday(id, apiKey, now).catch(() => null)
            : Promise.resolve(null);
        })
      ),
    ]);
  } catch (e) {
    return unavailable(
      `the price service could not be read (${errorText(e)}).`
    );
  }
  if (!spy.length) {
    return unavailable(`no closes are stored for ${SPY_REF.ticker}.`);
  }
  const latestClose = spy[spy.length - 1].date;

  const newest: Record<string, IntradayPrice | undefined> = {};
  ALL_COMPANIES.forEach((c, i) => {
    newest[c.ticker] = latestBy(intraday[i] ?? [], (p) => p.at);
  });
  const todays = pickTodaysPrices(newest, latestClose);

  const days = spy.map((c) => c.date);
  if (todays) days.push(todays.date);
  const window = resolveWindow(days, tf);
  if (!window) {
    return unavailable(`not enough ${SPY_REF.ticker} history for ${tf.label}.`);
  }

  // Each split-adjusted series ends on SPY's latest close, so it is
  // anchored there: its last value is the raw close, the same basis as
  // the raw intraday price that follows it.
  const range = { start: window.base, end: latestClose };
  const others = ALL_COMPANIES.filter((c) => c.ticker !== SPY_REF.ticker);
  const reads = await Promise.all(
    others.map((c) => {
      const id = idOf.get(c.ticker);
      return id
        ? deps
            .fetchCloseSeries(id, "split-adjusted", apiKey, range)
            .catch(() => null)
        : Promise.resolve(null);
    })
  );
  const closes: Record<string, Close[] | null> = {
    [SPY_REF.ticker]: spy,
  };
  others.forEach((c, i) => {
    closes[c.ticker] = reads[i];
  });

  return {
    ok: true,
    ...buildPage({ tf, days, window, latestClose, closes, today: todays }),
  };
}
