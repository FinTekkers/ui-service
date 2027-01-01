/**
 * US-488: an in-process gRPC broker for the picked-date e2e, so it never
 * reaches the live broker (8085), ledger, price store or valuation-service.
 * It serves what /data/curves, /data/treasury_curve and the TIPS Pricer
 * (/data/calculators?tab=tips) call, and records the as-of of each request
 * that carries one:
 *
 *   Security/GetByIds  the Treasury curve index (lookthrough) as links to
 *                      four constituents, or their bodies, by uuid
 *   Security/Search    by IDENTIFIER: the TIPS 912810RL4; by ASSET_CLASS
 *                      (the CPI-U series search): none; otherwise every
 *                      security (the Pricer's CUSIP suggestions)
 *   Price/Search       each constituent's 24 Dec 2026 price stamped 21:00Z,
 *                      and a 25 Dec row stamped 00:00Z at another price
 *   Valuation/RunCurve par, spot and forward points
 *   Valuation/RunValuation  a value for each requested measure
 *
 * Every other RPC is UNIMPLEMENTED. ledger-models and grpc-js are CommonJS,
 * so they load through createRequire (this package is "type": "module").
 */
import { createRequire } from "module";
import {
  US417_SECURITIES,
  buildUs417Proto,
} from "../../../src/tests/fixtures/securities-us417";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  SecurityService,
} = require(`${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`);
const {
  PriceService,
} = require(`${LM}/fintekkers/services/price-service/price_service_grpc_pb.js`);
const {
  ValuationService,
} = require(`${LM}/fintekkers/services/valuation-service/valuation_service_grpc_pb.js`);
const security_pb = require(`${LM}/fintekkers/models/security/security_pb.js`);
const {
  IssuanceProto,
} = require(`${LM}/fintekkers/models/security/bond/issuance_pb.js`);
const {
  IdentifierProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_pb.js`);
const {
  IdentifierTypeProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`);
const {
  ProductTypeProto,
} = require(`${LM}/fintekkers/models/security/product_type_pb.js`);
const {
  IndexTypeProto,
} = require(`${LM}/fintekkers/models/security/index/index_type_pb.js`);
const {
  CouponTypeProto,
} = require(`${LM}/fintekkers/models/security/coupon_type_pb.js`);
const {
  CouponFrequencyProto,
} = require(`${LM}/fintekkers/models/security/coupon_frequency_pb.js`);
const {
  LocalDateProto,
} = require(`${LM}/fintekkers/models/util/local_date_pb.js`);
const {
  LocalTimestampProto,
} = require(`${LM}/fintekkers/models/util/local_timestamp_pb.js`);
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const {
  MeasureProto,
} = require(`${LM}/fintekkers/models/position/measure_pb.js`);
const {
  MeasureMapEntry,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const {
  QuerySecurityResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_security_response_pb.js`);
const { PriceProto } = require(`${LM}/fintekkers/models/price/price_pb.js`);
const {
  QueryPriceResponseProto,
} = require(`${LM}/fintekkers/requests/price/query_price_response_pb.js`);
const {
  ValuationResponseProto,
} = require(`${LM}/fintekkers/requests/valuation/valuation_response_pb.js`);
const {
  CurvePointProto,
  CurveResponseProto,
  CurveResultProto,
} = require(`${LM}/fintekkers/requests/valuation/curve_response_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  decodeDecimal,
  encodeDecimal,
  parseDecimalString,
  toCanonicalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
const { stampOwn } = require(`${LM}/wrappers/util/object-types.js`);
const {
  Timestamp,
} = require("google-protobuf/google/protobuf/timestamp_pb.js");

const LEDGER_MODELS = {
  SecurityProto: security_pb.SecurityProto,
  BondDetailsProto: security_pb.BondDetailsProto,
  EquityDetailsProto: security_pb.EquityDetailsProto,
  CashDetailsProto: security_pb.CashDetailsProto,
  IssuanceProto,
  IdentifierProto,
  LocalDateProto,
  ProductTypeProto,
  IdentifierTypeProto,
  CouponTypeProto,
  CouponFrequencyProto,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

/** src/lib/indexLookthrough.ts's TREASURY_CURVE_INDEX_UUID. */
const INDEX_UUID = "8a6dba91-832a-501c-8d78-dc887e3acb30";

/** One constituent per bucket, by months to maturity from late 2026. */
const CONSTITUENTS = [
  [
    "48800000-0000-4000-8000-000000000003",
    "FIXTURE3M",
    "2026-12-17",
    "2027-03-18",
    "0",
  ],
  [
    "48800000-0000-4000-8000-000000000024",
    "FIXTURE2Y",
    "2026-11-30",
    "2028-11-30",
    "3.5",
  ],
  [
    "48800000-0000-4000-8000-000000000120",
    "FIXTURE10Y",
    "2026-11-15",
    "2036-11-15",
    "4.25",
  ],
  [
    "48800000-0000-4000-8000-000000000360",
    "912810UY2",
    "2026-11-16",
    "2056-11-15",
    "4.75",
  ],
].map(([uuid, cusip, issue, maturity, coupon]) => ({
  uuid,
  productType: coupon === "0" ? "TBILL" : "TREASURY_NOTE",
  assetClass: "RATES",
  issuerName: "US Government",
  identifierType: "CUSIP",
  identifier: cusip,
  issueDate: issue,
  datedDate: issue,
  maturityDate: maturity,
  couponRate: coupon,
  couponType: coupon === "0" ? "ZERO" : "FIXED",
  couponFrequency: "SEMIANNUALLY",
  faceValue: "100",
}));

export const TIPS = US417_SECURITIES.tips;
/** The constituents' price on 24 Dec 2026 (stamped 21:00Z) and the 25 Dec
 * row (stamped 00:00Z) a 24 Dec curve must never use. */
export const PRICE_24_DEC = "99.24";
export const PRICE_25_DEC = "99.25";

/** US-525: the mock CPI-U series, served only with `{ cpiMonths }`. */
export const CPI_UUID = "98800000-0000-4000-8000-000000000001";
export const CPI_SERIES_ID = "CUUR0000SA0";

/**
 * US-525: `count` monthly CPI closes ending Nov 2026, oldest first. Values
 * rise 0.35 a month from 300, at 3 decimals, stamped mid-month — the page
 * keeps one row per month, so each is its month's row.
 */
export function cpiMonths(count: number): { date: string; value: string }[] {
  const out: { date: string; value: string }[] = [];
  for (let i = 0; i < count; i++) {
    const total = 2026 * 12 + (11 - 1) - (count - 1 - i);
    const y = Math.floor(total / 12);
    const m = (total % 12) + 1;
    out.push({
      date: `${y}-${String(m).padStart(2, "0")}-15`,
      value: (300 + i * 0.35).toFixed(3),
    });
  }
  return out;
}

const decimal = (s: string) => encodeDecimal(parseDecimalString(s));

function uuidOf(u: any): string {
  return UUID.fromU8Array(u.getRawUuid_asU8()).toString();
}

function stamp(iso: string) {
  return new LocalTimestampProto()
    .setTimestamp(new Timestamp().setSeconds(Date.parse(iso) / 1000))
    .setTimeZone("America/New_York");
}

/** A received as-of: seconds, nanos and zone. */
export interface ReceivedAsOf {
  seconds: number;
  nanos: number;
  timeZone: string;
}

function received(ts: any): ReceivedAsOf {
  return {
    seconds: ts?.getTimestamp()?.getSeconds() ?? NaN,
    nanos: ts?.getTimestamp()?.getNanos() ?? NaN,
    timeZone: ts?.getTimeZone() ?? "",
  };
}

export interface MockAsOfBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** The as-of of each request received, by RPC, in order. */
  asOfs(rpc: "GetByIds" | "RunCurve" | "RunValuation"): ReceivedAsOf[];
  /** The clean prices of each RunCurve received. */
  curvePrices(): string[][];
  /** Forgets the requests received so far. */
  reset(): void;
  close(): Promise<void>;
}

export async function startMockAsOfBroker(
  opts: {
    /** US-525: serve one CPI-U series and this many monthly closes for it.
     * Opt-in: omitted, the broker answers exactly as before. */
    cpiMonths?: number;
  } = {}
): Promise<MockAsOfBroker> {
  const log: Record<string, ReceivedAsOf[]> = {
    GetByIds: [],
    RunCurve: [],
    RunValuation: [],
  };
  let curvePrices: string[][] = [];
  const bodies = [...CONSTITUENTS, TIPS];
  const cpiRows = opts.cpiMonths ? cpiMonths(opts.cpiMonths) : [];
  const cpiProto = () =>
    new security_pb.SecurityProto()
      .setUuid(new UUID(UUID.fromString(CPI_UUID)).toUUIDProto())
      .setAsOf(ZonedDateTime.from(new Date("2026-12-21T18:00:00Z")).toProto())
      .setProductType(ProductTypeProto.CPI_SERIES)
      .setAssetClass("RATES")
      .setIssuerName("Bureau of Labor Statistics")
      .setDescription("Consumer Price Index for All Urban Consumers")
      .setIdentifiersList([
        new IdentifierProto()
          .setIdentifierType(IdentifierTypeProto.SERIES_ID)
          .setIdentifierValue(CPI_SERIES_ID),
      ])
      .setIndexDetails(
        new security_pb.IndexDetailsProto().setIndexType(IndexTypeProto.CPI_U)
      );

  const server = new grpc.Server();
  server.addService(SecurityService, {
    getByIds(call: any, callback: any) {
      log.GetByIds.push(received(call.request.getAsOf()));
      const uuids: string[] = call.request.getUuidsList().map(uuidOf);
      const protos =
        call.request.getLookthrough() && uuids.includes(INDEX_UUID)
          ? [
              new security_pb.SecurityProto()
                .setUuid(new UUID(UUID.fromString(INDEX_UUID)).toUUIDProto())
                .setIndexDetails(
                  new security_pb.IndexDetailsProto().setConstituentsList(
                    CONSTITUENTS.map((c) =>
                      new security_pb.SecurityProto()
                        .setUuid(
                          new UUID(UUID.fromString(c.uuid)).toUUIDProto()
                        )
                        .setIsLink(true)
                    )
                  )
                ),
            ]
          : bodies
              .filter((f) => uuids.includes(f.uuid))
              .map((f) => buildUs417Proto(f, LEDGER_MODELS));
      callback(
        null,
        new QuerySecurityResponseProto().setSecurityResponseList(protos)
      );
    },
    search(call: any) {
      const filters =
        call.request.getSearchSecurityInput()?.getFiltersList() ?? [];
      const byIdentifier = filters.some(
        (f: any) => f.getField() === FieldProto.IDENTIFIER
      );
      const byAssetClass = filters.some(
        (f: any) => f.getField() === FieldProto.ASSET_CLASS
      );
      // US-525: with cpiMonths the CPI-U series answers the RATES search;
      // without it the answer stays "none", as before.
      if (byAssetClass && opts.cpiMonths) {
        call.write(
          new QuerySecurityResponseProto().setSecurityResponseList([cpiProto()])
        );
        call.end();
        return;
      }
      const found = byAssetClass ? [] : byIdentifier ? [TIPS] : bodies;
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(
          found.map((f) => buildUs417Proto(f, LEDGER_MODELS))
        )
      );
      call.end();
    },
  });

  server.addService(PriceService, {
    search(call: any) {
      const bytes = Buffer.from(call.request.serializeBinary());
      const constituent = CONSTITUENTS.some((c) =>
        bytes.includes(Buffer.from(UUID.fromString(c.uuid)))
      );
      // US-525: the CPI-U series' monthly closes, only with cpiMonths.
      const cpi =
        cpiRows.length > 0 &&
        bytes.includes(Buffer.from(UUID.fromString(CPI_UUID)));
      const rows = cpi
        ? cpiRows.map((m) =>
            new PriceProto()
              .setAsOf(stamp(`${m.date}T12:00:00Z`))
              .setPrice(decimal(m.value))
          )
        : constituent
        ? [
            new PriceProto()
              .setAsOf(stamp("2026-12-25T00:00:00Z"))
              .setPrice(decimal(PRICE_25_DEC)),
            new PriceProto()
              .setAsOf(stamp("2026-12-24T21:00:00Z"))
              .setPrice(decimal(PRICE_24_DEC)),
          ]
        : [];
      call.write(new QueryPriceResponseProto().setPriceResponseList(rows));
      call.end();
    },
  });

  server.addService(ValuationService, {
    runCurve(call: any, callback: any) {
      log.RunCurve.push(received(call.request.getAsofDatetime()));
      curvePrices.push(
        call.request
          .getCurveInputsList()
          .map((i: any) => toCanonicalString(decodeDecimal(i.getCleanPrice())))
      );
      const point = (tenor: string, y: string) =>
        new CurvePointProto().setTenor(decimal(tenor)).setYield(decimal(y));
      const forward = (from: string, to: string, y: string) =>
        new CurvePointProto()
          .setFromTenor(decimal(from))
          .setToTenor(decimal(to))
          .setYield(decimal(y));
      const types: number[] = call.request.getCurveTypesList();
      const results = types.map((type) =>
        new CurveResultProto()
          .setCurveType(type)
          .setPointsList(
            type === MeasureProto.FORWARD_YIELD
              ? [forward("0", "1", "0.041"), forward("1", "2", "0.042")]
              : [
                  point("0.25", "0.040"),
                  point("2", "0.041"),
                  point("10", "0.043"),
                  point("30", "0.045"),
                ]
          )
      );
      callback(
        null,
        stampOwn(new CurveResponseProto()).setCurveResultsList(results)
      );
    },
    runValuation(call: any, callback: any) {
      log.RunValuation.push(received(call.request.getAsofDatetime()));
      callback(
        null,
        stampOwn(new ValuationResponseProto()).setMeasureResultsList(
          call.request
            .getMeasuresList()
            .map((m: number) =>
              new MeasureMapEntry()
                .setMeasure(m)
                .setMeasureDecimalValue(decimal("1.0123"))
            )
        )
      );
    },
  });

  const port: number = await new Promise((resolve, reject) =>
    server.bindAsync(
      "127.0.0.1:0",
      grpc.ServerCredentials.createInsecure(),
      (err: Error | null, bound: number) => (err ? reject(err) : resolve(bound))
    )
  );
  return {
    address: `127.0.0.1:${port}`,
    asOfs: (rpc) => [...log[rpc]],
    curvePrices: () => curvePrices.map((p) => [...p]),
    reset() {
      for (const key of Object.keys(log)) log[key] = [];
      curvePrices = [];
    },
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
