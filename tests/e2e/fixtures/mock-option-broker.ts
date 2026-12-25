/**
 * US-473: an in-process gRPC broker for the option event forms on
 * /data/transactions, so neither the Vitest action tests nor the e2e ever
 * reach the live broker (8085), the ledger (8082) or the production tenant.
 * It serves:
 *
 *   Transaction/ValidateCreateOrUpdate  a clean SummaryProto, or one error
 *                       carrying `refusal` as its message for the user
 *   Transaction/CreateOrUpdate  echoes the transaction back with its uuid
 *   Transaction/Search  no transactions (the page's list)
 *   Position/Search     the option's TAX_LOT lots in OPTION_LOTS, newest
 *                       first, so the page has to sort them
 *   Security/GetByIds   the AMZN option, its x10 twin, AMZN and USD by uuid
 *   Security/Search     USD for the IDENTIFIER filter CASH "USD"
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
/** The same call with multiplier 10. */
export const OPTION_X10_ID = "47300000-0000-4000-8000-0000000000b2";

/**
 * The open TAX_LOT lots per option in the demo portfolio: open date, price
 * per share and DIRECTED_QUANTITY. Three calls written at 1.00, 1.20 and
 * 1.42, listed newest first.
 */
export const OPTION_LOTS: Record<string, [string, string, string][]> = {
  [OPTION_ID]: [
    ["2026-09-21", "1.42", "-1"],
    ["2026-09-08", "1.20", "-1"],
    ["2026-09-01", "1.00", "-1"],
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

function option(id: string, multiplier: string) {
  const details = new OptionDetailsProto()
    .setOptionType(OptionDetailsProto.OptionType.CALL)
    .setStrike(decimal("265"))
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
    .setIdentifiersList([identifier(IdentifierTypeProto.OSI, OPTION_OSI)])
    .setOptionDetails(details);
}

const SECURITIES: Record<string, () => any> = {
  [OPTION_ID]: () => option(OPTION_ID, "100"),
  [OPTION_X10_ID]: () => option(OPTION_X10_ID, "10"),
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

function packed(field: number, message: any) {
  return new FieldMapEntry()
    .setField(field)
    .setFieldValuePacked(new Any().setValue(message.serializeBinary()));
}

function lotProto([openDate, price, quantity]: [string, string, string]) {
  return new PositionProto()
    .setFieldsList([
      packed(FieldProto.TAX_LOT_OPEN_DATE, localDate(openDate)),
      packed(FieldProto.PRICE, new PriceProto().setPrice(decimal(price))),
    ])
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
  /** The transactions CreateOrUpdate received. */
  created(): any[];
  /** Clears the log and the refusal. */
  reset(): void;
  close(): Promise<void>;
}

export async function startMockOptionBroker(): Promise<MockOptionBroker> {
  const mock: MockOptionBroker = {
    address: "",
    log: [],
    refusal: null,
    created: () =>
      mock.log
        .filter((r) => r.rpc === "CreateOrUpdate")
        .map((r) => r.request.getCreateTransactionInput()),
    reset() {
      mock.log.length = 0;
      mock.refusal = null;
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
      callback(
        null,
        new CreateTransactionResponseProto().setTransactionResponse(
          call.request.getCreateTransactionInput()
        )
      );
    },
    search(call: any) {
      mock.log.push({ rpc: "Transaction/Search", request: call.request });
      call.write(new QueryTransactionResponseProto());
      call.end();
    },
  });
  server.addService(PositionService, {
    search(call: any) {
      mock.log.push({ rpc: "Position/Search", request: call.request });
      const filters = call.request.getFilterFields()?.getFiltersList() ?? [];
      const portfolios = uuidFilters(filters, FieldProto.PORTFOLIO_ID);
      const securities = uuidFilters(filters, FieldProto.SECURITY_ID);
      const lots =
        portfolios.includes(PORTFOLIO_ID) && securities.length === 1
          ? OPTION_LOTS[securities[0]] ?? []
          : [];
      call.write(
        new QueryPositionResponseProto().setPositionsList(lots.map(lotProto))
      );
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
      const usd = wanted.some(
        (i: any) =>
          i.getIdentifierType() === IdentifierTypeProto.CASH &&
          i.getIdentifierValue() === "USD"
      );
      call.write(
        new QuerySecurityResponseProto().setSecurityResponseList(
          usd ? [SECURITIES[USD_ID]()] : []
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
