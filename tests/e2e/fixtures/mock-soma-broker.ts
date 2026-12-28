/**
 * US-500: an in-process gRPC Position service for the SOMA e2e specs, so
 * they never reach the live broker (8085) or ledger. Position/Search
 * answers by grouping: /free/soma's four data searches (the week's two
 * and the history from the recorded week
 * src/tests/fixtures/soma-2026-11-04, the mix from soma-2026-11-18),
 * /free/soma-coupon's one search (soma-coupon-data.ts's fixture trades),
 * and the latest-trade probe. Every other RPC is UNIMPLEMENTED.
 * ledger-models and grpc-js are CommonJS, so they load through
 * createRequire (this package is "type": "module").
 */
import { createRequire } from "module";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import {
  SOMA_COUPON_E2E_TRADES,
  buildSomaCouponPositions,
  type SomaCouponLedgerModels,
} from "../../../src/tests/fixtures/soma-coupon-data";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  PositionService,
} = require(`${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`);
const {
  PositionProto,
} = require(`${LM}/fintekkers/models/position/position_pb.js`);
const {
  FieldMapEntry,
  MeasureMapEntry,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const {
  MeasureProto,
} = require(`${LM}/fintekkers/models/position/measure_pb.js`);
const security_pb = require(`${LM}/fintekkers/models/security/security_pb.js`);
const {
  ProductTypeProto,
} = require(`${LM}/fintekkers/models/security/product_type_pb.js`);
const {
  IdentifierProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_pb.js`);
const {
  IdentifierTypeProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`);
const {
  LocalDateProto,
} = require(`${LM}/fintekkers/models/util/local_date_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");
const { pack } = require(`${LM}/wrappers/models/utils/serialization.util.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
const {
  QueryPositionResponseProto,
} = require(`${LM}/fintekkers/requests/position/query_position_response_pb.js`);

const COUPON_MODELS: SomaCouponLedgerModels = {
  PositionProto,
  FieldMapEntry,
  MeasureMapEntry,
  FieldProto,
  MeasureProto,
  ProductTypeProto,
  IdentifierProto,
  IdentifierTypeProto,
  SecurityProto: security_pb.SecurityProto,
  BondDetailsProto: security_pb.BondDetailsProto,
  LocalDateProto,
  UUID,
  Any,
  pack,
  encodeDecimal,
  parseDecimalString,
};

/** One recording's length-prefixed PositionProtos, as the UI reads them. */
function decodeRecording(file: string, key: string): any[] {
  const recording = JSON.parse(
    readFileSync(path.resolve("src/tests/fixtures", file), "utf8")
  );
  const bytes = gunzipSync(Buffer.from(recording[key].positions, "base64"));
  const out: any[] = [];
  let at = 0;
  while (at < bytes.length) {
    const length = bytes.readUInt32BE(at);
    at += 4;
    out.push(PositionProto.deserializeBinary(bytes.subarray(at, at + length)));
    at += length;
  }
  return out;
}

export interface MockSomaBroker {
  address: string;
  /** The Position/Search groupings served, in order. */
  positionCalls: () => number[][];
  close: () => Promise<void>;
}

export async function startMockSomaBroker(): Promise<MockSomaBroker> {
  const fine = decodeRecording("soma-2026-11-04.positions.json", "fine");
  const prior = decodeRecording("soma-2026-11-04.positions.json", "prior");
  const history = decodeRecording("soma-2026-11-04.history.json", "history");
  const mix = decodeRecording("soma-2026-11-18.mix.json", "mix");
  const coupon = buildSomaCouponPositions(
    SOMA_COUPON_E2E_TRADES,
    COUPON_MODELS
  );
  const calls: number[][] = [];

  const byFields: { fields: number[]; positions: any[] }[] = [
    {
      fields: [
        FieldProto.IDENTIFIER,
        FieldProto.PRODUCT_TYPE,
        FieldProto.MATURITY_DATE,
      ],
      positions: fine,
    },
    {
      fields: [FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE],
      positions: prior,
    },
    {
      fields: [
        FieldProto.TRADE_DATE,
        FieldProto.TRANSACTION_TYPE,
        FieldProto.PRODUCT_TYPE,
      ],
      positions: history,
    },
    {
      fields: [
        FieldProto.TRADE_DATE,
        FieldProto.PRODUCT_TYPE,
        FieldProto.MATURITY_DATE,
      ],
      positions: mix,
    },
    {
      fields: [
        FieldProto.TRADE_DATE,
        FieldProto.PRODUCT_TYPE,
        FieldProto.SECURITY,
      ],
      positions: coupon,
    },
    // The latest-trade probe: any rows with a trade date do.
    { fields: [FieldProto.TRADE_DATE], positions: history },
  ];

  const server = new grpc.Server();
  server.addService(PositionService, {
    search(call: any) {
      const fields: number[] = call.request.getFieldsList();
      calls.push([...fields]);
      const match = byFields.find(
        (entry) => JSON.stringify(entry.fields) === JSON.stringify(fields)
      );
      call.write(
        new QueryPositionResponseProto().setPositionsList(
          match ? match.positions : []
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
    positionCalls: () => calls.map((fields) => [...fields]),
    close: () =>
      new Promise((resolve, reject) =>
        server.tryShutdown((err: Error | null) =>
          err ? reject(err) : resolve()
        )
      ),
  };
}
