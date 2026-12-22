/**
 * US-417: an in-process gRPC Security service for the securities e2e, so it
 * never reaches the live broker (8085) or ledger. It serves the RPCs the
 * /data/securities pages call, from src/tests/fixtures/securities-us417.ts:
 *
 *   GetFieldValues  the fixtures' distinct issuer names (the no-filter
 *                   landing fans out one search per issuer)
 *   GetByIds        by uuid list (/data/securities/<uuid>, US-419)
 *   Search          by uuid list or by the SECURITY_ISSUER_NAME filter;
 *                   otherwise every fixture
 *   Delete          never deletes anything; counts the calls and fails
 *
 * Every other RPC is UNIMPLEMENTED. ledger-models and grpc-js are CommonJS,
 * so they load through createRequire (this package is "type": "module").
 */
import { createRequire } from "module";
import {
  US417_SECURITIES,
  buildUs417Proto,
  type Us417Fixture,
} from "../../../src/tests/fixtures/securities-us417";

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
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");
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

export interface MockSecurityBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** Delete RPCs received (dry run or not). Must stay 0. */
  deleteCalls(): number;
  close(): Promise<void>;
}

export async function startMockSecurityBroker(
  fixtures: Us417Fixture[] = Object.values(US417_SECURITIES)
): Promise<MockSecurityBroker> {
  let deletes = 0;
  const issuers = [...new Set(fixtures.map((f) => f.issuerName))];

  const server = new grpc.Server();
  server.addService(SecurityService, {
    search(call: any) {
      const request = call.request;
      const uuids: string[] = request
        .getUuidsList()
        .map((u: any) => UUID.fromU8Array(u.getRawUuid_asU8()).toString());
      const issuerFilters: string[] = (
        request.getSearchSecurityInput()?.getFiltersList() ?? []
      )
        .filter((e: any) => e.getField() === FieldProto.SECURITY_ISSUER_NAME)
        .map((e: any) => e.getStringValue());
      const matches = fixtures.filter(
        (f) =>
          (uuids.length === 0 || uuids.includes(f.uuid)) &&
          issuerFilters.every((issuer) => issuer === f.issuerName)
      );
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(
          matches.map((f) => buildUs417Proto(f, LEDGER_MODELS))
        )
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
    delete(_call: any, callback: any) {
      deletes += 1;
      callback({
        code: grpc.status.PERMISSION_DENIED,
        details: "US-417 mock broker: deletes are not allowed",
      });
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
    deleteCalls: () => deletes,
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
