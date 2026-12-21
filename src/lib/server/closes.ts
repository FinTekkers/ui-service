/**
 * Every daily close the price service holds for one exchange ticker,
 * oldest first: one security search by EXCH_TICKER, then price searches by
 * SECURITY_ID, through the broker with the caller's key. Shared by the
 * homepage chart (US-250), /free/tech-vs-sp500 (US-339) and
 * /free/sigma-moves (US-341). Lives under src/lib/server/ so SvelteKit
 * refuses any client import of it. An unknown ticker gives []; errors
 * propagate to the caller's loader.
 *
 * US-347: the wrapper's PriceService.search() sets no `limit`, so the
 * service returned only its default 1,000 newest rows (with a warning the
 * wrapper drops). readAllPrices sets an explicit limit of
 * MAX_SEARCH_RESULTS on every request and, when a batch fills, reads back
 * in date windows that each stay under it. The service has no paging. Any
 * error or warning in a response throws: never a silently short history.
 *
 * US-350: free-tips and /data/prices read through readAllPrices too. A read
 * cut short throws PriceHistoryIncompleteError, so a page can say so.
 *
 * US-373: /free/btc-vs-spy reads only a date range: every request then
 * carries a date_range no earlier than its start. Callers that pass no
 * range send exactly the requests they did before.
 */
import { FetchSecurity } from "$lib/security";
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import type { Close } from "$lib/free/techVsSp500";
import type { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { resolvedPriceDecimal } from "@fintekkers/ledger-models/node/wrappers/models/price/Price";
import { PriceClient } from "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js";
import { QueryPriceRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js";
import type { QueryPriceResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js";
import { DateRangeProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/date_range_pb.js";
import type { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import type { PositionFilterProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_filter_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";

const { FieldProto } = field_pkg;

export type { Close } from "$lib/free/techVsSp500";

/** Inclusive "YYYY-MM-DD" bounds (UTC days) for fetchClosesByTicker. */
export interface CloseDateRange {
  start: string;
  end: string;
}

/** price-service-rust's hard row ceiling per Search (src/service/grpc.rs);
 * a larger `limit` is clamped to it without a warning. */
export const MAX_SEARCH_RESULTS = 10_000;

/** The first window tried once an open-ended read fills: ~2,500 daily
 * closes, well under the ceiling. Windows halve while they fill. */
const INITIAL_SPAN_S = 10 * 366 * 24 * 60 * 60;
/** A window this short that still fills is too dense to read. */
const MIN_SPAN_S = 60;
/** Stops a misbehaving service from looping the read forever. */
const MAX_REQUESTS = 1_000;

/** A price read that could not return every stored row: a truncation
 * notice in errors_or_warnings, or a history too dense or long to read. */
export class PriceHistoryIncompleteError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PriceHistoryIncompleteError";
  }
}

/** One price Search: every streamed response for `request`. */
export type PriceSearch = (
  request: QueryPriceRequestProto
) => Promise<QueryPriceResponseProto[]>;

/** Price Search through the broker with `apiKey`, as fixings.ts reads. */
export function createPriceSearch(apiKey?: string): PriceSearch {
  const conn = getServiceConnection(apiKey);
  const client = new PriceClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return (request) =>
    new Promise((resolve, reject) => {
      const responses: QueryPriceResponseProto[] = [];
      const stream = client.search(request);
      stream.on("data", (response: QueryPriceResponseProto) =>
        responses.push(response)
      );
      stream.on("end", () => resolve(responses));
      stream.on("error", (err: unknown) => reject(err));
    });
}

/** Whole seconds, as a timestamp the request accepts. Whole seconds keep
 * ZonedDateTime.from's nanos right before 1970 too. */
function timestampAt(seconds: number) {
  return ZonedDateTime.from(new Date(seconds * 1000)).toProto();
}

/** Throws on any error or warning, e.g. "Results limited to 1000 records". */
function rejectWarnings(response: QueryPriceResponseProto): void {
  const summary = response.getErrorsOrWarnings();
  if (!summary) return;
  const problems = [...summary.getErrorsList(), ...summary.getWarningsList()];
  if (!problems.length) return;
  const text = problems
    .map((p) => p.getDetail()?.getMessageForUser() || `code ${p.getCode()}`)
    .join("; ");
  throw new PriceHistoryIncompleteError(
    `Price search returned an error or warning: ${text}`
  );
}

function priceKey(p: PriceProto): string {
  const ts = p.getAsOf()?.getTimestamp();
  return `${
    p.getUuid()?.getRawUuid_asB64() ?? ""
  }|${ts?.getSeconds()}.${ts?.getNanos()}`;
}

/**
 * Every price matching `filter` as of `now`, in no particular order. Each
 * request sets `limit = maxRows`; a batch that comes back with `maxRows`
 * rows, or marked truncated, may have more behind it.
 *
 * 1. Read everything up to `upper` (first `now`) with no lower bound. A
 *    short batch is the rest of the history: stop.
 * 2. Otherwise read the window [upper − span, upper], halving `span` while
 *    the window fills. Keep it, move `upper` to its start, go to 1.
 *
 * Each repeat of step 1 can return a full batch that only says "more", so
 * deep histories cost extra reads; XLK and SPY (under 10,000 closes) take
 * one. Both bounds are inclusive, so a boundary row comes back twice: rows
 * are de-duplicated on (uuid, as_of). No start date is assumed.
 *
 * US-373: with `floor`, step 1 reads [floor, upper] instead, no window
 * starts before `floor`, and the read stops once a window reaches it.
 */
export async function readAllPrices(
  search: PriceSearch,
  filter: PositionFilterProto,
  now: Date,
  maxRows = MAX_SEARCH_RESULTS,
  floor?: Date
): Promise<PriceProto[]> {
  const rows = new Map<string, PriceProto>();
  let requests = 0;

  async function read(
    upperS: number,
    lowerS?: number
  ): Promise<{ prices: PriceProto[]; full: boolean }> {
    if (++requests > MAX_REQUESTS) {
      throw new PriceHistoryIncompleteError(
        `Price search did not finish within ${MAX_REQUESTS} requests`
      );
    }
    const request = new QueryPriceRequestProto();
    stampOwn(request);
    request.setAsOf(timestampAt(upperS));
    request.setSearchPriceInput(filter);
    request.setLimit(maxRows);
    if (lowerS !== undefined) {
      const range = new DateRangeProto();
      stampOwn(range);
      range.setStart(timestampAt(lowerS));
      range.setEnd(timestampAt(upperS));
      request.setDateRange(range);
    }
    const responses = await search(request);
    const prices: PriceProto[] = [];
    let truncated = false;
    for (const response of responses) {
      rejectWarnings(response);
      truncated ||= response.getTruncated();
      prices.push(...response.getPriceResponseList());
    }
    return { prices, full: truncated || prices.length >= maxRows };
  }

  const keep = (prices: PriceProto[]) => {
    for (const p of prices) rows.set(priceKey(p), p);
  };

  // Round up so a close stamped within `now`'s last second is included.
  let upperS = Math.ceil(now.getTime() / 1000);
  // The span only shrinks: after one dense stretch every older window stays
  // that narrow. Fine for daily closes, where it never shrinks at all.
  let spanS = INITIAL_SPAN_S;
  // Round down so a close stamped within the floor's second is included.
  const floorS = floor ? Math.floor(floor.getTime() / 1000) : undefined;
  const lowerOf = (upper: number) =>
    floorS === undefined ? upper - spanS : Math.max(floorS, upper - spanS);
  while (floorS === undefined || upperS > floorS) {
    const open = await read(upperS, floorS);
    keep(open.prices);
    if (!open.full) break;

    for (;;) {
      const window = await read(upperS, lowerOf(upperS));
      if (!window.full) {
        keep(window.prices);
        break;
      }
      spanS = Math.floor(spanS / 2);
      if (spanS < MIN_SPAN_S) {
        throw new PriceHistoryIncompleteError(
          `Prices too dense to read under ${maxRows} rows per request`
        );
      }
    }
    upperS = lowerOf(upperS);
  }
  return [...rows.values()];
}

export function asOfMillis(p: PriceProto): number {
  const ts = p.getAsOf()?.getTimestamp();
  if (!ts) throw new Error("Price search returned a price with no as_of");
  return ts.getSeconds() * 1000 + Math.floor(ts.getNanos() / 1e6);
}

/**
 * The one value a stored price resolves to, through ledger-models'
 * resolvedPriceDecimal (LM-508): `price` if set, else the exact bid/ask
 * midpoint, else the one side that is set. Since 27 Nov 2026 FedInvest
 * publishes no end-of-day price, so its rows carry only bid and ask
 * (MDI-183); reading `price` alone rejected every one of them, and
 * /free/tips lost its live price. Throws, as before, when none is set.
 */
export function priceValueOf(p: PriceProto): string {
  const value = fromDecimalProto(resolvedPriceDecimal(p));
  if (!value) throw new Error("Price search returned a price with no value");
  return value;
}

function closeOf(p: PriceProto): number {
  return Number(priceValueOf(p));
}

/** An ISO date's first UTC second, or with `end` its last. */
function utcDay(iso: string, end = false): Date {
  const ms = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ms)) throw new Error(`Invalid date: ${iso}`);
  return new Date(end ? ms + 86_400_000 - 1000 : ms);
}

/** The security id (UUID string) stored for an EXCH_TICKER, or null when
 * none is. US-396: shared with $lib/server/price-series. */
export async function securityIdByTicker(
  ticker: string,
  apiKey: string
): Promise<string | null> {
  // An identifier filter means one security search, no issuer fan-out.
  const matches = await FetchSecurity(
    null,
    null,
    ticker,
    "EXCH_TICKER",
    undefined,
    undefined,
    apiKey
  );
  return matches.find((s) => s.uuidHex && s.uuidStr)?.uuidStr ?? null;
}

/** US-373: with `dateRange`, only the closes dated within it (inclusive). */
export async function fetchClosesByTicker(
  ticker: string,
  apiKey: string,
  dateRange?: CloseDateRange
): Promise<Close[]> {
  const securityId = await securityIdByTicker(ticker, apiKey);
  if (!securityId) return [];

  const filter = new PositionFilter();
  // Same cast as /data/prices: the wrapper's addObjectFilter declares only
  // Identifier, but the runtime accepts a UUID for SECURITY_ID.
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(securityId)) as unknown as Identifier
  );

  const now = new Date();
  const protos = dateRange
    ? await readAllPrices(
        createPriceSearch(apiKey),
        filter.toProto(),
        new Date(
          Math.min(now.getTime(), utcDay(dateRange.end, true).getTime())
        ),
        MAX_SEARCH_RESULTS,
        utcDay(dateRange.start)
      )
    : await readAllPrices(createPriceSearch(apiKey), filter.toProto(), now);
  // Sort on the timestamp before it is dropped.
  const sorted = protos
    .map((p) => ({ asOfMs: asOfMillis(p), close: closeOf(p) }))
    .sort((a, b) => a.asOfMs - b.asOfMs)
    .map(({ asOfMs, close }) => ({
      date: new Date(asOfMs).toISOString().slice(0, 10),
      close,
    }));
  // One close per day: when the service holds two prices stamped on the
  // same UTC day (e.g. AAPL twice on 2026-12-18), the later one wins, so
  // dates stay strictly ascending.
  const closes: Close[] = [];
  for (const c of sorted) {
    if (closes.at(-1)?.date === c.date) closes[closes.length - 1] = c;
    else closes.push(c);
  }
  return dateRange
    ? closes.filter((c) => c.date >= dateRange.start && c.date <= dateRange.end)
    : closes;
}
