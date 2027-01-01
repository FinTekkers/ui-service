/**
 * US-460: an in-process gRPC broker for the /data/prices events e2e, so it
 * never reaches the live broker (8085), ledger or valuation-service. It
 * serves the RPCs the page calls, for one stock (AAPL) and one Treasury
 * note (91282CMM0):
 *
 *   Security/Search                 by IDENTIFIER filter; every fixture
 *                                   otherwise (the picker's universe)
 *   Security/GetByIds               by uuid list
 *   Security/GetPriceSeries         the stock's daily closes, per basis
 *   Security/SearchCorporateActions the stock's dividends and split
 *   Price/Search                    the note's daily stored prices
 *   Valuation/RunValuation          the note's coupon and principal rows
 *
 * `hold()` keeps the events replies (SearchCorporateActions and
 * RunValuation) back until its release function is called, so a test can
 * see the page while the events are still loading. Every other RPC is
 * UNIMPLEMENTED. ledger-models and grpc-js are CommonJS, so they load
 * through createRequire (this package is "type": "module").
 */
import { createRequire } from "module";
import {
  buildUs417Proto,
  type Us417Fixture,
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
  QuerySecurityResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_security_response_pb.js`);
const {
  QueryCorporateActionsResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_corporate_actions_response_pb.js`);
const {
  DividendProto,
} = require(`${LM}/fintekkers/models/security/corporate_action/dividend_pb.js`);
const {
  SplitProto,
} = require(`${LM}/fintekkers/models/security/corporate_action/split_pb.js`);
const {
  PriceSeriesResponseProto,
} = require(`${LM}/fintekkers/requests/price/price_series_response_pb.js`);
const {
  PriceSeriesProto,
  PriceSeriesPointProto,
} = require(`${LM}/fintekkers/models/price/price_series_pb.js`);
const { PriceProto } = require(`${LM}/fintekkers/models/price/price_pb.js`);
const {
  QueryPriceResponseProto,
} = require(`${LM}/fintekkers/requests/price/query_price_response_pb.js`);
const {
  ValuationResponseProto,
} = require(`${LM}/fintekkers/requests/valuation/valuation_response_pb.js`);
const {
  CashflowProto,
} = require(`${LM}/fintekkers/models/valuation/cashflow_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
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

export const STOCK: Us417Fixture = {
  uuid: "46000000-0000-4000-8000-000000000001",
  productType: "COMMON_STOCK",
  assetClass: "EQUITY",
  issuerName: "Apple Inc.",
  identifierType: "EXCH_TICKER",
  identifier: "AAPL",
  settlementCurrency: "USD",
};

export const BOND: Us417Fixture = {
  uuid: "46000000-0000-4000-8000-000000000002",
  productType: "TREASURY_NOTE",
  assetClass: "RATES",
  issuerName: "US Government",
  identifierType: "CUSIP",
  identifier: "91282CMM0",
  issueDate: "2025-02-18",
  datedDate: "2025-02-15",
  maturityDate: "2035-02-15",
  couponRate: "4.625",
  couponType: "FIXED",
  couponFrequency: "SEMIANNUALLY",
  faceValue: "1000",
  settlementCurrency: "USD",
};

/** Weekdays from `from` to `to`, both included, as YYYY-MM-DD. */
function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6)
      out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export const STOCK_DATES = weekdays("2020-01-02", "2026-12-21");
export const BOND_DATES = weekdays("2025-03-03", "2026-12-21");

/** AAPL's quarterly ex-dates, one stored with no amount, and the split. */
export const DIVIDENDS: [string, string | null][] = [
  ["2020-02-07", "0.77"],
  ["2020-05-08", "0.82"],
  ["2020-08-07", "0.82"],
  ["2020-11-06", "0.205"],
  ["2021-02-05", "0.205"],
  ["2021-05-07", "0.22"],
  ["2021-08-06", "0.22"],
  ["2021-11-05", "0.22"],
  ["2022-02-04", "0.22"],
  ["2022-05-06", "0.23"],
  ["2022-08-05", "0.23"],
  ["2022-11-04", "0.23"],
  ["2023-02-10", "0.23"],
  ["2023-05-12", "0.24"],
  ["2023-08-11", "0.24"],
  ["2023-11-10", "0.24"],
  ["2024-02-09", "0.24"],
  ["2024-05-10", "0.25"],
  ["2024-08-12", "0.25"],
  ["2024-11-08", "0.25"],
  ["2025-02-10", "0.25"],
  ["2025-05-12", "0.26"],
  ["2025-08-11", "0.26"],
  ["2025-11-10", "0.26"],
  ["2026-02-09", null],
  ["2026-05-11", "0.26"],
  ["2026-08-10", "0.26"],
  ["2026-11-10", "0.26"],
];
export const SPLIT_DATE = "2020-08-31";

/** Every 15 Feb and 15 Aug from the first coupon to maturity. */
export const COUPON_DATES = (() => {
  const out: string[] = [];
  for (let y = 2025; y <= 2035; y++) {
    for (const md of ["02-15", "08-15"]) {
      const d = `${y}-${md}`;
      if (d >= "2025-08-15" && d <= "2035-02-15") out.push(d);
    }
  }
  return out;
})();

const decimal = (s: string) => encodeDecimal(parseDecimalString(s));

function localDate(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
}

function uuidOf(u: any): string {
  return UUID.fromU8Array(u.getRawUuid_asU8()).toString();
}

/** A gently rising made-up close, by day index. */
/** The mock's deterministic close for row `i`. Exported for assertions. */
export const mockClose = (i: number, base: number, step: number) =>
  (base + i * step + Math.sin(i / 9) * base * 0.03).toFixed(4);

export interface MockPricesBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** Holds the events replies until the returned function is called. */
  hold(): () => void;
  /** RunValuation calls received. */
  valuationCalls(): number;
  close(): Promise<void>;
}

export async function startMockPricesBroker(): Promise<MockPricesBroker> {
  const fixtures = [STOCK, BOND];
  let gate: Promise<void> = Promise.resolve();
  let valuations = 0;

  const server = new grpc.Server();
  server.addService(SecurityService, {
    search(call: any) {
      const wanted: string[] = (
        call.request.getSearchSecurityInput()?.getFiltersList() ?? []
      )
        .filter((f: any) => f.getField() === FieldProto.IDENTIFIER)
        .map((f: any) =>
          IdentifierProto.deserializeBinary(
            f.getFieldValuePacked().getValue()
          ).getIdentifierValue()
        );
      const matches = fixtures.filter(
        (f) => wanted.length === 0 || wanted.includes(f.identifier)
      );
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(
          matches.map((f) => buildUs417Proto(f, LEDGER_MODELS))
        )
      );
      call.end();
    },
    getByIds(call: any, callback: any) {
      const uuids: string[] = call.request.getUuidsList().map(uuidOf);
      callback(
        null,
        new QuerySecurityResponseProto().setSecurityResponseList(
          fixtures
            .filter((f) => uuids.includes(f.uuid))
            .map((f) => buildUs417Proto(f, LEDGER_MODELS))
        )
      );
    },
    getPriceSeries(call: any, callback: any) {
      const id = uuidOf(call.request.getSecurityId());
      const points =
        id === STOCK.uuid
          ? STOCK_DATES.map((d, i) =>
              new PriceSeriesPointProto()
                .setDate(localDate(d))
                .setValue(decimal(mockClose(i, 70, 0.1)))
            )
          : [];
      callback(
        null,
        new PriceSeriesResponseProto().setSeriesList(
          call.request
            .getBasesList()
            .map((b: number) =>
              new PriceSeriesProto().setBasis(b).setPointsList(points)
            )
        )
      );
    },
    async searchCorporateActions(call: any, callback: any) {
      await gate;
      const ids: string[] = call.request.getSecurityIdsList().map(uuidOf);
      const stock = ids.includes(STOCK.uuid);
      const dividends = stock
        ? DIVIDENDS.map(([d, amount]) => {
            const proto = new DividendProto().setExDate(localDate(d));
            if (amount) proto.setAmount(decimal(amount));
            return proto;
          })
        : [];
      const splits = stock
        ? [
            new SplitProto()
              .setExDate(localDate(SPLIT_DATE))
              .setFromQuantity(decimal("1.000000"))
              .setToQuantity(decimal("4.000000")),
          ]
        : [];
      callback(
        null,
        new QueryCorporateActionsResponseProto()
          .setDividendsList(dividends)
          .setSplitsList(splits)
      );
    },
  });

  server.addService(PriceService, {
    search(call: any) {
      const upperS =
        call.request.getAsOf()?.getTimestamp()?.getSeconds() ?? Infinity;
      const rows = BOND_DATES.map((d, i) =>
        new PriceProto()
          .setAsOf(
            new LocalTimestampProto().setTimestamp(
              new Timestamp().setSeconds(Date.parse(`${d}T20:00:00Z`) / 1000)
            )
          )
          .setPrice(decimal(mockClose(i, 99, 0.004)))
      ).filter((p) => p.getAsOf().getTimestamp().getSeconds() <= upperS);
      call.write(new QueryPriceResponseProto().setPriceResponseList(rows));
      call.end();
    },
  });

  server.addService(ValuationService, {
    async runValuation(_call: any, callback: any) {
      valuations += 1;
      await gate;
      const rows = COUPON_DATES.map((d) =>
        new CashflowProto()
          .setCashflowDate(localDate(d))
          .setFvAmount(decimal("23.125000"))
          .setCouponRate(decimal("4.62500"))
      );
      rows.push(
        new CashflowProto()
          .setCashflowDate(localDate("2035-02-15"))
          .setFvAmount(decimal("1000.0"))
      );
      callback(null, new ValuationResponseProto().setCashflowsList(rows));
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
    hold() {
      let release!: () => void;
      gate = new Promise((r) => (release = r));
      return release;
    },
    valuationCalls: () => valuations,
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
