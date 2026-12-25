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
 *   Transaction/Search  with a portfolio and SECURITY_ID filter, the
 *                       option's trades in OPTION_TRADES; else no
 *                       transactions (the page's list)
 *   Position/Search     with a SECURITY_ID filter, the option's TAX_LOT lots
 *                       in OPTION_LOTS, open date and DIRECTED_QUANTITY only
 *                       (no PRICE, as the real ledger sends for this query);
 *                       with only the portfolio, its open positions
 *                       (OPEN_POSITIONS) with the SECURITY field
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
} = require(`${LM}/fintekkers/requests/util/errors/error_pb.js`);
const {
  Message,
} = require(`${LM}/fintekkers/requests/util/errors/message_pb.js`);
const { Any } = require("google-protobuf/google/protobuf/any_pb.js");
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
};

const decimal = (value: string) => encodeDecimal(parseDecimalString(value));
const uuid = (id: string) => new UUID(UUID.fromString(id)).toUUIDProto();
const idOf = (proto: any) =>
  UUID.fromU8Array(proto.getRawUuid_asU8()).toString();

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

function option(id: string, multiplier: string, osi: string, strike = "265") {
  const details = new OptionDetailsProto()
    .setOptionType(OptionDetailsProto.OptionType.CALL)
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

/** The UUID value of each `field` filter in a position or security filter. */
function uuidFilters(filters: any[], field: number): string[] {
  return filters
    .filter((e: any) => e.getField() === field)
    .map((e: any) =>
      idOf(UUIDProto.deserializeBinary(e.getFieldValuePacked().getValue()))
    );
}

export interface LoggedRequest {
  rpc:
    | "Validate"
    | "CreateOrUpdate"
    | "Transaction/Search"
    | "Position/Search"
    | "Security/GetByIds"
    | "Security/Search"
    | "Portfolio/Search";
  /** The request message as received. */
  request: any;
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
  /** Clears the log, the refusal and the create error. */
  reset(): void;
  close(): Promise<void>;
}

export async function startMockOptionBroker(): Promise<MockOptionBroker> {
  const mock: MockOptionBroker = {
    address: "",
    log: [],
    refusal: null,
    createError: null,
    created: () =>
      mock.log
        .filter((r) => r.rpc === "CreateOrUpdate")
        .map((r) => r.request.getCreateTransactionInput()),
    reset() {
      mock.log.length = 0;
      mock.refusal = null;
      mock.createError = null;
    },
    close: async () => undefined,
  };
  const server = new grpc.Server();
  server.addService(TransactionService, {
    validateCreateOrUpdate(call: any, callback: any) {
      mock.log.push({ rpc: "Validate", request: call.request });
      const summary = new SummaryProto();
      if (mock.refusal !== null) {
        summary.setErrorsList([
          new ErrorProto().setDetail(
            new Message().setMessageForUser(mock.refusal)
          ),
        ]);
      }
      callback(null, summary);
    },
    createOrUpdate(call: any, callback: any) {
      mock.log.push({ rpc: "CreateOrUpdate", request: call.request });
      if (mock.createError) {
        callback(mock.createError);
        return;
      }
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
      const trades =
        portfolios.includes(PORTFOLIO_ID) && securities.length === 1
          ? (OPTION_TRADES[securities[0]] ?? []).map((t) =>
              tradeProto(securities[0], t)
            )
          : [];
      call.write(
        new QueryTransactionResponseProto().setTransactionResponseList(trades)
      );
      call.end();
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      mock.log.push({ rpc: "Position/Search", request: call.request });
      const filters = call.request.getFilterFields()?.getFiltersList() ?? [];
      const portfolios = uuidFilters(filters, FieldProto.PORTFOLIO_ID);
      const securities = uuidFilters(filters, FieldProto.SECURITY_ID);
      const ours = portfolios.includes(PORTFOLIO_ID);
      const positions =
        ours && securities.length === 1
          ? (OPTION_LOTS[securities[0]] ?? []).map(lotProto)
          : ours && securities.length === 0
          ? OPEN_POSITIONS.map(openPositionProto)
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
