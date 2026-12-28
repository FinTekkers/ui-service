/**
 * US-500: an in-process gRPC Position service for the SOMA e2e specs, so
 * they never reach the live broker (8085) or ledger. Position/Search
 * answers by grouping: /free/soma's four data searches (the week's two
 * and the history from the recorded week
 * src/tests/fixtures/soma-2026-11-04, the mix from soma-2026-11-18) and
 * the latest-trade probe. US-507: Transaction/Search answers
 * /free/treasury-book-yield's two searches (soma-coupon-data.ts's fixture
 * trades, filtered by each request's TRANSACTION_TYPE like the ledger).
 * Every other RPC is UNIMPLEMENTED. ledger-models and grpc-js are
 * CommonJS, so they load through createRequire (this package is
 * "type": "module").
 */
import { createRequire } from "module";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";
import {
  SOMA_BOOK_YIELD_E2E_TRADES,
  buildSomaTradeTransactions,
  type SomaTradeLedgerModels,
} from "../../../src/tests/fixtures/soma-coupon-data";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  PositionService,
} = require(`${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`);
const {
  TransactionService,
} = require(`${LM}/fintekkers/services/transaction-service/transaction_service_grpc_pb.js`);
const {
  TransactionProto,
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_pb.js`);
const { PriceProto } = require(`${LM}/fintekkers/models/price/price_pb.js`);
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
const {
  QueryTransactionResponseProto,
} = require(`${LM}/fintekkers/requests/transaction/query_transaction_response_pb.js`);

const TRADE_MODELS: SomaTradeLedgerModels = {
  TransactionProto,
  TransactionTypeProto,
  PriceProto,
  ProductTypeProto,
  IdentifierProto,
  IdentifierTypeProto,
  SecurityProto: security_pb.SecurityProto,
  BondDetailsProto: security_pb.BondDetailsProto,
  LocalDateProto,
  UUID,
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
  /** The Transaction/Search calls served. */
  transactionCalls: () => number;
  close: () => Promise<void>;
}

export async function startMockSomaBroker(): Promise<MockSomaBroker> {
  const fine = decodeRecording("soma-2026-11-04.positions.json", "fine");
  const prior = decodeRecording("soma-2026-11-04.positions.json", "prior");
  const history = decodeRecording("soma-2026-11-04.history.json", "history");
  const mix = decodeRecording("soma-2026-11-18.mix.json", "mix");
  const trades = buildSomaTradeTransactions(
    SOMA_BOOK_YIELD_E2E_TRADES,
    TRADE_MODELS
  );
  const calls: number[][] = [];
  let transactions = 0;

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
  server.addService(TransactionService, {
    search(call: any) {
      transactions++;
      // Like the ledger, each search returns only its TRANSACTION_TYPE.
      let wanted: number | null = null;
      try {
        const filters =
          call.request.getSearchTransactionInput()?.getFiltersList() ?? [];
        for (const f of filters) {
          if (f.getField() === FieldProto.TRANSACTION_TYPE) {
            wanted = f.getEnumValue();
            break;
          }
        }
      } catch {
        // An unreadable filter returns every trade.
      }
      const matching =
        wanted === null
          ? trades
          : trades.filter((t: any) => {
              try {
                return t.getTransactionType() === wanted;
              } catch {
                return false;
              }
            });
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(matching)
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
    transactionCalls: () => transactions,
    close: () =>
      new Promise((resolve, reject) =>
        server.tryShutdown((err: Error | null) =>
          err ? reject(err) : resolve()
        )
      ),
  };
}
