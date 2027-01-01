/**
 * US-417: an in-process gRPC Security service for the securities e2e, so it
 * never reaches the live broker (8085) or ledger. It serves the RPCs the
 * /data/securities pages call, from src/tests/fixtures/securities-us417.ts:
 *
 *   GetFieldValues  the fixtures' distinct issuer names (the no-filter
 *                   landing fans out one search per issuer)
 *   GetByIds        by uuid list (/data/securities/<uuid>, US-419)
 *   Search          by uuid list or by the SECURITY_ISSUER_NAME filter;
 *                   otherwise every fixture. US-471: an IDENTIFIER filter
 *                   matches a security with that identifier type and value
 *                   exactly (spaces included)
 *   Delete          never deletes anything; counts the calls and fails
 *   ValidateCreateOrUpdate  US-471: the `violations` option's refusal, one
 *                   error per FieldViolationProto; none otherwise
 *   CreateOrUpdate  US-471: never writes anything; counts the calls and fails
 *   SearchCorporateActions  US-453: the `dividends` option's records for
 *                   the requested security; none otherwise. US-491: and
 *                   the `splits` option's
 *   GetPriceSeries  US-491: the `priceSeries` option's closes for the
 *                   requested security, one series per requested basis;
 *                   UNIMPLEMENTED otherwise, as before the handler existed
 *   Position/Search US-453: the `sharesHeld` option's DIRECTED_QUANTITY row
 *                   for a SECURITY_ID filter; US-472: with no SECURITY_ID
 *                   filter, the `optionPositions` rows with the requested
 *                   measures; no rows otherwise
 *   GetValuation    US-472: the `valuations` option's response for the
 *                   requested security, or UNAVAILABLE for "unavailable".
 *                   US-488: each request's as-of is recorded; with
 *                   `pricedOnAsOfDate`, the security price is dated the
 *                   as-of's date, read in its own zone (LM-707 dateIn)
 *
 * Every other RPC is UNIMPLEMENTED. ledger-models and grpc-js are CommonJS,
 * so they load through createRequire (this package is "type": "module").
 */
import { createRequire } from "module";
import type { Us453DividendModels } from "../../../src/tests/fixtures/income-us453";
import {
  buildUs472Positions,
  buildUs472Response,
  type Us472LedgerModels,
  type Us472PositionRow,
  type Us472Valuation,
} from "../../../src/tests/fixtures/options-us472";
import {
  US417_SECURITIES,
  buildUs417Proto,
  type Us417Fixture,
} from "../../../src/tests/fixtures/securities-us417";
import type { Us471Models } from "../../../src/tests/fixtures/option-us471";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  SecurityService,
} = require(`${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`);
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
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const {
  QuerySecurityResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_security_response_pb.js`);
const {
  GetFieldValuesResponseProto,
} = require(`${LM}/fintekkers/requests/security/get_field_values_response_pb.js`);
const {
  PositionService,
} = require(`${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`);
const dividend_pb = require(`${LM}/fintekkers/models/security/corporate_action/dividend_pb.js`);
const {
  SplitProto,
} = require(`${LM}/fintekkers/models/security/corporate_action/split_pb.js`);
const price_series_pb = require(`${LM}/fintekkers/models/price/price_series_pb.js`);
const {
  PriceSeriesResponseProto,
} = require(`${LM}/fintekkers/requests/price/price_series_response_pb.js`);
const {
  PositionProto,
} = require(`${LM}/fintekkers/models/position/position_pb.js`);
const {
  MeasureMapEntry,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const {
  MeasureProto,
} = require(`${LM}/fintekkers/models/position/measure_pb.js`);
const {
  QueryCorporateActionsResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_corporate_actions_response_pb.js`);
const {
  QueryPositionResponseProto,
} = require(`${LM}/fintekkers/requests/position/query_position_response_pb.js`);
const { UUIDProto } = require(`${LM}/fintekkers/models/util/uuid_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { dateIn } = require(`${LM}/wrappers/models/utils/localTimestamp.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
const {
  SummaryProto,
} = require(`${LM}/fintekkers/requests/util/errors/summary_pb.js`);
const {
  ErrorProto,
  ErrorCode,
} = require(`${LM}/fintekkers/requests/util/errors/error_pb.js`);
const {
  Message,
} = require(`${LM}/fintekkers/requests/util/errors/message_pb.js`);
const {
  FieldViolationProto,
} = require(`${LM}/fintekkers/requests/util/errors/field_violation_pb.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");
const {
  Timestamp,
} = require("google-protobuf/google/protobuf/timestamp_pb.js");
const {
  SecurityValuationResponseProto,
} = require(`${LM}/fintekkers/requests/security/security_valuation_response_pb.js`);
const valuation_response_pb = require(`${LM}/fintekkers/requests/valuation/valuation_response_pb.js`);
const {
  OptionDividendInput,
} = require(`${LM}/fintekkers/requests/valuation/product_inputs_pb.js`);
const error_pb = require(`${LM}/fintekkers/requests/util/errors/error_pb.js`);
const { PriceProto } = require(`${LM}/fintekkers/models/price/price_pb.js`);
const {
  LocalTimestampProto,
} = require(`${LM}/fintekkers/models/util/local_timestamp_pb.js`);
const {
  FieldMapEntry,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const {
  StringValue,
} = require("google-protobuf/google/protobuf/wrappers_pb.js");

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

/** US-471: the ledger-models pieces a `securities` builder gets. */
const OPTION_MODELS: Us471Models = {
  SecurityProto: security_pb.SecurityProto,
  OptionDetailsProto: security_pb.OptionDetailsProto,
  IdentifierProto,
  LocalDateProto,
  ProductTypeProto,
  IdentifierTypeProto,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

/** US-453: the ledger-models pieces a `dividends` builder gets. */
const DIVIDEND_MODELS: Us453DividendModels = {
  DividendProto: dividend_pb.DividendProto,
  DividendTaxSplitProto: dividend_pb.DividendTaxSplitProto,
  DividendTaxTypeProto: dividend_pb.DividendTaxTypeProto,
  DividendTaxSplitStatusProto: dividend_pb.DividendTaxSplitStatusProto,
  LocalDateProto,
  UUID,
  encodeDecimal,
  parseDecimalString,
};

/** US-472: the ledger-models pieces the options-us472 builders get. */
const US472_MODELS: Us472LedgerModels = {
  SecurityValuationResponseProto,
  ValuationResponseProto: valuation_response_pb.ValuationResponseProto,
  OptionInputsUsedProto: valuation_response_pb.OptionInputsUsedProto,
  OptionDividendInput,
  DividendProto: dividend_pb.DividendProto,
  MeasureMapEntry,
  SummaryProto,
  WarningProto: error_pb.WarningProto,
  Message,
  PriceProto,
  LocalTimestampProto,
  LocalDateProto,
  Timestamp,
  PositionProto,
  FieldMapEntry,
  FieldProto,
  MeasureProto,
  ErrorCode: error_pb.ErrorCode,
  encodeDecimal,
  parseDecimalString,
};

export interface MockSecurityExtras {
  /** DividendProtos by security UUID, built from the ledger-models classes. */
  dividends?: Record<string, (lm: Us453DividendModels) => any[]>;
  /** US-491: splits by security UUID; ex-date ISO, quantities as decimals. */
  splits?: Record<string, { exDate: string; from: string; to: string }[]>;
  /** US-491: GetPriceSeries closes by security UUID, the same points for
   * every requested basis. */
  priceSeries?: Record<string, { date: string; value: string }[]>;
  /** Shares held today (DIRECTED_QUANTITY) by security UUID. */
  sharesHeld?: Record<string, string>;
  /** US-472: GetValuation responses by security UUID. */
  valuations?: Record<string, Us472Valuation | "unavailable">;
  /** US-488: date the security price on the requested as-of's date. */
  pricedOnAsOfDate?: boolean;
  /** US-472: the rows of a Position/Search with no SECURITY_ID filter. */
  optionPositions?: Us472PositionRow[];
  /** US-471: more stored securities (e.g. options), built from ledger-models. */
  securities?: (lm: Us471Models) => any[];
  /** US-471: the violations ValidateCreateOrUpdate refuses every request with. */
  violations?: { field: string; message: string }[];
}

export interface MockSecurityBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** US-524: Security/Search RPCs received. */
  searchCalls(): number;
  /** Delete RPCs received (dry run or not). Must stay 0. */
  deleteCalls(): number;
  /** US-472: the security UUID of each GetValuation received. */
  valuationCalls(): string[];
  /** US-488: the as-of (seconds, nanos, zone) of each GetValuation. */
  valuationAsOfs(): { seconds: number; nanos: number; timeZone: string }[];
  /** US-472: the MeasureProto values of each Position/Search received. */
  positionMeasures(): number[][];
  /** US-471: ValidateCreateOrUpdate RPCs received. */
  validateCalls(): number;
  /** US-471: CreateOrUpdate RPCs received. Must stay 0. */
  createCalls(): number;
  close(): Promise<void>;
}

export async function startMockSecurityBroker(
  fixtures: Us417Fixture[] = Object.values(US417_SECURITIES),
  extras: MockSecurityExtras = {}
): Promise<MockSecurityBroker> {
  let deletes = 0;
  let searches = 0;
  const valuationIds: string[] = [];
  const valuationAsOfs: { seconds: number; nanos: number; timeZone: string }[] =
    [];
  const positionMeasureLists: number[][] = [];
  let validates = 0;
  let creates = 0;
  const issuers = [...new Set(fixtures.map((f) => f.issuerName))];
  const extraSecurities: any[] = extras.securities?.(OPTION_MODELS) ?? [];

  /** "type:value" of each IDENTIFIER filter (an IdentifierProto in an Any). */
  function identifierFilters(request: any): string[] {
    return (request.getSearchSecurityInput()?.getFiltersList() ?? [])
      .filter((e: any) => e.getField() === FieldProto.IDENTIFIER)
      .map((e: any) => {
        const id = IdentifierProto.deserializeBinary(
          e.getFieldValuePacked().getValue_asU8()
        );
        return `${id.getIdentifierType()}:${id.getIdentifierValue()}`;
      });
  }

  function hasIdentifiers(proto: any, wanted: string[]): boolean {
    const own = proto
      .getIdentifiersList()
      .map((id: any) => `${id.getIdentifierType()}:${id.getIdentifierValue()}`);
    return wanted.every((w) => own.includes(w));
  }

  function localDate(iso: string): any {
    const [y, m, d] = iso.split("-").map(Number);
    return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
  }

  const decimal = (s: string) => encodeDecimal(parseDecimalString(s));

  function own<T>(record: Record<string, T> | undefined, id: string) {
    return record && Object.prototype.hasOwnProperty.call(record, id)
      ? record[id]
      : undefined;
  }

  const server = new grpc.Server();
  server.addService(SecurityService, {
    search(call: any) {
      searches += 1;
      const request = call.request;
      const uuids: string[] = request
        .getUuidsList()
        .map((u: any) => UUID.fromU8Array(u.getRawUuid_asU8()).toString());
      const issuerFilters: string[] = (
        request.getSearchSecurityInput()?.getFiltersList() ?? []
      )
        .filter((e: any) => e.getField() === FieldProto.SECURITY_ISSUER_NAME)
        .map((e: any) => e.getStringValue());
      const identifiers = identifierFilters(request);
      const matches = fixtures.filter(
        (f) =>
          (uuids.length === 0 || uuids.includes(f.uuid)) &&
          issuerFilters.every((issuer) => issuer === f.issuerName)
      );
      const protos = [
        ...matches.map((f) => buildUs417Proto(f, LEDGER_MODELS)),
        ...extraSecurities.filter(
          (p) =>
            (uuids.length === 0 ||
              uuids.includes(
                UUID.fromU8Array(p.getUuid().getRawUuid_asU8()).toString()
              )) &&
            issuerFilters.every((issuer) => issuer === p.getIssuerName())
        ),
      ].filter((p) => hasIdentifiers(p, identifiers));
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(protos)
      );
      call.end();
    },
    getByIds(call: any, callback: any) {
      const uuids: string[] = call.request
        .getUuidsList()
        .map((u: any) => UUID.fromU8Array(u.getRawUuid_asU8()).toString());
      callback(
        null,
        new QuerySecurityResponseProto().setSecurityResponseList(
          fixtures
            .filter((f) => uuids.includes(f.uuid))
            .map((f) => buildUs417Proto(f, LEDGER_MODELS))
        )
      );
    },
    getFieldValues(_call: any, callback: any) {
      const values = issuers.map((issuer) => {
        const any = new Any();
        any.pack(
          new StringValue().setValue(issuer).serializeBinary(),
          "google.protobuf.StringValue"
        );
        return any;
      });
      callback(null, new GetFieldValuesResponseProto().setValuesList(values));
    },
    searchCorporateActions(call: any, callback: any) {
      const ids: string[] = call.request
        .getSecurityIdsList()
        .map((u: any) => UUID.fromU8Array(u.getRawUuid_asU8()).toString());
      const dividends = ids.flatMap((id) =>
        Object.prototype.hasOwnProperty.call(extras.dividends ?? {}, id)
          ? extras.dividends![id](DIVIDEND_MODELS)
          : []
      );
      const splits = ids.flatMap((id) =>
        (own(extras.splits, id) ?? []).map((s) =>
          new SplitProto()
            .setExDate(localDate(s.exDate))
            .setFromQuantity(decimal(s.from))
            .setToQuantity(decimal(s.to))
        )
      );
      callback(
        null,
        new QueryCorporateActionsResponseProto()
          .setDividendsList(dividends)
          .setSplitsList(splits)
      );
    },
    getPriceSeries(call: any, callback: any) {
      const id = UUID.fromU8Array(
        call.request.getSecurityId().getRawUuid_asU8()
      ).toString();
      const points = own(extras.priceSeries, id);
      if (points === undefined) {
        callback({
          code: grpc.status.UNIMPLEMENTED,
          details: "US-491 mock broker: no price series",
        });
        return;
      }
      callback(
        null,
        new PriceSeriesResponseProto()
          .setSecurityId(call.request.getSecurityId())
          .setSeriesList(
            call.request
              .getBasesList()
              .map((basis: number) =>
                new price_series_pb.PriceSeriesProto()
                  .setBasis(basis)
                  .setPointsList(
                    points.map((p) =>
                      new price_series_pb.PriceSeriesPointProto()
                        .setDate(localDate(p.date))
                        .setValue(decimal(p.value))
                    )
                  )
              )
          )
      );
    },
    getValuation(call: any, callback: any) {
      const id = UUID.fromU8Array(
        call.request.getSecurityId().getRawUuid_asU8()
      ).toString();
      valuationIds.push(id);
      const asOf = call.request.getAsofDatetime();
      valuationAsOfs.push({
        seconds: asOf?.getTimestamp()?.getSeconds() ?? NaN,
        nanos: asOf?.getTimestamp()?.getNanos() ?? NaN,
        timeZone: asOf?.getTimeZone() ?? "",
      });
      const valuation = Object.prototype.hasOwnProperty.call(
        extras.valuations ?? {},
        id
      )
        ? extras.valuations![id]
        : undefined;
      if (valuation === undefined || valuation === "unavailable") {
        callback({
          code: grpc.status.UNAVAILABLE,
          details: "US-472 mock broker: valuation unavailable",
        });
        return;
      }
      const priced =
        extras.pricedOnAsOfDate && valuation.securityPrice && asOf
          ? {
              ...valuation,
              securityPrice: {
                ...valuation.securityPrice,
                asOf: `${dateIn(asOf)}T21:00:00Z`,
              },
            }
          : valuation;
      callback(null, buildUs472Response(priced, US472_MODELS));
    },
    delete(_call: any, callback: any) {
      deletes += 1;
      callback({
        code: grpc.status.PERMISSION_DENIED,
        details: "US-417 mock broker: deletes are not allowed",
      });
    },
    validateCreateOrUpdate(_call: any, callback: any) {
      validates += 1;
      const summary = new SummaryProto();
      for (const v of extras.violations ?? []) {
        const error = new ErrorProto()
          .setCode(ErrorCode.UNKNOWN_ERROR)
          .setDetail(new Message().setMessageForUser(v.message));
        error.addViolations(
          new FieldViolationProto().setField(v.field).setMessage(v.message)
        );
        summary.addErrors(error);
      }
      callback(null, summary);
    },
    createOrUpdate(_call: any, callback: any) {
      creates += 1;
      callback({
        code: grpc.status.PERMISSION_DENIED,
        details: "US-471 mock broker: creates are not allowed",
      });
    },
  });

  server.addService(PositionService, {
    search(call: any) {
      const measures: number[] = call.request.getMeasuresList();
      positionMeasureLists.push(measures);
      const filter = (
        call.request.getFilterFields()?.getFiltersList() ?? []
      ).find((f: any) => f.getField() === FieldProto.SECURITY_ID);
      const packed = filter?.getFieldValuePacked();
      const id = packed
        ? UUID.fromU8Array(
            UUIDProto.deserializeBinary(packed.getValue()).getRawUuid_asU8()
          ).toString()
        : null;
      const shares =
        id && Object.prototype.hasOwnProperty.call(extras.sharesHeld ?? {}, id)
          ? extras.sharesHeld![id]
          : null;
      if (!filter && extras.optionPositions) {
        call.write(
          new QueryPositionResponseProto().setPositionsList(
            buildUs472Positions(extras.optionPositions, measures, US472_MODELS)
          )
        );
        call.end();
        return;
      }
      call.write(
        new QueryPositionResponseProto().setPositionsList(
          shares === null
            ? []
            : [
                new PositionProto().setMeasuresList([
                  new MeasureMapEntry()
                    .setMeasure(MeasureProto.DIRECTED_QUANTITY)
                    .setMeasureDecimalValue(
                      encodeDecimal(parseDecimalString(shares))
                    ),
                ]),
              ]
        )
      );
      call.end();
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
    searchCalls: () => searches,
    deleteCalls: () => deletes,
    valuationCalls: () => [...valuationIds],
    valuationAsOfs: () => valuationAsOfs.map((a) => ({ ...a })),
    positionMeasures: () => positionMeasureLists.map((m) => [...m]),
    validateCalls: () => validates,
    createCalls: () => creates,
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
