/**
 * US-473: an in-process gRPC broker for the option event forms on
 * /data/transactions, so neither the Vitest action tests nor the e2e ever
 * reach the live broker (8085), the ledger (8082) or the production tenant.
 * It serves:
 *
 *   Transaction/ValidateCreateOrUpdate  a clean SummaryProto, or one error
 *                       carrying `refusal` as its message for the user
 *   Transaction/CreateOrUpdate  echoes the transaction back with its uuid,
 *                       or fails with `createError` (e.g. UNAVAILABLE)
 *   Both refuse, as the ledger does, a transaction (parent or child) with no
 *   price: NO_PRICE as the summary's error, or INVALID_ARGUMENT on create.
 *   Transaction/Search  with a portfolio and SECURITY_ID filter, the
 *                       option's trades in OPTION_TRADES; else no
 *                       transactions (the page's list)
 *   Position/Search     with a SECURITY_ID filter, the option's TAX_LOT lots
 *                       in OPTION_LOTS, open date and DIRECTED_QUANTITY only
 *                       (no PRICE, as the real ledger sends for this query);
 *                       with only the portfolio, its open positions
 *                       (OPEN_POSITIONS) with the SECURITY field; with no
 *                       portfolio or security filter (US-474's expired
 *                       options query), EXPIRED_POSITIONS with LS-332's
 *                       status warnings, less any option CreateOrUpdate has
 *                       booked since the last reset; with a PRODUCT_TYPE
 *                       EQUALS filter, only positions of that product type
 *                       (EQUITY_VANILLA: the options, not AMZN stock)
 *   Security/GetByIds   the AMZN options, the x10 twin, AMZN and USD by uuid
 *   Security/Search     USD for the IDENTIFIER filter CASH "USD", and the
 *                       options whose OSI symbol is asked for
 *   Portfolio/Search    the demo portfolio
 *
 * Every request is kept in `log`, in order. ledger-models and grpc-js are
 * CommonJS, so they load through createRequire (this package is
 * "type": "module").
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
  SecurityService,
} = require(`${LM}/fintekkers/services/security-service/security_service_grpc_pb.js`);
const {
  PortfolioService,
} = require(`${LM}/fintekkers/services/portfolio-service/portfolio_service_grpc_pb.js`);
const {
  SecurityProto,
  OptionDetailsProto,
  CashDetailsProto,
} = require(`${LM}/fintekkers/models/security/security_pb.js`);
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
  PortfolioProto,
} = require(`${LM}/fintekkers/models/portfolio/portfolio_pb.js`);
const {
  LocalDateProto,
} = require(`${LM}/fintekkers/models/util/local_date_pb.js`);
const { UUIDProto } = require(`${LM}/fintekkers/models/util/uuid_pb.js`);
const { PriceProto } = require(`${LM}/fintekkers/models/price/price_pb.js`);
const {
  TransactionProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_pb.js`);
const {
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_type_pb.js`);
const {
  PositionEffectProto,
} = require(`${LM}/fintekkers/models/transaction/position_effect_pb.js`);
const {
  PositionProto,
} = require(`${LM}/fintekkers/models/position/position_pb.js`);
const {
  FieldMapEntry,
  MeasureMapEntry,
  PositionFilterOperator,
} = require(`${LM}/fintekkers/models/position/position_util_pb.js`);
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const {
  MeasureProto,
} = require(`${LM}/fintekkers/models/position/measure_pb.js`);
const {
  QueryTransactionResponseProto,
} = require(`${LM}/fintekkers/requests/transaction/query_transaction_response_pb.js`);
const {
  CreateTransactionResponseProto,
} = require(`${LM}/fintekkers/requests/transaction/create_transaction_response_pb.js`);
const {
  QueryPositionResponseProto,
} = require(`${LM}/fintekkers/requests/position/query_position_response_pb.js`);
const {
  QuerySecurityResponseProto,
} = require(`${LM}/fintekkers/requests/security/query_security_response_pb.js`);
const {
  QueryPortfolioResponseProto,
} = require(`${LM}/fintekkers/requests/portfolio/query_portfolio_response_pb.js`);
const {
  SummaryProto,
} = require(`${LM}/fintekkers/requests/util/errors/summary_pb.js`);
const {
  ErrorProto,
  WarningProto,
  ErrorCode,
} = require(`${LM}/fintekkers/requests/util/errors/error_pb.js`);
const {
  Message,
} = require(`${LM}/fintekkers/requests/util/errors/message_pb.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");
const {
  StringValue,
} = require("google-protobuf/google/protobuf/wrappers_pb.js");
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);
const { ZonedDateTime } = require(`${LM}/wrappers/models/utils/datetime.js`);
const {
  encodeDecimal,
  parseDecimalString,
} = require(`${LM}/wrappers/models/utils/decimal.js`);

export const PORTFOLIO_ID = "47300000-0000-4000-8000-0000000000f1";
export const PORTFOLIO_NAME = "Demo portfolio";
export const AMZN_ID = "47300000-0000-4000-8000-0000000000a1";
export const USD_ID = "47300000-0000-4000-8000-0000000000c1";
/** AMZN 16 Oct 2026 265 call, multiplier 100. */
export const OPTION_ID = "47300000-0000-4000-8000-0000000000b1";
export const OPTION_OSI = "AMZN  261016C00265000";
/** The same call with multiplier 10, as an adjusted option (root AMZN1). */
export const OPTION_X10_ID = "47300000-0000-4000-8000-0000000000b2";
export const OPTION_X10_OSI = "AMZN1 261016C00265000";
/** AMZN 16 Oct 2026 270 call: a long and short lots open together. */
export const OPTION_MIX_ID = "47300000-0000-4000-8000-0000000000b3";
export const OPTION_MIX_OSI = "AMZN  261016C00270000";
/** US-474: AMZN 16 Oct 2026 250 call, held (long 2, bought at 3.00). */
export const OPTION_LONG_ID = "47300000-0000-4000-8000-0000000000b4";
export const OPTION_LONG_OSI = "AMZN  261016C00250000";
/** US-474: AMZN 16 Oct 2026 270 put, written (short 5). */
export const OPTION_PUT_ID = "47300000-0000-4000-8000-0000000000b5";
export const OPTION_PUT_OSI = "AMZN  261016P00270000";

/**
 * The open TAX_LOT lots per option in the demo portfolio: open date and
 * DIRECTED_QUANTITY, listed newest first. No price: the opening trades in
 * OPTION_TRADES carry it.
 *
 * - OPTION_ID: three calls written at 1.00, 1.20 and 1.42, then one more at
 *   1.50 on 2026-10-20, after the events the tests book on 2026-10-15.
 * - OPTION_MIX_ID: 2 held (bought at 3.00 on 2026-09-02); on 2026-09-10, 2
 *   written at 1.10 then 3 at 1.30, of which a buy-back on 2026-09-12 closed
 *   3 (FIFO: the 1.10 two and one 1.30), leaving 2 at 1.30; 1 more written
 *   at 1.60 on 2026-09-20.
 */
export const OPTION_LOTS: Record<string, [string, string][]> = {
  [OPTION_ID]: [
    ["2026-10-20", "-1"],
    ["2026-09-21", "-1"],
    ["2026-09-08", "-1"],
    ["2026-09-01", "-1"],
  ],
  [OPTION_MIX_ID]: [
    ["2026-09-20", "-1"],
    ["2026-09-10", "-2"],
    ["2026-09-02", "2"],
  ],
  [OPTION_LONG_ID]: [["2026-09-02", "2"]],
  [OPTION_PUT_ID]: [["2026-09-03", "-5"]],
};

/**
 * The option's trades in the demo portfolio, as Transaction search returns
 * them (not in order): trade date, as_of, type, position_effect, price per
 * share and contracts.
 */
export const OPTION_TRADES: Record<
  string,
  [string, string, "BUY" | "SELL", "OPEN" | "CLOSE" | "", string, string][]
> = {
  [OPTION_ID]: [
    ["2026-10-20", "2026-10-20T15:00:00Z", "SELL", "OPEN", "1.50", "1"],
    ["2026-09-21", "2026-09-21T15:00:00Z", "SELL", "OPEN", "1.42", "1"],
    ["2026-09-01", "2026-09-01T15:00:00Z", "SELL", "OPEN", "1.00", "1"],
    ["2026-09-08", "2026-09-08T15:00:00Z", "SELL", "OPEN", "1.20", "1"],
  ],
  [OPTION_MIX_ID]: [
    ["2026-09-20", "2026-09-20T15:00:00Z", "SELL", "OPEN", "1.60", "1"],
    ["2026-09-12", "2026-09-12T15:00:00Z", "BUY", "CLOSE", "0.50", "3"],
    ["2026-09-10", "2026-09-10T15:00:00Z", "SELL", "OPEN", "1.30", "3"],
    ["2026-09-10", "2026-09-10T14:00:00Z", "SELL", "OPEN", "1.10", "2"],
    ["2026-09-02", "2026-09-02T15:00:00Z", "BUY", "", "3.00", "2"],
  ],
  [OPTION_LONG_ID]: [
    ["2026-09-02", "2026-09-02T15:00:00Z", "BUY", "", "3.00", "2"],
  ],
  [OPTION_PUT_ID]: [
    ["2026-09-03", "2026-09-03T15:00:00Z", "SELL", "OPEN", "2.10", "5"],
  ],
};

const decimal = (value: string) => encodeDecimal(parseDecimalString(value));
const uuid = (id: string) => new UUID(UUID.fromString(id)).toUUIDProto();
const idOf = (proto: any) =>
  UUID.fromU8Array(proto.getRawUuid_asU8()).toString();

/** The ledger's refusal of a transaction with no price. */
export const NO_PRICE = "price is required for transaction creation";

/** True when `tx`, or any child of it, has no price. */
function unpriced(tx: any): boolean {
  if (!tx) return false;
  return (
    !tx.hasPrice() ||
    tx.getChildtransactionsList().some((child: any) => unpriced(child))
  );
}

function localDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new LocalDateProto().setYear(year).setMonth(month).setDay(day);
}

function identifier(type: number, value: string) {
  return new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value);
}

/** One as_of for every security served, so each lookup returns the same proto. */
const AS_OF = ZonedDateTime.now().toProto();

function security(id: string) {
  return new SecurityProto().setUuid(uuid(id)).setAsOf(AS_OF.cloneMessage());
}

function option(
  id: string,
  multiplier: string,
  osi: string,
  strike = "265",
  type: "CALL" | "PUT" = "CALL"
) {
  const details = new OptionDetailsProto()
    .setOptionType(OptionDetailsProto.OptionType[type])
    .setStrike(decimal(strike))
    .setExpiryDate(localDate("2026-10-16"))
    .setExerciseStyle(OptionDetailsProto.ExerciseStyle.AMERICAN)
    .setMultiplier(decimal(multiplier))
    .setSettlementType(OptionDetailsProto.SettlementType.PHYSICAL)
    .setUnderlier(new SecurityProto().setIsLink(true).setUuid(uuid(AMZN_ID)))
    .setRootSymbol("AMZN")
    .setUnderlierProductType(ProductTypeProto.COMMON_STOCK);
  return security(id)
    .setProductType(ProductTypeProto.EQUITY_VANILLA)
    .setIssuerName("AMZN option")
    .setIdentifiersList([identifier(IdentifierTypeProto.OSI, osi)])
    .setOptionDetails(details);
}

const SECURITIES: Record<string, () => any> = {
  [OPTION_ID]: () => option(OPTION_ID, "100", OPTION_OSI),
  [OPTION_X10_ID]: () => option(OPTION_X10_ID, "10", OPTION_X10_OSI),
  [OPTION_MIX_ID]: () => option(OPTION_MIX_ID, "100", OPTION_MIX_OSI, "270"),
  [OPTION_LONG_ID]: () => option(OPTION_LONG_ID, "100", OPTION_LONG_OSI, "250"),
  [OPTION_PUT_ID]: () =>
    option(OPTION_PUT_ID, "100", OPTION_PUT_OSI, "270", "PUT"),
  [AMZN_ID]: () =>
    security(AMZN_ID)
      .setProductType(ProductTypeProto.COMMON_STOCK)
      .setIssuerName("AMZN")
      .setIdentifiersList([
        identifier(IdentifierTypeProto.EXCH_TICKER, "AMZN"),
      ]),
  [USD_ID]: () =>
    security(USD_ID)
      .setProductType(ProductTypeProto.CURRENCY)
      .setIssuerName("USD")
      .setCashDetails(new CashDetailsProto().setCashId("USD"))
      .setIdentifiersList([identifier(IdentifierTypeProto.CASH, "USD")]),
};

/**
 * The demo portfolio's open positions (TRANSACTION, by SECURITY): short 4 of
 * the AMZN call (the lots above) and long 300 AMZN stock, which is no
 * option. No long option, so the exercise picker is empty.
 */
export const OPEN_POSITIONS: [string, string][] = [
  [OPTION_ID, "-4"],
  [AMZN_ID, "300"],
];

export const AWAITING_TEXT = "expired, awaiting exercise";
export const CLOSE_MISSING_TEXT = "underlier close missing for 16 Oct 2026";

/**
 * US-474: the positions the expired options query returns, one per option
 * in the demo portfolio (TRANSACTION, by PORTFOLIO_ID, PORTFOLIO_NAME,
 * SECURITY_ID and SECURITY): option, DIRECTED_QUANTITY and LS-332's status
 * on MARKET_VALUE (code and text), or none.
 *
 * - OPTION_ID short 3 (its 3 lots open on the 16 Oct expiry), awaiting
 * - OPTION_LONG_ID long 2, awaiting
 * - OPTION_PUT_ID short 5, awaiting
 * - OPTION_X10_ID short 1, underlier close missing: not listed
 * - OPTION_MIX_ID short 1, no status: not listed
 * - AMZN stock, long 300: not listed
 */
export const EXPIRED_POSITIONS: [
  string,
  string,
  { code: "EXPIRED" | "MISSING_INPUT"; text: string } | null
][] = [
  [OPTION_ID, "-3", { code: "EXPIRED", text: AWAITING_TEXT }],
  [OPTION_LONG_ID, "2", { code: "EXPIRED", text: AWAITING_TEXT }],
  [OPTION_PUT_ID, "-5", { code: "EXPIRED", text: AWAITING_TEXT }],
  [OPTION_X10_ID, "-1", { code: "MISSING_INPUT", text: CLOSE_MISSING_TEXT }],
  [OPTION_MIX_ID, "-1", null],
  [AMZN_ID, "300", null],
];

function packed(field: number, message: any) {
  return new FieldMapEntry()
    .setField(field)
    .setFieldValuePacked(new Any().setValue(message.serializeBinary()));
}

function lotProto([openDate, quantity]: [string, string]) {
  return new PositionProto()
    .setFieldsList([packed(FieldProto.TAX_LOT_OPEN_DATE, localDate(openDate))])
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(decimal(quantity)),
    ]);
}

function tradeProto(
  securityId: string,
  [
    tradeDate,
    asOf,
    type,
    effect,
    price,
    quantity,
  ]: (typeof OPTION_TRADES)[string][number]
) {
  return new TransactionProto()
    .setUuid(UUID.random().toUUIDProto())
    .setAsOf(ZonedDateTime.from(new Date(asOf)).toProto())
    .setPortfolio(
      new PortfolioProto().setIsLink(true).setUuid(uuid(PORTFOLIO_ID))
    )
    .setSecurity(new SecurityProto().setIsLink(true).setUuid(uuid(securityId)))
    .setTransactionType(TransactionTypeProto[type])
    .setPositionEffect(
      effect
        ? PositionEffectProto[effect]
        : PositionEffectProto.POSITION_EFFECT_UNSPECIFIED
    )
    .setQuantity(decimal(quantity))
    .setPrice(new PriceProto().setPrice(decimal(price)))
    .setTradeDate(localDate(tradeDate))
    .setSettlementDate(localDate(tradeDate));
}

function openPositionProto([id, quantity]: [string, string]) {
  return new PositionProto()
    .setFieldsList([packed(FieldProto.SECURITY, SECURITIES[id]())])
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(decimal(quantity)),
    ]);
}

function expiredPositionProto([
  id,
  quantity,
  status,
]: (typeof EXPIRED_POSITIONS)[number]) {
  const position = new PositionProto()
    .setFieldsList([
      packed(FieldProto.PORTFOLIO_ID, uuid(PORTFOLIO_ID)),
      new FieldMapEntry()
        .setField(FieldProto.PORTFOLIO_NAME)
        .setStringValue(PORTFOLIO_NAME),
      packed(FieldProto.SECURITY_ID, uuid(id)),
      packed(FieldProto.SECURITY, SECURITIES[id]()),
    ])
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(decimal(quantity)),
    ]);
  if (status) {
    position.setWarningsList([
      new WarningProto()
        .setCode(ErrorCode[status.code])
        .setMeasure(MeasureProto.MARKET_VALUE)
        .setDetail(new Message().setMessageForUser(status.text)),
    ]);
  }
  return position;
}

/** The UUID value of each `field` filter in a position or security filter. */
function uuidFilters(filters: any[], field: number): string[] {
  return filters
    .filter((e: any) => e.getField() === field)
    .map((e: any) =>
      idOf(UUIDProto.deserializeBinary(e.getFieldValuePacked().getValue()))
    );
}

/** The string value of each `field` EQUALS filter (packed StringValue). */
function stringFilters(filters: any[], field: number): string[] {
  return filters
    .filter(
      (e: any) =>
        e.getField() === field &&
        e.getOperator() === PositionFilterOperator.EQUALS
    )
    .map((e: any) =>
      StringValue.deserializeBinary(
        e.getFieldValuePacked().getValue_asU8()
      ).getValue()
    );
}

/** ProductTypeProto value → name, e.g. EQUITY_VANILLA. */
const ProductTypeName: Record<number, string> = Object.fromEntries(
  Object.entries(ProductTypeProto).map(([name, value]) => [value, name])
);

export interface LoggedRequest {
  rpc:
    | "Validate"
    | "CreateOrUpdate"
    | "Transaction/Search"
    | "Position/Search"
    | "Security/GetByIds"
    | "Security/Search"
    | "Portfolio/Search"
    | "Portfolio/GetByIds";
  /** The request message as received. */
  request: any;
}

/**
 * US-524: one row of the transactions list the mock serves when
 * `listTrades` is set (a page-list query has no SECURITY_ID filter;
 * the option pickers' queries do, so they are unaffected). The mock
 * honours a PORTFOLIO_ID filter against `portfolioId`.
 */
export interface MockOptionListTrade {
  portfolioId: string;
  securityId: string;
  /** YYYY-MM-DD. */
  tradeDate: string;
  /** A TransactionTypeProto name, e.g. BUY, SELL or DEPOSIT. */
  side: string;
  quantity: string;
}

/** US-524: the two portfolios the list trades belong to. */
export const LIST_PORTFOLIO_A = {
  id: "52400000-0000-4000-8000-0000000000a1",
  name: "Load Test Portfolio A",
};
export const LIST_PORTFOLIO_B = {
  id: "52400000-0000-4000-8000-0000000000a2",
  name: "Load Test Portfolio B",
};

/**
 * US-524: `count` list trades with distinct trade dates (2025-06-01 on),
 * alternating the two list portfolios, AMZN stock and USD cash, and
 * BUY / SELL / DEPOSIT sides, with distinct quantities. Deterministic:
 * trade i is always the same, so specs assert rows against it.
 */
export function us524ListTrades(count: number): MockOptionListTrade[] {
  const start = Date.UTC(2025, 5, 1);
  const sides = ["BUY", "SELL", "DEPOSIT"];
  return Array.from({ length: count }, (_, i) => ({
    portfolioId: (i % 2 === 0 ? LIST_PORTFOLIO_A : LIST_PORTFOLIO_B).id,
    securityId: i % 2 === 0 ? AMZN_ID : USD_ID,
    tradeDate: new Date(start + i * 86_400_000).toISOString().slice(0, 10),
    side: sides[i % sides.length],
    quantity: String((i + 1) * 10),
  }));
}

export interface MockOptionBroker {
  /** host:port for BROKER_HOST. */
  address: string;
  /** Every request, in order. */
  log: LoggedRequest[];
  /** When set, ValidateCreateOrUpdate answers with this refusal. */
  refusal: string | null;
  /** When set, CreateOrUpdate fails with this gRPC status (after logging). */
  createError: { code: number; details: string } | null;
  /** The transactions CreateOrUpdate received. */
  created(): any[];
  /** US-474: options booked since the last reset; the expired query drops them. */
  booked: Set<string>;
  /** US-524: Delete RPCs received. Must stay 0 (deletes are refused). */
  deleteCalls(): number;
  /** Clears the log, the refusal, the create error and the booked options. */
  reset(): void;
  close(): Promise<void>;
}

export interface MockOptionBrokerOptions {
  /** US-524: the transactions a page-list query returns. */
  listTrades?: MockOptionListTrade[];
}

export async function startMockOptionBroker(
  options: MockOptionBrokerOptions = {}
): Promise<MockOptionBroker> {
  let deletes = 0;
  const listTrades = options.listTrades ?? [];
  const mock: MockOptionBroker = {
    address: "",
    log: [],
    refusal: null,
    createError: null,
    created: () =>
      mock.log
        .filter((r) => r.rpc === "CreateOrUpdate")
        .map((r) => r.request.getCreateTransactionInput()),
    booked: new Set<string>(),
    deleteCalls: () => deletes,
    reset() {
      mock.log.length = 0;
      mock.booked.clear();
      mock.refusal = null;
      mock.createError = null;
    },
    close: async () => undefined,
  };
  const listPortfolios = [LIST_PORTFOLIO_A, LIST_PORTFOLIO_B];

  function listTradeProto(t: MockOptionListTrade) {
    return new TransactionProto()
      .setUuid(UUID.random().toUUIDProto())
      .setAsOf(ZonedDateTime.now().toProto())
      .setPortfolio(
        new PortfolioProto().setIsLink(true).setUuid(uuid(t.portfolioId))
      )
      .setSecurity(
        new SecurityProto().setIsLink(true).setUuid(uuid(t.securityId))
      )
      .setTransactionType(TransactionTypeProto[t.side])
      .setPositionEffect(PositionEffectProto.POSITION_EFFECT_UNSPECIFIED)
      .setQuantity(decimal(t.quantity))
      .setPrice(new PriceProto().setPrice(decimal("1")))
      .setTradeDate(localDate(t.tradeDate))
      .setSettlementDate(localDate(t.tradeDate));
  }
  const server = new grpc.Server();
  server.addService(TransactionService, {
    validateCreateOrUpdate(call: any, callback: any) {
      mock.log.push({ rpc: "Validate", request: call.request });
      const summary = new SummaryProto();
      const refusal = unpriced(call.request.getCreateTransactionInput())
        ? NO_PRICE
        : mock.refusal;
      if (refusal !== null) {
        summary.setErrorsList([
          new ErrorProto().setDetail(new Message().setMessageForUser(refusal)),
        ]);
      }
      callback(null, summary);
    },
    createOrUpdate(call: any, callback: any) {
      mock.log.push({ rpc: "CreateOrUpdate", request: call.request });
      if (unpriced(call.request.getCreateTransactionInput())) {
        callback({ code: grpc.status.INVALID_ARGUMENT, details: NO_PRICE });
        return;
      }
      if (mock.createError) {
        callback(mock.createError);
        return;
      }
      const booked = call.request
        .getCreateTransactionInput()
        ?.getSecurity()
        ?.getUuid();
      if (booked) mock.booked.add(idOf(booked));
      callback(
        null,
        new CreateTransactionResponseProto().setTransactionResponse(
          call.request.getCreateTransactionInput()
        )
      );
    },
    search(call: any) {
      mock.log.push({ rpc: "Transaction/Search", request: call.request });
      const filters =
        call.request.getSearchTransactionInput()?.getFiltersList() ?? [];
      const portfolios = uuidFilters(filters, FieldProto.PORTFOLIO_ID);
      const securities = uuidFilters(filters, FieldProto.SECURITY_ID);
      // US-524: a page-list query (no SECURITY_ID filter) gets the list
      // trades, narrowed to the filtered portfolio when there is one.
      // The option pickers' queries are unchanged.
      const trades =
        portfolios.includes(PORTFOLIO_ID) && securities.length === 1
          ? (OPTION_TRADES[securities[0]] ?? []).map((t) =>
              tradeProto(securities[0], t)
            )
          : securities.length === 0
          ? listTrades
              .filter(
                (t) =>
                  portfolios.length === 0 ||
                  portfolios.includes(t.portfolioId)
              )
              .map(listTradeProto)
          : [];
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(trades)
      );
      call.end();
    },
    delete(_call: any, callback: any) {
      deletes += 1;
      callback({
        code: grpc.status.PERMISSION_DENIED,
        details: "US-524 mock broker: deletes are not allowed",
      });
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      mock.log.push({ rpc: "Position/Search", request: call.request });
      const filters = call.request.getFilterFields()?.getFiltersList() ?? [];
      const portfolios = uuidFilters(filters, FieldProto.PORTFOLIO_ID);
      const securities = uuidFilters(filters, FieldProto.SECURITY_ID);
      const productTypes = stringFilters(filters, FieldProto.PRODUCT_TYPE);
      const ours = portfolios.includes(PORTFOLIO_ID);
      const positions =
        ours && securities.length === 1
          ? (OPTION_LOTS[securities[0]] ?? []).map(lotProto)
          : ours && securities.length === 0
          ? OPEN_POSITIONS.map(openPositionProto)
          : portfolios.length === 0 && securities.length === 0
          ? EXPIRED_POSITIONS.filter(
              ([id]) =>
                !mock.booked.has(id) &&
                (productTypes.length === 0 ||
                  productTypes.includes(
                    ProductTypeName[SECURITIES[id]().getProductType()]
                  ))
            ).map(expiredPositionProto)
          : [];
      call.write(new QueryPositionResponseProto().setPositionsList(positions));
      call.end();
    },
  });
  server.addService(SecurityService, {
    getByIds(call: any, callback: any) {
      mock.log.push({ rpc: "Security/GetByIds", request: call.request });
      const ids: string[] = call.request.getUuidsList().map(idOf);
      callback(
        null,
        new QuerySecurityResponseProto().setSecurityResponseList(
          ids
            .filter((id) =>
              Object.prototype.hasOwnProperty.call(SECURITIES, id)
            )
            .map((id) => SECURITIES[id]())
        )
      );
    },
    search(call: any) {
      mock.log.push({ rpc: "Security/Search", request: call.request });
      const wanted = (
        call.request.getSearchSecurityInput()?.getFiltersList() ?? []
      )
        .filter((e: any) => e.getField() === FieldProto.IDENTIFIER)
        .map((e: any) =>
          IdentifierProto.deserializeBinary(e.getFieldValuePacked().getValue())
        );
      const asked = (type: number, value: string) =>
        wanted.some(
          (i: any) =>
            i.getIdentifierType() === type && i.getIdentifierValue() === value
        );
      const ids = [
        ...(asked(IdentifierTypeProto.CASH, "USD") ? [USD_ID] : []),
        ...(asked(IdentifierTypeProto.OSI, OPTION_OSI) ? [OPTION_ID] : []),
        ...(asked(IdentifierTypeProto.OSI, OPTION_X10_OSI)
          ? [OPTION_X10_ID]
          : []),
      ];
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(
          ids.map((id) => SECURITIES[id]())
        )
      );
      call.end();
    },
  });
  server.addService(PortfolioService, {
    search(call: any) {
      mock.log.push({ rpc: "Portfolio/Search", request: call.request });
      call.write(
        new QueryPortfolioResponseProto().setPortfolioResponseList([
          new PortfolioProto()
            .setUuid(uuid(PORTFOLIO_ID))
            .setAsOf(ZonedDateTime.now().toProto())
            .setPortfolioName(PORTFOLIO_NAME),
        ])
      );
      call.end();
    },
    // US-524: the link resolver's batched lookup for the list trades'
    // portfolios (and the demo portfolio's, as before).
    getByIds(call: any, callback: any) {
      mock.log.push({ rpc: "Portfolio/GetByIds", request: call.request });
      const ids: string[] = call.request.getUuidsList().map(idOf);
      const known = [
        { id: PORTFOLIO_ID, name: PORTFOLIO_NAME },
        ...listPortfolios,
      ];
      callback(
        null,
        new QueryPortfolioResponseProto().setPortfolioResponseList(
          ids.flatMap((id) => {
            const found = known.find((p) => p.id === id);
            return found
              ? [
                  new PortfolioProto()
                    .setUuid(uuid(found.id))
                    .setAsOf(ZonedDateTime.now().toProto())
                    .setPortfolioName(found.name),
                ]
              : [];
          })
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
  mock.address = `127.0.0.1:${port}`;
  mock.close = () =>
    new Promise<void>((resolve) => server.tryShutdown(() => resolve()));
  return mock;
}
