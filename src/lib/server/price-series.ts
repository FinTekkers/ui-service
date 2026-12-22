/**
 * US-396: the one reader behind /free/btc-vs-spy, /free/tech-vs-sp500 and
 * /free/sigma-moves. A security's price and total-return series from
 * Security.GetPriceSeries (LM-592), through the broker with the caller's
 * key: one security search by EXCH_TICKER, then one GetPriceSeries call
 * asking for PRICE_RETURN and TOTAL_RETURN together. ledger-service gathers
 * the closes, dividends and splits; Valuation.RunPriceSeries computes both
 * series. This module does no return, dividend or split maths: each
 * point's value is passed through as it came.
 *
 * Lives under src/lib/server/ so SvelteKit refuses any client import of it.
 * An unknown ticker gives empty series. A gRPC error propagates; a
 * response that breaks the PriceSeriesResponseProto contract (a requested
 * basis missing, a point with no date or value) throws PriceSeriesError.
 * Never falls back to Price.Search closes.
 */
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import type { ByBasis, PriceBasis } from "$lib/free/basis";
import type { Close } from "$lib/free/techVsSp500";
import { securityIdByTicker, type CloseDateRange } from "$lib/server/closes";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import type { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";

const { PriceSeriesBasisProto } = price_series_pkg;

export type { Close } from "$lib/free/techVsSp500";
export type { CloseDateRange } from "$lib/server/closes";

/** Each page basis's series in the response: price is the split-adjusted
 * PRICE_RETURN series, never RAW. */
export const BASIS_PROTO: ByBasis<number> = {
  price: PriceSeriesBasisProto.PRICE_RETURN,
  total: PriceSeriesBasisProto.TOTAL_RETURN,
};

const BASES: readonly PriceBasis[] = ["price", "total"];

/** start_date when a caller passes no range: before any stored close, so
 * the whole history comes back. end_date is then today (UTC). */
export const FULL_HISTORY_START = "1900-01-01";

/** A GetPriceSeries response that breaks its contract. */
export class PriceSeriesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceSeriesError";
  }
}

/** Both bases of one ticker, oldest first. */
export type FetchPriceSeries = (
  ticker: string,
  apiKey: string,
  range?: CloseDateRange
) => Promise<ByBasis<Close[]>>;

/** One GetPriceSeries call. */
export type GetPriceSeries = (
  request: PriceSeriesRequestProto,
  apiKey: string
) => Promise<PriceSeriesResponseProto>;

/** Security.GetPriceSeries through the broker with `apiKey`. */
export const getPriceSeries: GetPriceSeries = (request, apiKey) => {
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return new Promise((resolve, reject) => {
    client.getPriceSeries(request, (err, response) => {
      if (err) reject(err);
      else resolve(response);
    });
  });
};

function localDate(iso: string): LocalDateProto {
  const [year, month, day] = iso.split("-").map((part) => Number(part));
  return new LocalDateProto().setYear(year).setMonth(month).setDay(day);
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function isoOf(d: LocalDateProto): string {
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

/** The request for `securityId` over `range`, both bases. */
export function priceSeriesRequest(
  securityId: string,
  range: CloseDateRange
): PriceSeriesRequestProto {
  const request = new PriceSeriesRequestProto();
  stampOwn(request);
  request.setSecurityId(new UUID(UUID.fromString(securityId)).toUUIDProto());
  request.setStartDate(localDate(range.start));
  request.setEndDate(localDate(range.end));
  request.setBasesList(BASES.map((b) => BASIS_PROTO[b]));
  return request;
}

/** Each basis's points as [date, value] closes, oldest first, values as
 * sent. Throws PriceSeriesError on a missing basis or a bad point. */
export function seriesOf(
  response: PriceSeriesResponseProto,
  ticker: string
): ByBasis<Close[]> {
  const read = (b: PriceBasis): Close[] => {
    const series = response
      .getSeriesList()
      .find((s) => s.getBasis() === BASIS_PROTO[b]);
    if (!series) {
      throw new PriceSeriesError(
        `GetPriceSeries returned no ${b} series for ${ticker}`
      );
    }
    return series
      .getPointsList()
      .map((p) => {
        const date = p.getDate();
        const value = fromDecimalProto(p.getValue());
        if (!date || !value) {
          throw new PriceSeriesError(
            `GetPriceSeries returned a ${b} point for ${ticker} with no date or value`
          );
        }
        return { date: isoOf(date), close: Number(value) };
      })
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  };
  return { price: read("price"), total: read("total") };
}

/**
 * `ticker`'s price and total-return series over `range` (inclusive), by
 * default its whole history to today. One call returns both bases, both
 * back-adjusted to the same end date.
 */
export async function fetchPriceSeries(
  ticker: string,
  apiKey: string,
  range?: CloseDateRange,
  call: GetPriceSeries = getPriceSeries,
  idOf: typeof securityIdByTicker = securityIdByTicker
): Promise<ByBasis<Close[]>> {
  const securityId = await idOf(ticker, apiKey);
  if (!securityId) return { price: [], total: [] };
  const window = range ?? {
    start: FULL_HISTORY_START,
    end: new Date().toISOString().slice(0, 10),
  };
  const response = await call(priceSeriesRequest(securityId, window), apiKey);
  return seriesOf(response, ticker);
}

/**
 * `fetch`, reading each (ticker, range) at most once: the first call's
 * promise is kept, so a later caller shares its result or its rejection.
 * Make one per request, never a module-level cache. US-396: replaces
 * memoCloses, so /free/sigma-moves's σ and chop panels share one read.
 */
export function memoPriceSeries(fetch: FetchPriceSeries): FetchPriceSeries {
  const reads = new Map<string, Promise<ByBasis<Close[]>>>();
  return (ticker, apiKey, range) => {
    const key = `${ticker}|${range?.start ?? ""}|${range?.end ?? ""}`;
    let read = reads.get(key);
    if (!read) {
      read = fetch(ticker, apiKey, range);
      reads.set(key, read);
    }
    return read;
  };
}
