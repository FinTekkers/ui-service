/**
 * US-453: an in-process gRPC broker for the portfolios-page income e2e, so
 * it never reaches the live broker (8085), the ledger (8082) or the
 * production tenant. It serves the JEPI golden fixture
 * (src/tests/fixtures/income-us453.ts):
 *
 *   Portfolio/Search    the two golden portfolios
 *   Position/Search     DIVIDEND_INCOME rows: no status filter, PENDING or
 *                       SETTLED, by the request's SETTLEMENT_STATUS filter
 *   Transaction/Search  the PENDING dividend credit
 *
 * Every other RPC is UNIMPLEMENTED. `failIncome` makes every Position/Search
 * fail, for the card's unavailable state. ledger-models and grpc-js are
 * CommonJS, so they load through createRequire (this package is
 * "type": "module").
 */
import { createRequire } from "module";
import {
  buildIncomePositions,
  buildPendingTransactions,
  buildPortfolios,
  type IncomeSearch,
  type Us453LedgerModels,
} from "../../../src/tests/fixtures/income-us453";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  PortfolioService,
} = require(`${LM}/fintekkers/services/portfolio-service/portfolio_service_grpc_pb.js`);
const {
  PositionService,
} = require(`${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`);
const {
  TransactionService,
} = require(`${LM}/fintekkers/services/transaction-service/transaction_service_grpc_pb.js`);
const position_pb = require(`${LM}/fintekkers/models/position/position_pb.js`);
const util_pb = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const {
  MeasureProto,
} = require(`${LM}/fintekkers/models/position/measure_pb.js`);
const security_pb = require(`${LM}/fintekkers/models/security/security_pb.js`);
const {
  IdentifierProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_pb.js`);
const {
  ProductTypeProto,
} = require(`${LM}/fintekkers/models/security/product_type_pb.js`);
const {
  IdentifierTypeProto,
} = require(`${LM}/fintekkers/models/security/identifier/identifier_type_pb.js`);
const {
  PortfolioProto,
} = require(`${LM}/fintekkers/models/portfolio/portfolio_pb.js`);
const {
  TransactionProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_pb.js`);
const {
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_type_pb.js`);
const {
  SettlementStatusProto,
} = require(`${LM}/fintekkers/models/transaction/settlement_status_pb.js`);
const {
  LocalDateProto,
} = require(`${LM}/fintekkers/models/util/local_date_pb.js`);
const {
  QueryPortfolioResponseProto,
} = require(`${LM}/fintekkers/requests/portfolio/query_portfolio_response_pb.js`);
const {
  QueryPositionResponseProto,
} = require(`${LM}/fintekkers/requests/position/query_position_response_pb.js`);
const {
  QueryTransactionResponseProto,
} = require(`${LM}/fintekkers/requests/transaction/query_transaction_response_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");

const LEDGER_MODELS: Us453LedgerModels = {
  PositionProto: position_pb.PositionProto,
  FieldMapEntry: util_pb.FieldMapEntry,
  MeasureMapEntry: util_pb.MeasureMapEntry,
  FieldProto,
  MeasureProto,
  SecurityProto: security_pb.SecurityProto,
  IdentifierProto,
  ProductTypeProto,
  IdentifierTypeProto,
  PortfolioProto,
  TransactionProto,
  TransactionTypeProto,
  SettlementStatusProto,
  LocalDateProto,
  Any,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

/** The request's SETTLEMENT_STATUS filter value, or ALL with none. */
function searchOf(request: any): IncomeSearch {
  const filter = (request.getFilterFields()?.getFiltersList() ?? []).find(
    (f: any) => f.getField() === FieldProto.SETTLEMENT_STATUS
  );
  return filter ? filter.getStringValue() : "ALL";
}

export interface MockIncomeBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** Position/Search requests received, by search. */
  incomeSearches(): IncomeSearch[];
  close(): Promise<void>;
}

export async function startMockIncomeBroker(
  opts: { failIncome?: boolean } = {}
): Promise<MockIncomeBroker> {
  const searches: IncomeSearch[] = [];
  const server = new grpc.Server();
  server.addService(PortfolioService, {
    search(call: any) {
      call.write(
        new QueryPortfolioResponseProto().setPortfolioResponseList(
          buildPortfolios(LEDGER_MODELS)
        )
      );
      call.end();
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      const search = searchOf(call.request);
      searches.push(search);
      if (opts.failIncome) {
        call.emit("error", {
          code: grpc.status.UNAVAILABLE,
          details: "US-453 mock broker: income unavailable",
        });
        return;
      }
      call.write(
        new QueryPositionResponseProto().setPositionsList(
          buildIncomePositions(search, LEDGER_MODELS)
        )
      );
      call.end();
    },
  });
  server.addService(TransactionService, {
    search(call: any) {
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(
          buildPendingTransactions(LEDGER_MODELS)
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
    incomeSearches: () => [...searches],
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
