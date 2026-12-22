/**
 * US-428: an in-process gRPC broker for the campaign statement and the
 * positions strategy view e2e, so it never reaches the live broker (8085),
 * the ledger (8082) or the production tenant. It serves:
 *
 *   Transaction/Search  the campaign's six flows, or none for the empty
 *                       campaign's trade name (EMPTY_TRADE_NAME)
 *   Position/Search     the campaign's totals when the request filters on
 *                       STRATEGY; otherwise a small book for /data/positions,
 *                       with a STRATEGY value on each row when asked for it
 *
 * Every other RPC is UNIMPLEMENTED (the positions page's portfolio list
 * falls back to empty). ledger-models and grpc-js are CommonJS, so they
 * load through createRequire (this package is "type": "module").
 */
import { createRequire } from "module";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const grpc = require("@grpc/grpc-js");
const {
  TransactionService,
} = require(`${LM}/fintekkers/services/transaction-service/transaction_service_grpc_pb.js`);
const {
  PositionService,
} = require(`${LM}/fintekkers/services/position-service/position_service_grpc_pb.js`);
const {
  TransactionProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_pb.js`);
const {
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_type_pb.js`);
const {
  StrategyProto,
  StrategyRoleProto,
} = require(`${LM}/fintekkers/models/strategy/strategy_pb.js`);
const {
  StrategyAllocationProto,
  MapFieldEntry,
} = require(`${LM}/fintekkers/models/strategy/strategy_allocation_pb.js`);
const {
  LocalDateProto,
} = require(`${LM}/fintekkers/models/util/local_date_pb.js`);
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
const {
  QueryTransactionResponseProto,
} = require(`${LM}/fintekkers/requests/transaction/query_transaction_response_pb.js`);
const {
  QueryPositionResponseProto,
} = require(`${LM}/fintekkers/requests/position/query_position_response_pb.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);

export const CAMPAIGN_PORTFOLIO_ID = "6f1c2a4e-8b3d-4c5e-9f60-7a1b2c3d4e5f";
export const CAMPAIGN_STRATEGY = "Gift Grove";
export const CAMPAIGN_TRADE_NAME = "GG-2026-Q4";
export const EMPTY_TRADE_NAME = "GG-2027-Q1";

const decimal = (value: string) => encodeDecimal(parseDecimalString(value));

/** The campaign's flows as the page shows them: date, type, role, amount. */
export const CAMPAIGN_FLOWS: [string, string, string, string][] = [
  ["2026-12-01", "DEPOSIT", "Customer principal", "100.00"],
  ["2026-12-01", "DEPOSIT", "Business income", "2.00"],
  ["2026-12-01", "FEE", "Business income", "-0.59"],
  ["2026-12-04", "BUY", "Customer principal", "250.00"],
  ["2026-12-19", "DEPOSIT", "Business income", "1.12"],
  ["2026-12-20", "WITHDRAWAL", "Customer principal", "-250.00"],
];

/** Position/Search's totals: label and DIRECTED_QUANTITY, as sent. */
export const CAMPAIGN_TOTALS: [string, string][] = [
  ["USD Cash", "248.750000001"],
  ["TBIL", "4.9625"],
];

/** /data/positions' book: description and strategy. */
export const POSITIONS_BOOK: [string, string][] = [
  ["USD Cash", "Customer principal"],
  ["TBIL", "Customer principal"],
  ["USD Cash (income)", "Business income"],
];

const ROLES: Record<string, number> = {
  "Customer principal": StrategyRoleProto.CUSTOMER_PRINCIPAL,
  "Business income": StrategyRoleProto.BUSINESS_INCOME,
};

function flowProto([date, type, role, amount]: [
  string,
  string,
  string,
  string
]) {
  const [year, month, day] = date.split("-").map(Number);
  const strategy = new StrategyProto()
    .setStrategyName(CAMPAIGN_STRATEGY)
    .setRole(ROLES[role]);
  return new TransactionProto()
    .setAsOf(ZonedDateTime.now().toProto())
    .setTradeDate(
      new LocalDateProto().setYear(year).setMonth(month).setDay(day)
    )
    .setTransactionType(TransactionTypeProto[type])
    .setQuantity(decimal(amount))
    .setTradeName(CAMPAIGN_TRADE_NAME)
    .setStrategyAllocation(
      new StrategyAllocationProto().setAllocationsList([
        new MapFieldEntry().setKey(strategy).setValue(decimal("1")),
      ])
    );
}

function positionProto(
  description: string,
  quantity: string,
  strategy: string | null
) {
  const fields = [
    new FieldMapEntry()
      .setField(FieldProto.SECURITY_DESCRIPTION)
      .setStringValue(description),
  ];
  if (strategy !== null) {
    fields.push(
      new FieldMapEntry().setField(FieldProto.STRATEGY).setStringValue(strategy)
    );
  }
  return new PositionProto()
    .setFieldsList(fields)
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(decimal(quantity)),
    ]);
}

function stringFilter(filters: any[], field: number): string | undefined {
  return filters.find((e: any) => e.getField() === field)?.getStringValue();
}

export interface MockCampaignBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  close(): Promise<void>;
}

export async function startMockCampaignBroker(): Promise<MockCampaignBroker> {
  const server = new grpc.Server();
  server.addService(TransactionService, {
    search(call: any) {
      const filters =
        call.request.getSearchTransactionInput()?.getFiltersList() ?? [];
      const empty =
        stringFilter(filters, FieldProto.TRADE_NAME) === EMPTY_TRADE_NAME;
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(
          empty ? [] : CAMPAIGN_FLOWS.map(flowProto)
        )
      );
      call.end();
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      const filters = call.request.getFilterFields()?.getFiltersList() ?? [];
      const withStrategy = call.request
        .getFieldsList()
        .includes(FieldProto.STRATEGY);
      const positions =
        stringFilter(filters, FieldProto.STRATEGY) !== undefined
          ? CAMPAIGN_TOTALS.map(([label, qty]) =>
              positionProto(label, qty, null)
            )
          : POSITIONS_BOOK.map(([label, strategy], i) =>
              positionProto(
                label,
                `${i + 1}.00`,
                withStrategy ? strategy : null
              )
            );
      call.write(new QueryPositionResponseProto().setPositionsList(positions));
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
    close: () =>
      new Promise<void>((resolve) => server.tryShutdown(() => resolve())),
  };
}
