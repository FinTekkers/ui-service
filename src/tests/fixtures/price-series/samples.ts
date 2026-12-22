/**
 * US-422: the fixtures /free/btc-vs-spy's, /free/tech-vs-sp500's and
 * /free/sigma-moves's loaders and their code samples are run on: one stored
 * security per ticker (each with a fixed UUID, so the requests that carry
 * it are stable), Security.Search's answer to an EXCH_TICKER search, and a
 * fake Security.GetPriceSeries.
 *
 * Each ticker's PRICE_RETURN and TOTAL_RETURN series have values unique to
 * the ticker and the basis, and come back out of date order, so a point
 * read from the wrong ticker or basis, or left unsorted, never matches.
 * A ticker in `empty` gets both series with no points.
 */
import { EventEmitter } from "node:events";
import {
  EquityDetailsProto,
  SecurityProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { QuerySecurityResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js";
import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import product_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { toDecimalProto } from "$lib/decimal";

const { PriceSeriesBasisProto, PriceSeriesProto, PriceSeriesPointProto } =
  price_series_pkg;
const { ProductTypeProto } = product_type_pkg;

/** The stored security id of each ticker the three pages read. */
export const TICKER_IDS: Record<string, string> = {
  BTCUSD: "42200000-0000-4000-8000-000000000001",
  SPY: "42200000-0000-4000-8000-000000000002",
  XLK: "42200000-0000-4000-8000-000000000003",
  TQQQ: "42200000-0000-4000-8000-000000000004",
};

/** The security stored for `ticker`, as Security.Search returns it. */
export function tickerSecurity(ticker: string): SecurityProto {
  return new SecurityProto()
    .setUuid(new UUID(UUID.fromString(TICKER_IDS[ticker])).toUUIDProto())
    .setAsOf(ZonedDateTime.from(new Date("2026-12-01T00:00:00Z")).toProto())
    .setProductType(ProductTypeProto.COMMON_STOCK)
    .setAssetClass("EQUITY")
    .setIssuerName(ticker)
    .setIdentifiersList([
      new IdentifierProto()
        .setIdentifierType(IdentifierTypeProto.EXCH_TICKER)
        .setIdentifierValue(ticker),
    ])
    .setEquityDetails(new EquityDetailsProto());
}

/** The EXCH_TICKER a search filters on, or undefined. */
export function searchedTicker(
  request: QuerySecurityRequestProto
): string | undefined {
  const filter = request.getSearchSecurityInput()?.getFiltersList()[0];
  const packed = filter?.getFieldValuePacked()?.getValue_asU8();
  if (!packed) return undefined;
  const identifier = IdentifierProto.deserializeBinary(packed);
  return identifier.getIdentifierType() === IdentifierTypeProto.EXCH_TICKER
    ? identifier.getIdentifierValue()
    : undefined;
}

/** Security.Search's one response: the searched ticker's security. */
export function searchResponse(
  request: QuerySecurityRequestProto
): QuerySecurityResponseProto {
  const ticker = searchedTicker(request);
  return new QuerySecurityResponseProto().setSecurityResponseList(
    ticker && TICKER_IDS[ticker] ? [tickerSecurity(ticker)] : []
  );
}

/** Security.Search's server stream, answering with `searchResponse`. */
export function searchStream(request: QuerySecurityRequestProto) {
  const stream = new EventEmitter();
  setTimeout(() => {
    stream.emit("data", searchResponse(request));
    stream.emit("end");
  });
  return stream;
}

/** The ticker whose stored id is `request`'s security id. */
export function tickerOf(request: PriceSeriesRequestProto): string {
  const id = UUID.fromUUIDProto(request.getSecurityId()!)?.toString();
  const ticker = Object.keys(TICKER_IDS).find((t) => TICKER_IDS[t] === id);
  if (!ticker) throw new Error(`No fixture ticker for security ${id}`);
  return ticker;
}

// Out of date order, as Valuation.RunPriceSeries may send them.
const DATES = ["2026-12-18", "2026-12-16", "2026-12-17"];

function point(date: string, value: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(value));
}

/** Security.GetPriceSeries's answer: each requested basis's series. */
export function priceSeriesResponse(
  request: PriceSeriesRequestProto,
  empty: ReadonlySet<string> = new Set()
): PriceSeriesResponseProto {
  const ticker = tickerOf(request);
  const k = Object.keys(TICKER_IDS).indexOf(ticker) + 1;
  const response = new PriceSeriesResponseProto();
  for (const basis of request.getBasesList()) {
    const points = empty.has(ticker)
      ? []
      : DATES.map((date, i) => point(date, `${k * 100 + i}.${basis}25`));
    response.addSeries(
      new PriceSeriesProto().setBasis(basis).setPointsList(points)
    );
  }
  return response;
}

export { PriceSeriesBasisProto };
