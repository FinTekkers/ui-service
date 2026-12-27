/**
 * US-423: the TIPS fixtures that /free/tips's loader and its code samples
 * are run on, as one fake backend behind the gRPC clients: the security
 * master (the TIPS by CUSIP, and the RATES securities with the CPI-U NSA
 * series among them), the price service (the TIPS's FedInvest rows and the
 * series' monthly CPI-U levels) and valuation-service.
 *
 * Every request is recorded, as a plain object, in call order. Prices and
 * CPI-U levels are answered from the request's own filter, date_range or
 * horizon, so a read with the wrong window gets different rows. The fake
 * valuation-service answers each request with values unique to its
 * measures, clean price, face and assumed inflation rate, and answers equal
 * requests with the same response object.
 */
import { EventEmitter } from "node:events";
import {
  BondDetailsProto,
  SecurityProto,
  TipsExtensionProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { CouponFrequencyProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/coupon_frequency_pb.js";
import index_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/index/index_type_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { MeasureMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { CashflowProto } from "@fintekkers/ledger-models/node/fintekkers/models/valuation/cashflow_pb.js";
import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { QuerySecurityResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js";
import type { QueryPriceRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js";
import { QueryPriceResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js";
import type { ValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js";
import { ValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js";
import type { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb.js";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { plainRequest } from "../../helpers/captureRequests";

const { MeasureProto } = measure_pkg;
const { FieldProto } = field_pkg;
const { IndexTypeProto } = index_type_pkg;

export const TIPS_UUID = "0a10c0ff-ee00-4000-8000-000000000423";
export const CPI_SERIES_UUID = "0a10c0ff-ee00-4000-8000-0000000c0423";
const CPI_SA_SERIES_UUID = "0a10c0ff-ee00-4000-8000-0000000c5a23";
const SOFR_SERIES_UUID = "0a10c0ff-ee00-4000-8000-00000050f423";

/** The clock every TIPS run is made at: 7 days back is 2026-10-21. */
export const NOW = new Date("2026-10-28T15:00:00Z");

function localDate(iso: string): LocalDateProto {
  const [y, m, d] = iso.split("-").map(Number);
  return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
}

function uuidProto(uuid: string) {
  return new UUID(UUID.fromString(uuid)).toUUIDProto();
}

function identifier(type: IdentifierTypeProto, value: string) {
  return new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value);
}

/** The TIPS as the security master returns it. */
export function tipsSecurity(): SecurityProto {
  return new SecurityProto()
    .setUuid(uuidProto(TIPS_UUID))
    .setProductType(ProductTypeProto.TIPS)
    .setIssuerName("United States Treasury")
    .setDescription("TII 1⅞ 01/15/36 fixture")
    .setIdentifiersList([identifier(IdentifierTypeProto.CUSIP, "91282CPU9")])
    .setBondDetails(
      new BondDetailsProto()
        .setCouponRate(toDecimalProto("1.875"))
        .setCouponFrequency(CouponFrequencyProto.SEMIANNUALLY)
        .setDatedDate(localDate("2026-01-15"))
        .setMaturityDate(localDate("2036-01-15"))
        .setFaceValue(toDecimalProto("1000"))
    )
    .setTipsExtension(
      new TipsExtensionProto()
        .setBaseCpi(toDecimalProto("321.56742"))
        .setInflationIndexType(IndexTypeProto.CPI_U)
    );
}

function series(uuid: string, type: ProductTypeProto, seriesId: string) {
  return new SecurityProto()
    .setUuid(uuidProto(uuid))
    .setProductType(type)
    .setAssetClass("RATES")
    .setIdentifiersList([identifier(IdentifierTypeProto.SERIES_ID, seriesId)]);
}

/** The RATES securities, the CPI-U NSA series last: a SOFR series, and
 * CPI-U SA, a CPI_SERIES with another series id, come first. */
export function ratesSecurities(): SecurityProto[] {
  return [
    series(SOFR_SERIES_UUID, ProductTypeProto.SOFR_SERIES, "SOFR"),
    series(CPI_SA_SERIES_UUID, ProductTypeProto.CPI_SERIES, "CUSR0000SA0"),
    series(CPI_SERIES_UUID, ProductTypeProto.CPI_SERIES, "CUUR0000SA0"),
  ];
}

function stamp(isoDateTime: string): LocalTimestampProto {
  return new LocalTimestampProto()
    .setTimestamp(new Timestamp().setSeconds(Date.parse(isoDateTime) / 1000))
    .setTimeZone("America/New_York");
}

export function row(
  isoDateTime: string,
  value: { price?: string; bid?: string; ask?: string }
) {
  const p = new PriceProto().setAsOf(stamp(isoDateTime));
  if (value.price) p.setPrice(toDecimalProto(value.price));
  if (value.bid) p.setBid(toDecimalProto(value.bid));
  if (value.ask) p.setAsk(toDecimalProto(value.ask));
  return p;
}

/**
 * The TIPS's stored prices, out of date order. 2026-10-14 is outside the
 * page's 7 days; the newest, 2026-10-23, is a FedInvest row with only bid
 * and ask (MDI-183), valued at their midpoint 98.4375.
 */
export function tipsPrices(): PriceProto[] {
  return [
    row("2026-10-22T00:00:00Z", { price: "97.0001" }),
    row("2026-10-14T00:00:00Z", { price: "95.5555" }),
    row("2026-10-23T00:00:00Z", { bid: "98.400", ask: "98.475" }),
  ];
}

/**
 * CPI-U NSA's stored levels. August 2026 has an old 00:00Z row next to the
 * 12:30Z release: the later stamp wins. The 00:00Z row on 1 August is also
 * inside July's date_range (its end is inclusive) and must not be read as
 * July's. September 2026 against September 2025 is the 12-month change.
 */
export function cpiLevels(): PriceProto[] {
  return [
    row("2025-09-11T12:30:00Z", { price: "323.976" }),
    row("2026-07-15T12:30:00Z", { price: "327.111" }),
    row("2026-08-01T00:00:00Z", { price: "327.999" }),
    row("2026-08-13T12:30:00Z", { price: "328.222" }),
    row("2026-09-11T12:30:00Z", { price: "331.050" }),
  ];
}

/** A Search request's SECURITY_ID filter value, as base64. */
function packedSecurityId(uuid: string): string {
  return new PositionFilter()
    .addObjectFilter(
      FieldProto.SECURITY_ID,
      new UUID(UUID.fromString(uuid)) as unknown as Identifier
    )
    .toProto()
    .getFiltersList()[0]
    .getFieldValuePacked()!
    .getValue_asB64();
}

function secondsOf(ts: LocalTimestampProto | undefined): number {
  return ts?.getTimestamp()?.getSeconds() ?? NaN;
}

function stream(responses: unknown[]): EventEmitter {
  const s = new EventEmitter();
  setTimeout(() => {
    for (const r of responses) s.emit("data", r);
    s.emit("end");
  });
  return s;
}

/** A request's measures, clean price, face (DIRECTED_QUANTITY) and assumed
 * inflation rate: what the fake valuation-service answers by. */
export function requestKey(request: ValuationRequestProto): string {
  const tips = request.getProductInput()?.getTips();
  const face = request
    .getPositionInput()
    ?.getMeasuresList()
    .find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY)
    ?.getMeasureDecimalValue();
  return [
    request.getMeasuresList().join(","),
    fromDecimalProto(tips?.getCleanPrice()),
    fromDecimalProto(face),
    fromDecimalProto(tips?.getAssumedInflationRate()) ?? "-",
  ].join("|");
}

const MAIN_VALUES: Record<number, string> = {
  [MeasureProto.REFERENCE_CPI]: "327.9228064516",
  [MeasureProto.INDEX_RATIO]: "1.0197845",
  [MeasureProto.INFLATION_ADJUSTED_PRINCIPAL]: "1019.7845",
  [MeasureProto.MARKET_VALUE]: "1003.8505",
  [MeasureProto.YIELD_TO_MATURITY]: "0.020113",
  [MeasureProto.PRESENT_VALUE_CASHFLOWS]: "1011.0423",
  [MeasureProto.ACCRUED_INTEREST]: "5.1734",
};

function cashflow(iso: string, fv: string, couponRate?: string) {
  const cf = new CashflowProto()
    .setCashflowDate(localDate(iso))
    .setFvAmount(toDecimalProto(fv))
    .setPvAmount(toDecimalProto(fv))
    .setIndexRatio(toDecimalProto("1.0423"));
  if (couponRate) cf.setCouponRate(toDecimalProto(couponRate));
  return cf;
}

const answers = new Map<string, ValuationResponseProto>();

/** The fake valuation-service's response: the same object for the same
 * key. A projection (an assumed rate is set) gets its own values and
 * three cashflow rows; any other call with PRESENT_VALUE_CASHFLOWS one. */
export function valuationResponse(
  request: ValuationRequestProto
): ValuationResponseProto {
  const key = requestKey(request);
  const known = answers.get(key);
  if (known) return known;
  const projected = !key.endsWith("|-");
  const response = new ValuationResponseProto();
  for (const measure of request.getMeasuresList()) {
    const value = projected ? "1048.7923" : MAIN_VALUES[measure] ?? "0.423";
    response.addMeasureResults(
      new MeasureMapEntry()
        .setMeasure(measure)
        .setMeasureDecimalValue(toDecimalProto(value))
    );
  }
  if (
    request.getMeasuresList().includes(MeasureProto.PRESENT_VALUE_CASHFLOWS)
  ) {
    const rows = projected
      ? [
          cashflow("2036-01-15", "1253.11"),
          cashflow("2027-01-15", "9.62", "1.875"),
          cashflow("2036-01-15", "11.75", "1.875"),
        ]
      : [cashflow("2027-01-15", "9.56", "1.875")];
    response.setCashflowsList(rows);
  }
  answers.set(key, response);
  return response;
}

/** Every request one run sent, by service, as plain objects. */
export interface TipsRequests {
  security: unknown[];
  price: unknown[];
  valuation: unknown[];
}

export interface TipsBackendOptions {
  /** The TIPS's first open price read comes back marked truncated. */
  truncateFirstRead?: boolean;
  /** The TIPS's price reads return this many rows instead. */
  tipsRows?: PriceProto[];
  /** CPI-U's reads return these levels instead (US-488). */
  cpiRows?: PriceProto[];
}

/**
 * A fake security master, price service and valuation-service, as gRPC
 * client methods: `search` streams, `runValuation` calls back. The
 * responses each run received are kept in `received`.
 */
export function tipsBackend(options: TipsBackendOptions = {}) {
  const requests: TipsRequests = { security: [], price: [], valuation: [] };
  const received = {
    prices: [] as PriceProto[][],
    valuations: new Map<string, ValuationResponseProto>(),
  };
  const tipsId = packedSecurityId(TIPS_UUID);
  const cpiId = packedSecurityId(CPI_SERIES_UUID);
  let truncate = options.truncateFirstRead ?? false;

  function securitySearch(request: QuerySecurityRequestProto): EventEmitter {
    requests.security.push(plainRequest(request));
    const field = request
      .getSearchSecurityInput()
      ?.getFiltersList()[0]
      ?.getField();
    const found =
      field === FieldProto.IDENTIFIER
        ? [tipsSecurity()]
        : field === FieldProto.ASSET_CLASS
        ? ratesSecurities()
        : [];
    return stream([
      new QuerySecurityResponseProto().setSecurityResponseList(found),
    ]);
  }

  function priceSearch(request: QueryPriceRequestProto): EventEmitter {
    requests.price.push(plainRequest(request));
    const id = request
      .getSearchPriceInput()
      ?.getFiltersList()[0]
      ?.getFieldValuePacked()
      ?.getValue_asB64();
    const asOf = secondsOf(request.getAsOf());
    const range = request.getDateRange();
    const inRange = (p: PriceProto) => {
      const at = secondsOf(p.getAsOf());
      if (range) {
        return (
          at >= secondsOf(range.getStart()) && at <= secondsOf(range.getEnd())
        );
      }
      return request.getHorizon() ? true : at <= asOf;
    };
    const response = new QueryPriceResponseProto();
    if (id === tipsId) {
      const rows = (options.tipsRows ?? tipsPrices()).filter(inRange);
      response.setPriceResponseList(rows);
      if (truncate && !range) {
        response.setTruncated(true);
        truncate = false;
      }
      received.prices.push(rows);
    } else if (id === cpiId) {
      response.setPriceResponseList(
        (options.cpiRows ?? cpiLevels()).filter(inRange)
      );
    }
    return stream([response]);
  }

  function runValuation(request: ValuationRequestProto, ...rest: unknown[]) {
    requests.valuation.push(plainRequest(request));
    const response = valuationResponse(request);
    received.valuations.set(requestKey(request), response);
    (rest[rest.length - 1] as (e: null, r: unknown) => void)(null, response);
  }

  return { requests, received, securitySearch, priceSearch, runValuation };
}

/** Requests in a fixed order, for comparing sets of concurrent calls. */
export function sorted(requests: TipsRequests): TipsRequests {
  const order = (list: unknown[]) => {
    const key = (r: unknown) => JSON.stringify(r);
    return [...list].sort((a, b) => (key(a) < key(b) ? -1 : 1));
  };
  return {
    security: order(requests.security),
    price: order(requests.price),
    valuation: order(requests.valuation),
  };
}
