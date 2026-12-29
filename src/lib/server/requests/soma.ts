/**
 * US-420: the SOMA Position.Search requests, in one place. /free/soma's
 * loader (src/lib/server/free-soma.ts) builds every search from here, and
 * the page's code samples (src/lib/free/samples/soma.ts and soma.py) are
 * tested against the same values, so sample and page can't drift. US-507:
 * /free/treasury-book-yield's one Transaction.Search lives here too, for the same
 * reason.
 *
 * Server and tests only: it imports the ledger-models gRPC wrappers, so it
 * lives under src/lib/server/, which SvelteKit keeps out of the client, and
 * outside the Free data explorer's roots (free-mock-guard.test.ts).
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { TransactionTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import { QueryTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { asOfFromDate } from "$lib/asOf";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;

/** The ledger portfolio, as src/lib/treasury_positions.ts names it. */
export const SOMA_PORTFOLIO_NAME = "Federal Reserve SOMA Holdings";
export const SOMA_POSITION_TYPE = PositionTypeProto.TRANSACTION;
export const SOMA_VIEW = PositionViewProto.DEFAULT_VIEW;

/** The year-ago week: 52 weeks back, so also a Wednesday. */
export const PRIOR_WEEK_DAYS = 364;

/** The year-ago week's grouping: its rows feed totals only. */
export const SOMA_FIELDS = [FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE];
/** The week's grouping: one row per CUSIP, for Positions by CUSIP and the
 * totals alike. */
export const SOMA_POSITION_FIELDS = [
  FieldProto.IDENTIFIER,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const SOMA_MEASURES = [
  MeasureProto.DIRECTED_QUANTITY,
  MeasureProto.INFLATION_COMPENSATION,
];

/** US-317: Holdings over time's grouping, every SOMA trade date at once. */
export const SOMA_HISTORY_FIELDS = [
  FieldProto.TRADE_DATE,
  FieldProto.TRANSACTION_TYPE,
  FieldProto.PRODUCT_TYPE,
];
export const SOMA_HISTORY_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** US-365: Maturity mix over time's grouping, every SOMA trade date at
 * once. No TRANSACTION_TYPE: the cash legs are CURRENCY rows, dropped with
 * the other non-Treasury types, and the grouping is about a third faster
 * without it. */
export const SOMA_MIX_FIELDS = [
  FieldProto.TRADE_DATE,
  FieldProto.PRODUCT_TYPE,
  FieldProto.MATURITY_DATE,
];
export const SOMA_MIX_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** US-507: each Transaction.Search's row limit for the SOMA book
 * yield: well above today's 23,503 BUY and 1,180 SELL trades. */
export const SOMA_TRANSACTIONS_LIMIT = 100_000;

/** US-507: the product type each book-yield search leaves out, by its
 * ProductTypeProto name: the ledger takes a PRODUCT_TYPE filter as a
 * string value only. */
export const SOMA_BOOK_YIELD_EXCLUDED_TYPE = "MORTGAGE_BACKED";

/** US-507: the two Transaction.Search types the book yield runs. */
export const SOMA_BOOK_YIELD_TX_TYPES = ["BUY", "SELL"] as const;
export type SomaBookYieldTxType = (typeof SOMA_BOOK_YIELD_TX_TYPES)[number];

/** US-365: the caches' check for a newer week: SOMA's trade dates up to
 * the latest week. (The ledger ignores a TRADE_DATE MORE_THAN_OR_EQUALS
 * filter, so the probe can't ask for only the dates after a week.) */
export const SOMA_PROBE_FIELDS = [FieldProto.TRADE_DATE];

/** One SOMA position search: trades on or before `asOf` (an ISO date),
 * grouped by `fields`, with `measures`. */
export interface SomaSearch {
  asOf: string;
  fields: number[];
  measures: number[];
}

/** The page's four data searches; the samples make the same four.
 * US-507: /free/treasury-book-yield's searches are Transaction searches,
 * above, not a fifth position search. */
export type SomaSearchName = "holdings" | "priorWeek" | "history" | "mix";

/** The ISO date `days` days before `iso`. */
function minusDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) - days * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

/**
 * The page's four searches for the week `asOf`: its holdings by CUSIP and
 * the year-ago week's by type and maturity, and, for every trade up to the
 * latest week `upTo`, Holdings over time's and Maturity mix over time's.
 */
export function somaSearches(
  asOf: string,
  upTo: string
): Record<SomaSearchName, SomaSearch> {
  return {
    holdings: { asOf, fields: SOMA_POSITION_FIELDS, measures: SOMA_MEASURES },
    // Totals only: the year-ago rows never feed Positions by CUSIP.
    priorWeek: {
      asOf: minusDays(asOf, PRIOR_WEEK_DAYS),
      fields: SOMA_FIELDS,
      measures: SOMA_MEASURES,
    },
    history: {
      asOf: upTo,
      fields: SOMA_HISTORY_FIELDS,
      measures: SOMA_HISTORY_MEASURES,
    },
    mix: { asOf: upTo, fields: SOMA_MIX_FIELDS, measures: SOMA_MIX_MEASURES },
  };
}

/**
 * US-507: /free/treasury-book-yield's searches: SOMA's BUY or SELL trades
 * up to the latest week `upTo`, other than mortgage securities, for the
 * book yield's maths. Two Transaction searches, never the Position
 * cost-basis search: that one runs past 100 s, while these return
 * 23,503 and 1,180 rows in about 4 s. An unfiltered search returns
 * 92,025 rows and crashes the site holding them.
 */
export function somaTransactionRequest(
  upTo: string,
  transactionType: SomaBookYieldTxType
): QueryTransactionRequestProto {
  const [y, m, d] = upTo.split("-").map(Number);
  const request = new QueryTransactionRequestProto();
  stampOwn(request);
  request.setAsOf(asOfFromDate(upTo).toProto());
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, SOMA_PORTFOLIO_NAME);
  // Local midnight: the filter serialises a Date with local-time getters.
  filter.addFilter(
    FieldProto.TRADE_DATE,
    PositionFilterOperator.LESS_THAN_OR_EQUALS,
    new Date(y, m - 1, d)
  );
  filter.addEqualsFilter(
    FieldProto.TRANSACTION_TYPE,
    TransactionTypeProto[transactionType]
  );
  filter.addFilter(
    FieldProto.PRODUCT_TYPE,
    PositionFilterOperator.NOT_EQUALS,
    undefined,
    SOMA_BOOK_YIELD_EXCLUDED_TYPE
  );
  request.setSearchTransactionInput(filter.toProto());
  request.setLimit(SOMA_TRANSACTIONS_LIMIT);
  return request;
}

/** US-507: the book yield's two searches for the latest week `upTo`: BUY
 * and SELL, in that order. */
export function somaTransactionRequests(
  upTo: string
): QueryTransactionRequestProto[] {
  return SOMA_BOOK_YIELD_TX_TYPES.map((type) =>
    somaTransactionRequest(upTo, type)
  );
}

/** The caches' probe for the latest trade date up to `upTo`: page data
 * comes from no row of it, so the samples skip it. */
export function somaProbeSearch(upTo: string): SomaSearch {
  return {
    asOf: upTo,
    fields: SOMA_PROBE_FIELDS,
    measures: SOMA_HISTORY_MEASURES,
  };
}

/** The position search for one week: SOMA trades on or before it, valued
 * as of the end of that day in New York (US-488), grouped by `fields`,
 * with `measures`. */
export function somaRequest(
  asOf: string,
  fields = SOMA_FIELDS,
  measures = SOMA_MEASURES
): QueryPositionRequest {
  const [y, m, d] = asOf.split("-").map(Number);
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, SOMA_PORTFOLIO_NAME);
  // Local midnight: the filter serialises a Date with local-time getters.
  filter.addFilter(
    FieldProto.TRADE_DATE,
    PositionFilterOperator.LESS_THAN_OR_EQUALS,
    new Date(y, m - 1, d)
  );
  return new QueryPositionRequest(
    filter,
    SOMA_POSITION_TYPE,
    SOMA_VIEW,
    fields,
    measures,
    asOfFromDate(asOf)
  );
}

/** A SomaSearch as its request. */
export function somaRequestOf(search: SomaSearch): QueryPositionRequest {
  return somaRequest(search.asOf, search.fields, search.measures);
}
