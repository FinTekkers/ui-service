/**
 * US-453: an in-process gRPC broker for the portfolio income e2e, so it
 * never reaches the live broker (8085), the ledger (8082) or the production
 * tenant. It serves the JEPI golden fixture
 * (src/tests/fixtures/income-us453.ts) and, for US-475's portfolio page,
 * a third portfolio with no dividends
 * (src/tests/fixtures/portfolio-detail-us475.ts):
 *
 *   Portfolio/Search    the three portfolios, or the one its PORTFOLIO_ID
 *                       filter names (none for an unknown id)
 *   Position/Search     a DIVIDEND_INCOME request: the income rows (no
 *                       status filter, PENDING or SETTLED, by the request's
 *                       SETTLEMENT_STATUS filter); any other request: the
 *                       holdings of the portfolio its PORTFOLIO_ID names
 *   Transaction/Search  with order_by set: the portfolio's trades, kept to
 *                       the request's TRADE_DATE <= filter, ordered and cut
 *                       to its limit, as the ledger does (LS-335); without:
 *                       the PENDING dividend credit
 *   Security/SearchCorporateActions  JEPI's dividends, the golden one's
 *                       uuid the credit's dividend_id (US-477); none for
 *                       any other security
 *
 * Every other RPC is UNIMPLEMENTED. `failIncome` fails only the
 * DIVIDEND_INCOME searches and `failPositions` only the holdings search;
 * both can also be switched with setFailures(). ledger-models and grpc-js
 * are CommonJS, so they load through createRequire (this package is
 * "type": "module").
 */
import { createRequire } from "module";
import {
  buildDividends,
  buildIncomePositions,
  buildPendingTransactions,
  US453_SECURITIES,
  type Us453DividendModels,
  type IncomeSearch,
  type Us453LedgerModels,
} from "../../../src/tests/fixtures/income-us453";
import {
  buildHoldingPositions,
  buildTrades,
  buildUs475Portfolios,
  us475Trades,
} from "../../../src/tests/fixtures/portfolio-detail-us475";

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
const {
  SecurityService,
} = require(`${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`);
const dividend_pb = require(`${LM}/fintekkers/models/security/corporate_action/dividend_pb.js`);
const {
  QueryCorporateActionsResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_corporate_actions_response_pb.js`);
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
const { UUIDProto } = require(`${LM}/fintekkers/models/util/uuid_pb.js`);
const {
  PositionFilterOperator,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const {
  TransactionOrderByProto,
} = require(`${LM}/fintekkers/requests/transaction/transaction_order_by_pb.js`);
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

/** The request's SETTLEMENT_STATUS filter value, or ALL with none. */
function searchOf(request: any): IncomeSearch {
  const filter = (request.getFilterFields()?.getFiltersList() ?? []).find(
    (f: any) => f.getField() === FieldProto.SETTLEMENT_STATUS
  );
  return filter ? filter.getStringValue() : "ALL";
}

/** A filter list's PORTFOLIO_ID EQUALS value, or null with none. */
function portfolioIdOf(filters: any[]): string | null {
  const filter = filters.find(
    (f: any) => f.getField() === FieldProto.PORTFOLIO_ID
  );
  const packed = filter?.getFieldValuePacked();
  if (!packed) return null;
  const raw = UUIDProto.deserializeBinary(packed.getValue_asU8());
  return UUID.fromU8Array(raw.getRawUuid_asU8()).toString();
}

/** A filter list's TRADE_DATE <= value as YYYY-MM-DD, or null with none. */
function tradeDateMaxOf(filters: any[]): string | null {
  const filter = filters.find(
    (f: any) =>
      f.getField() === FieldProto.TRADE_DATE &&
      f.getOperator() === PositionFilterOperator.LESS_THAN_OR_EQUALS
  );
  const packed = filter?.getFieldValuePacked();
  if (!packed) return null;
  const d = LocalDateProto.deserializeBinary(packed.getValue_asU8());
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

/** One recent-transactions Transaction/Search, as received. */
export interface RecentSearch {
  portfolioId: string | null;
  tradeDateMax: string | null;
  limit: number;
  /** TransactionOrderByProto name. */
  orderBy: string;
}

function enumName(e: Record<string, number>, value: number): string {
  return Object.keys(e).find((k) => e[k] === value) ?? String(value);
}

export interface MockIncomeBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** DIVIDEND_INCOME Position/Search requests received, by search. */
  incomeSearches(): IncomeSearch[];
  /** Recent-transactions Transaction/Search requests received. */
  recentSearches(): RecentSearch[];
  /** SearchCorporateActions requests received: their security ids. */
  corporateActionSearches(): string[][];
  setFailures(f: { income?: boolean; positions?: boolean }): void;
  close(): Promise<void>;
}

export async function startMockIncomeBroker(
  opts: { failIncome?: boolean; failPositions?: boolean } = {}
): Promise<MockIncomeBroker> {
  const searches: IncomeSearch[] = [];
  const recent: RecentSearch[] = [];
  const corporateActions: string[][] = [];
  const failures = {
    income: opts.failIncome === true,
    positions: opts.failPositions === true,
  };
  const server = new grpc.Server();
  server.addService(PortfolioService, {
    search(call: any) {
      const id = portfolioIdOf(
        call.request.getSearchPortfolioInput()?.getFiltersList() ?? []
      );
      const portfolios = buildUs475Portfolios(LEDGER_MODELS).filter(
        (p: any) =>
          id === null ||
          UUID.fromU8Array(p.getUuid().getRawUuid_asU8()).toString() === id
      );
      call.write(
        new QueryPortfolioResponseProto().setPortfolioResponseList(portfolios)
      );
      call.end();
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      const income = call.request
        .getMeasuresList()
        .includes(MeasureProto.DIVIDEND_INCOME);
      if (income) searches.push(searchOf(call.request));
      if (income ? failures.income : failures.positions) {
        call.emit("error", {
          code: grpc.status.UNAVAILABLE,
          details: `mock broker: ${
            income ? "income" : "positions"
          } unavailable`,
        });
        return;
      }
      const positions = income
        ? buildIncomePositions(searchOf(call.request), LEDGER_MODELS)
        : buildHoldingPositions(
            portfolioIdOf(
              call.request.getFilterFields()?.getFiltersList() ?? []
            ) ?? "",
            LEDGER_MODELS
          );
      call.write(new QueryPositionResponseProto().setPositionsList(positions));
      call.end();
    },
  });
  server.addService(TransactionService, {
    search(call: any) {
      const request = call.request;
      const orderBy = request.getOrderBy();
      if (orderBy === TransactionOrderByProto.TRANSACTION_ORDER_BY_UNSET) {
        call.write(
          new QueryTransactionResponseProto().setTransactionResponseList(
            buildPendingTransactions(LEDGER_MODELS)
          )
        );
        call.end();
        return;
      }
      const filters =
        request.getSearchTransactionInput()?.getFiltersList() ?? [];
      const search: RecentSearch = {
        portfolioId: portfolioIdOf(filters),
        tradeDateMax: tradeDateMaxOf(filters),
        limit: request.getLimit(),
        orderBy: enumName(TransactionOrderByProto, orderBy),
      };
      recent.push(search);
      const today = new Date().toISOString().slice(0, 10);
      const trades = us475Trades(today)
        .filter(
          (t) =>
            t.portfolioId === search.portfolioId &&
            (search.tradeDateMax === null || t.tradeDate <= search.tradeDateMax)
        )
        .sort((a, b) =>
          orderBy === TransactionOrderByProto.TRADE_DATE_NEWEST_FIRST
            ? b.tradeDate.localeCompare(a.tradeDate)
            : a.tradeDate.localeCompare(b.tradeDate)
        )
        .slice(0, search.limit > 0 ? search.limit : undefined);
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(
          buildTrades(trades, LEDGER_MODELS)
        )
      );
      call.end();
    },
  });

  server.addService(SecurityService, {
    searchCorporateActions(call: any, callback: any) {
      const ids: string[] = call.request
        .getSecurityIdsList()
        .map((u: any) => UUID.fromU8Array(u.getRawUuid_asU8()).toString());
      corporateActions.push(ids);
      const dividends = ids.includes(US453_SECURITIES.jepi.uuid)
        ? buildDividends(DIVIDEND_MODELS)
        : [];
      callback(
        null,
        new QueryCorporateActionsResponseProto().setDividendsList(dividends)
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
    incomeSearches: () => [...searches],
    recentSearches: () => [...recent],
    corporateActionSearches: () => corporateActions.map((ids) => [...ids]),
    setFailures: (f) => {
      if (f.income !== undefined) failures.income = f.income;
      if (f.positions !== undefined) failures.positions = f.positions;
    },
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
