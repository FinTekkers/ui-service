/**
 * US-473: option writes, buy-backs, exercises, assignments and expiries on
 * /data/transactions. Form fields in, one TransactionProto out, sent to
 * broker-service only (getServiceConnection), never to ledger-service.
 *
 * - WRITE is a SELL with position_effect OPEN, BUY_BACK a BUY with CLOSE,
 *   each with the cash child Transaction.addCashImpact builds (price x
 *   contracts x the option's contract multiplier, all in ledger-models).
 * - EXERCISE and ASSIGNMENT are the LM-690 parent plus what
 *   buildExerciseChildren adds (stock leg, then cash leg), unchanged.
 * - EXPIRY is an OPTION_EXPIRY with no children.
 *
 * Only WRITE and BUY_BACK set position_effect. The premium of an exercise or
 * assignment (owner rulings after LM-690): the option's open TAX_LOT
 * positions in the portfolio give the contracts open per open date on the
 * side the event closes, and the opening trades (Transaction search) give
 * their prices. Each trade's premium is the cash child ledger-models builds
 * for it, premiumBasisAdjustment shares it over the contracts closed now,
 * and the absolute amounts add up to the builder's lot premium. Coverage and
 * basis rules stay on the server: its refusal text is passed through as sent.
 *
 * Server and tests only: it imports the gRPC clients, so it lives under
 * src/lib/server/.
 */
import { Decimal } from "decimal.js";
import { TransactionClient } from "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js";
import create_request_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/create_transaction_request_pb.js";
import query_request_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js";
import transaction_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import position_effect_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/position_effect_pb.js";
import position_status_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_status_pb.js";
import portfolio_pkg from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import price_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_type_pb.js";
import type { TransactionProto as TransactionProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { SummaryProto } from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb";
import type { QueryTransactionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_response_pb";
import type { CreateTransactionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/create_transaction_response_pb";
import Transaction from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction";
import { TransactionType } from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction_type";
import { buildExerciseChildren } from "@fintekkers/ledger-models/node/wrappers/models/transaction/exercise_children";
import { premiumBasisAdjustment } from "@fintekkers/ledger-models/node/wrappers/models/transaction/premium_basis_adjustment";
import Portfolio from "@fintekkers/ledger-models/node/wrappers/models/portfolio/portfolio";
import Price from "@fintekkers/ledger-models/node/wrappers/models/price/Price";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/wrappers/models/position/position_filter_operator";
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  decodeDecimal,
  encodeDecimal,
  fromDecimalJs,
  toDecimalJs,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { dateToLocalDateProto } from "@fintekkers/ledger-models/node/wrappers/models/utils/date";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { getServiceConnection } from "$lib/grpc-auth";
import { tradePriceOf } from "$lib/transactions";
import { searchPositions } from "$lib/positions";
import {
  FetchSecurity,
  fetchSecurityVersion,
  FetchSecurityProtoByIdentifier,
  identifierString,
  MISSING_IDENTIFIER_MARKER,
} from "$lib/security";
import { fromDecimalProto } from "$lib/decimal";
import { violationsOf } from "$lib/server/option-create";
import { optionTermsOf, type OptionTerms } from "$lib/positionOption";

const { CreateTransactionRequestProto } = create_request_pkg;
const { QueryTransactionRequestProto } = query_request_pkg;
const { TransactionProto } = transaction_pkg;
const { TransactionTypeProto } = transaction_type_pkg;
const { PositionEffectProto } = position_effect_pkg;
const { PositionStatusProto } = position_status_pkg;
const { PortfolioProto } = portfolio_pkg;
const { OptionDetailsProto } = security_pkg;
const { IdentifierTypeProto } = identifier_type_pkg;
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { PriceTypeProto } = price_type_pkg;

export const OPTION_EVENT_KINDS = [
  "WRITE",
  "BUY_BACK",
  "EXERCISE",
  "ASSIGNMENT",
  "EXPIRY",
] as const;
export type OptionEventKind = (typeof OPTION_EVENT_KINDS)[number];

export interface OptionEventInput {
  kind: OptionEventKind;
  portfolioId: string;
  optionSecurityId: string;
  /** A positive whole number of contracts, e.g. "2". */
  contracts: string;
  /** Per-share price, WRITE and BUY_BACK only, e.g. "1.42". */
  premium?: string;
  /** YYYY-MM-DD. */
  tradeDate: string;
  /** YYYY-MM-DD; the trade date when empty. */
  settlementDate?: string;
}

export interface PreviewRow {
  role: "PARENT" | "STOCK" | "CASH";
  transactionType: string;
  positionEffect: "OPEN" | "CLOSE" | null;
  security: string;
  quantity: string;
  price: string;
  /** The cash leg's amount; "" on other rows. */
  cashAmount: string;
}

export type OptionEventMode = "preview" | "record";

/**
 * `source` says whose words `refusal` is: "server" for broker-service's
 * message as sent, "input" for the form's own checks and ledger-models'
 * builder errors, "no-reply" when the broker never answered (gRPC
 * UNAVAILABLE or DEADLINE_EXCEEDED).
 */
export type OptionEventResult =
  | {
      mode: OptionEventMode;
      ok: true;
      rows: PreviewRow[];
      recordedId?: string;
    }
  | {
      mode: OptionEventMode;
      ok: false;
      source: "input" | "server" | "no-reply";
      refusal: string;
      status: number;
    };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const CONTRACTS_RE = /^[1-9]\d*$/;
const PRICE_RE = /^\d+(\.\d+)?$/;

/** The form's fields, checked for presence and format only. */
export function parseOptionEventForm(
  form: FormData
): { input: OptionEventInput } | { error: string } {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const kind = text("kind");
  if (!(OPTION_EVENT_KINDS as readonly string[]).includes(kind)) {
    return { error: "Choose an event" };
  }
  const input: OptionEventInput = {
    kind: kind as OptionEventKind,
    portfolioId: text("portfolioId"),
    optionSecurityId: text("optionSecurityId"),
    contracts: text("contracts"),
    premium: text("premium") || undefined,
    tradeDate: text("tradeDate"),
    settlementDate: text("settlementDate") || undefined,
  };
  if (!UUID_RE.test(input.portfolioId)) return { error: "Choose a portfolio" };
  if (!UUID_RE.test(input.optionSecurityId)) {
    return { error: "Choose an option" };
  }
  if (!CONTRACTS_RE.test(input.contracts)) {
    return { error: "Contracts must be a whole number of at least 1" };
  }
  if (input.kind === "WRITE" || input.kind === "BUY_BACK") {
    if (!input.premium || !PRICE_RE.test(input.premium)) {
      return { error: "Price per share must be a number, e.g. 1.42" };
    }
  }
  if (!dateOf(input.tradeDate)) return { error: "Trade date is required" };
  if (input.settlementDate && !dateOf(input.settlementDate)) {
    return { error: "Settle date must be a date" };
  }
  return { input };
}

/** Local midnight of a YYYY-MM-DD string, as ledger-models reads dates. */
function dateOf(value: string): Date | null {
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const date = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return date.getMonth() === Number(m[2]) - 1 ? date : null;
}

function uuidProto(id: string) {
  return new UUID(UUID.fromString(id)).toUUIDProto();
}

async function securityById(id: string, apiKey?: string): Promise<Security> {
  const found = await fetchSecurityVersion(id, apiKey);
  if (!found) throw new Error(`No security has ID ${id}`);
  return Security.create(found.proto);
}

/** The USD cash security, found by its CASH identifier. */
async function usd(apiKey?: string): Promise<Security> {
  return Security.create(
    await FetchSecurityProtoByIdentifier(
      IdentifierTypeProto.CASH,
      "USD",
      apiKey
    )
  );
}

/** The side of the option an event closes: written (short) or held (long). */
type LotSide = "short" | "long";

const isoDate = (date: {
  getYear(): number;
  getMonth(): number;
  getDay(): number;
}) =>
  [date.getYear(), date.getMonth(), date.getDay()]
    .map((n: number, i: number) => String(n).padStart(i ? 2 : 4, "0"))
    .join("-");

/**
 * The option's open contracts in the portfolio per TAX_LOT_OPEN_DATE, on the
 * side the event closes (negative DIRECTED_QUANTITY for short, positive for
 * long). A lot opened after `tradeDate` (YYYY-MM-DD) was not open on the
 * event's date, so it is left out. Only the open date is asked for: a
 * position's PRICE is the market price that values it, not the lot's.
 */
export async function openLots(
  portfolioId: string,
  optionSecurityId: string,
  tradeDate: string,
  side: LotSide,
  apiKey?: string
): Promise<Map<string, number>> {
  const request = new QueryPositionRequest(
    optionFilter(portfolioId, optionSecurityId),
    PositionTypeProto.TAX_LOT,
    PositionViewProto.DEFAULT_VIEW,
    [FieldProto.TAX_LOT_OPEN_DATE],
    [MeasureProto.DIRECTED_QUANTITY],
    ZonedDateTime.now()
  );
  const lots = new Map<string, number>();
  for (const position of await searchPositions(request.toProto(), apiKey)) {
    const dateEntry = position.proto
      .getFieldsList()
      .find(
        (f: { getField(): number }) =>
          f.getField() === FieldProto.TAX_LOT_OPEN_DATE
      );
    if (!dateEntry) continue;
    const quantity = position.getMeasureValue(MeasureProto.DIRECTED_QUANTITY);
    if (quantity.isZero() || quantity.isNegative() !== (side === "short")) {
      continue;
    }
    const openDate = isoDate(Position.unpackField(dateEntry));
    if (openDate > tradeDate) continue;
    lots.set(openDate, (lots.get(openDate) ?? 0) + quantity.abs().toNumber());
  }
  return lots;
}

function optionFilter(portfolioId: string, optionSecurityId: string) {
  const filter = new PositionFilter();
  const equals = PositionFilterOperator.fromName("EQUALS");
  filter.addFilter(
    FieldProto.PORTFOLIO_ID,
    equals,
    new UUID(UUID.fromString(portfolioId))
  );
  filter.addFilter(
    FieldProto.SECURITY_ID,
    equals,
    new UUID(UUID.fromString(optionSecurityId))
  );
  return filter;
}

/** One trade that opened contracts of the option. */
interface OpeningTrade {
  tradeDate: string;
  /** as_of as [seconds, nanoseconds], to order trades on one date. */
  asOf: [number, number];
  type: number;
  price: Decimal;
  contracts: number;
}

/**
 * The trades that opened the side the event closes, from Transaction search
 * through the broker by PORTFOLIO_ID and SECURITY_ID: SELL with OPEN for
 * short, BUY without CLOSE for long. In order: trade date, then as_of.
 */
async function openingTrades(
  portfolioId: string,
  optionSecurityId: string,
  side: LotSide,
  apiKey?: string
): Promise<OpeningTrade[]> {
  const request = new QueryTransactionRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  request.setSearchTransactionInput(
    optionFilter(portfolioId, optionSecurityId).toProto()
  );
  request.setLimit(1000);
  const found = await new Promise<TransactionProtoType[]>((resolve, reject) => {
    const results: TransactionProtoType[] = [];
    const stream = transactionClient(apiKey).search(request);
    stream.on("data", (response: QueryTransactionResponseProto) =>
      results.push(...response.getTransactionResponseList())
    );
    stream.on("end", () => resolve(results));
    stream.on("error", reject);
  });
  const trades: OpeningTrade[] = [];
  for (const proto of found) {
    const type = proto.getTransactionType();
    const effect = proto.getPositionEffect();
    const opens =
      side === "short"
        ? type === TransactionTypeProto.SELL &&
          effect === PositionEffectProto.OPEN
        : type === TransactionTypeProto.BUY &&
          effect !== PositionEffectProto.CLOSE;
    const date = proto.getTradeDate();
    if (!opens || !date) continue;
    // The trade's own price, read as the transactions grid reads it.
    const price = tradePriceOf(proto);
    const tradeDate = isoDate(date);
    if (!price) {
      throw new Error(
        `The trade on ${tradeDate} that opened the option has no price`
      );
    }
    const asOf = proto.hasAsOf()
      ? new ZonedDateTime(proto.getAsOf()!)
      : undefined;
    trades.push({
      tradeDate,
      asOf: asOf ? [asOf.getSeconds(), asOf.getNanoSeconds()] : [0, 0],
      type,
      price: new Decimal(price),
      contracts: toDecimalJs(decodeDecimal(proto.getQuantity()!))
        .abs()
        .toNumber(),
    });
  }
  return trades.sort(
    (a, b) =>
      a.tradeDate.localeCompare(b.tradeDate) ||
      a.asOf[0] - b.asOf[0] ||
      a.asOf[1] - b.asOf[1]
  );
}

/**
 * The premium of the contracts an exercise or assignment closes. Closing is
 * FIFO, so on each open date the contracts still open belong to that date's
 * latest trades. Oldest first, for each trade with contracts closed now,
 * premiumBasisAdjustment with its full premium (the cash child ledger-models
 * builds for the trade), the contracts it opened, those closed before and
 * those closed now; the sum of the absolute amounts.
 */
function premiumOfLots(
  lots: Map<string, number>,
  trades: OpeningTrade[],
  closing: number,
  option: Security,
  portfolio: Portfolio,
  cash: Security,
  date: Date
): Decimal {
  const open = [...lots.values()].reduce((n, c) => n + c, 0);
  if (open < closing) {
    throw new Error(`${open} contract${open === 1 ? "" : "s"} open`);
  }
  // Contracts still open per trade: each date's open count, latest trades first.
  const stillOpen = new Map<OpeningTrade, number>();
  for (const [openDate, count] of lots) {
    let left = count;
    const onDate = trades.filter((t) => t.tradeDate === openDate);
    for (const trade of [...onDate].reverse()) {
      const n = Math.min(trade.contracts, left);
      stillOpen.set(trade, n);
      left -= n;
    }
    if (left > 0) {
      throw new Error(
        `No opening trade found for ${left} contract${
          left === 1 ? "" : "s"
        } opened on ${openDate}`
      );
    }
  }
  const isCall =
    option.proto.getOptionDetails()?.getOptionType() ===
    OptionDetailsProto.OptionType.CALL;
  let total = new Decimal(0);
  let remaining = closing;
  for (const trade of trades) {
    const available = stillOpen.get(trade) ?? 0;
    if (remaining === 0) break;
    if (available === 0) continue;
    const take = Math.min(available, remaining);
    const opening = new Transaction({
      tradeDate: date,
      settlementDate: date,
      asOfDate: new Date(),
      price: trade.price,
      security: option,
      transactionType: new TransactionType(trade.type),
      portfolio,
      quantity: new Decimal(trade.contracts),
    });
    const premium = Transaction.createCashTransaction(
      cash,
      opening
    ).getQuantity();
    total = total.plus(
      premiumBasisAdjustment(
        isCall,
        premium,
        trade.contracts,
        trade.contracts - available,
        take
      ).abs()
    );
    remaining -= take;
  }
  return total;
}

/** The transaction the form describes, built by ledger-models only. */
export async function buildOptionEvent(
  input: OptionEventInput,
  apiKey?: string
): Promise<Transaction> {
  const tradeDate = dateOf(input.tradeDate) as Date;
  const settlementDate =
    (input.settlementDate && dateOf(input.settlementDate)) || tradeDate;
  const portfolio = new Portfolio(
    new PortfolioProto().setUuid(uuidProto(input.portfolioId)).setIsLink(true)
  );
  const option = await securityById(input.optionSecurityId, apiKey);
  const contracts = new Decimal(input.contracts);

  if (input.kind === "EXPIRY") {
    // Dated earlier, it would book the premium as profit before the option
    // can expire. Skipped when the security is no option or has no expiry.
    const expiry = optionTermsOf(option.proto)?.expiry;
    if (expiry && input.tradeDate < expiry) {
      throw new Error(
        `An expiry can't be dated before the option's expiry date, ${expiry}`
      );
    }
  }

  if (input.kind === "WRITE" || input.kind === "BUY_BACK") {
    const write = input.kind === "WRITE";
    const cash = await usd(apiKey);
    const tx = new Transaction({
      tradeDate,
      settlementDate,
      asOfDate: new Date(),
      price: new Decimal(input.premium as string),
      security: option,
      transactionType: new TransactionType(
        write ? TransactionTypeProto.SELL : TransactionTypeProto.BUY
      ),
      portfolio,
      quantity: contracts,
    });
    tx.proto.setPositionEffect(
      write ? PositionEffectProto.OPEN : PositionEffectProto.CLOSE
    );
    Transaction.addCashImpact(tx, cash);
    return tx;
  }

  const type = {
    EXERCISE: TransactionTypeProto.OPTION_EXERCISE,
    ASSIGNMENT: TransactionTypeProto.OPTION_ASSIGNMENT,
    EXPIRY: TransactionTypeProto.OPTION_EXPIRY,
  }[input.kind];
  // Built the way ledger-models' own option event tests build a parent. The
  // ledger needs a price on every transaction: an inline 0, built the way
  // the Transaction constructor prices a trade (Price.create, ABSOLUTE, the
  // option as its security).
  const asOf = ZonedDateTime.now();
  const proto = new TransactionProto()
    .setUuid(UUID.random().toUUIDProto())
    .setAsOf(asOf.toProto())
    .setPortfolio(portfolio.proto)
    .setSecurity(option.proto)
    .setTransactionType(type)
    .setQuantity(encodeDecimal(fromDecimalJs(contracts)))
    .setTradeDate(dateToLocalDateProto(tradeDate))
    .setSettlementDate(dateToLocalDateProto(settlementDate))
    .setPositionStatus(PositionStatusProto.EXECUTED)
    .setPrice(
      Price.create(new Decimal(0), option, asOf, PriceTypeProto.ABSOLUTE).proto
    );
  stampOwn(proto);
  const parent = new Transaction(proto);
  if (input.kind === "EXPIRY") return parent;

  const underlierId = option.proto
    .getOptionDetails()
    ?.getUnderlier()
    ?.getUuid()
    ?.getRawUuid_asU8();
  if (!underlierId || underlierId.length !== 16) {
    throw new Error("The option names no underlying security");
  }
  const underlying = await securityById(
    UUID.fromU8Array(underlierId).toString(),
    apiKey
  );
  const cash = await usd(apiKey);
  // An assignment closes written contracts, an exercise held ones.
  const side: LotSide = input.kind === "ASSIGNMENT" ? "short" : "long";
  const [lots, trades] = await Promise.all([
    openLots(
      input.portfolioId,
      input.optionSecurityId,
      input.tradeDate,
      side,
      apiKey
    ),
    openingTrades(input.portfolioId, input.optionSecurityId, side, apiKey),
  ]);
  const premium = premiumOfLots(
    lots,
    trades,
    contracts.toNumber(),
    option,
    portfolio,
    cash,
    tradeDate
  );
  return buildExerciseChildren(
    parent,
    underlying,
    premium,
    contracts.toNumber(),
    0,
    cash
  );
}

const typeName = (type: number) =>
  Object.keys(TransactionTypeProto).find(
    (k) =>
      (TransactionTypeProto as unknown as Record<string, number>)[k] === type
  ) ?? String(type);

function securityLabel(proto: SecurityProto | undefined): string {
  if (!proto) return "";
  try {
    const security = Security.create(proto);
    const id = identifierString(security);
    return id === MISSING_IDENTIFIER_MARKER
      ? security.getIssuerName() || id
      : id;
  } catch {
    return proto.getIssuerName();
  }
}

const EVENT_PARENT_TYPES = new Set<number>([
  TransactionTypeProto.OPTION_EXERCISE,
  TransactionTypeProto.OPTION_ASSIGNMENT,
  TransactionTypeProto.OPTION_EXPIRY,
]);

/** The rows of `tx` as built: the parent, then each child in its order. */
export function previewRows(tx: TransactionProtoType): PreviewRow[] {
  const row = (
    proto: TransactionProtoType,
    role: PreviewRow["role"]
  ): PreviewRow => {
    const effect = proto.getPositionEffect();
    const quantity = fromDecimalProto(proto.getQuantity()) ?? "";
    return {
      role,
      transactionType: typeName(proto.getTransactionType()),
      positionEffect:
        effect === PositionEffectProto.OPEN
          ? "OPEN"
          : effect === PositionEffectProto.CLOSE
          ? "CLOSE"
          : null,
      security: securityLabel(proto.getSecurity()),
      quantity,
      // An event parent's price is the ledger's required 0, not a trade
      // price: shown as "—".
      price:
        role === "PARENT" && EVENT_PARENT_TYPES.has(proto.getTransactionType())
          ? ""
          : tradePriceOf(proto),
      cashAmount: role === "CASH" ? quantity : "",
    };
  };
  return [
    row(tx, "PARENT"),
    ...tx
      .getChildtransactionsList()
      .map((child) =>
        row(child, new Transaction(child).isCashSecurity() ? "CASH" : "STOCK")
      ),
  ];
}

function transactionClient(apiKey?: string): TransactionClient {
  const conn = getServiceConnection(apiKey);
  return new TransactionClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
}

function createRequest(tx: Transaction) {
  const request = new CreateTransactionRequestProto();
  stampOwn(request);
  request.setCreateTransactionInput(tx.proto);
  return request;
}

/** The summary's errors as the server wrote them, one per line; "" if none. */
function summaryText(summary: SummaryProto): string {
  return violationsOf(summary)
    .map((v) => v.message)
    .join("\n");
}

/** gRPC codes for a broker that never answered: UNAVAILABLE, DEADLINE_EXCEEDED. */
const UNREACHABLE = new Set([4, 14]);

/**
 * No reply to Record's CreateOrUpdate: the ledger may have booked it, so
 * this never reads as a refusal.
 */
export const NO_REPLY_TO_RECORD =
  "No reply from the server. This event may have been recorded: check the transactions list before trying again.";
/** No reply before anything was sent to be booked (a lookup or a preview). */
export const NO_REPLY =
  "No reply from the server. Nothing was recorded: try again.";

function failure(
  mode: OptionEventMode,
  e: any
): Extract<OptionEventResult, { ok: false }> {
  // A gRPC error (numeric code) is broker-service's answer; anything else
  // was thrown here or by a ledger-models builder, before any booking call.
  if (typeof e?.code !== "number") {
    return {
      mode,
      ok: false,
      source: "input",
      refusal: String(e?.message ?? e),
      status: 400,
    };
  }
  if (UNREACHABLE.has(e.code)) {
    return {
      mode,
      ok: false,
      source: "no-reply",
      refusal: NO_REPLY,
      status: 502,
    };
  }
  return {
    mode,
    ok: false,
    source: "server",
    refusal: String(e?.details || e?.message || e),
    status: 422,
  };
}

/** Builds the event and asks the broker to validate it; nothing is booked. */
export async function previewOptionEvent(
  input: OptionEventInput,
  apiKey?: string
): Promise<OptionEventResult> {
  try {
    const tx = await buildOptionEvent(input, apiKey);
    const client = transactionClient(apiKey);
    const summary = await new Promise<SummaryProto>((resolve, reject) =>
      client.validateCreateOrUpdate(createRequest(tx), (err, response) =>
        err ? reject(err) : resolve(response)
      )
    );
    const refusal = summaryText(summary);
    if (refusal) {
      return {
        mode: "preview",
        ok: false,
        source: "server",
        refusal,
        status: 422,
      };
    }
    return { mode: "preview", ok: true, rows: previewRows(tx.proto) };
  } catch (e) {
    return failure("preview", e);
  }
}

/** Builds the event and books it through the broker. */
export async function recordOptionEvent(
  input: OptionEventInput,
  apiKey?: string
): Promise<OptionEventResult> {
  let tx: Transaction;
  try {
    tx = await buildOptionEvent(input, apiKey);
  } catch (e) {
    return failure("record", e);
  }
  try {
    const client = transactionClient(apiKey);
    const response = await new Promise<CreateTransactionResponseProto>(
      (resolve, reject) =>
        client.createOrUpdate(createRequest(tx), (err, res) =>
          err ? reject(err) : resolve(res)
        )
    );
    const raw = response.getTransactionResponse()?.getUuid()?.getRawUuid_asU8();
    return {
      mode: "record",
      ok: true,
      rows: [],
      recordedId:
        raw && raw.length === 16 ? UUID.fromU8Array(raw).toString() : undefined,
    };
  } catch (e: any) {
    if (UNREACHABLE.has(e?.code)) {
      return {
        mode: "record",
        ok: false,
        source: "no-reply",
        refusal: NO_REPLY_TO_RECORD,
        status: 502,
      };
    }
    return failure("record", e);
  }
}

/**
 * One option the form's picker offers: its uuid, a label ("AMZN
 * 261016C00265000 · Call 265 · 2026-10-16"), its strike as sent and, for an
 * open position, which side is open and how many contracts.
 */
export interface OptionChoice {
  id: string;
  label: string;
  strike: string;
  side: "long" | "short" | null;
  open: string;
}

function choiceLabel(identifier: string, terms: OptionTerms): string {
  return [identifier, `${terms.putCall} ${terms.strike}`.trim(), terms.expiry]
    .filter(Boolean)
    .join(" · ");
}

/** The options with this OSI symbol, by US-471's OSI security search. */
export async function findOptionsByOsi(
  osi: string,
  apiKey?: string
): Promise<OptionChoice[]> {
  if (!osi.trim()) return [];
  const found = await FetchSecurity(
    null,
    null,
    osi,
    "OSI",
    undefined,
    undefined,
    apiKey
  );
  return found.flatMap((s) =>
    s.option && s.uuidStr
      ? [
          {
            id: s.uuidStr,
            label: choiceLabel(s.identifier, s.option),
            strike: s.option.strike,
            side: null,
            open: "",
          },
        ]
      : []
  );
}

/**
 * The option positions open in the portfolio now: one TRANSACTION position
 * per security, kept when the security is an option and its
 * DIRECTED_QUANTITY is not zero.
 */
export async function openOptionPositions(
  portfolioId: string,
  apiKey?: string
): Promise<OptionChoice[]> {
  const filter = new PositionFilter();
  filter.addFilter(
    FieldProto.PORTFOLIO_ID,
    PositionFilterOperator.fromName("EQUALS"),
    new UUID(UUID.fromString(portfolioId))
  );
  const request = new QueryPositionRequest(
    filter,
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    [FieldProto.SECURITY],
    [MeasureProto.DIRECTED_QUANTITY],
    ZonedDateTime.now()
  );
  const choices: OptionChoice[] = [];
  for (const position of await searchPositions(request.toProto(), apiKey)) {
    const entry = position
      .getFields()
      .find((f) => f.getField() === FieldProto.SECURITY);
    // Duck-typed, as in $lib/server/income: the SSR build can bundle the
    // wrapper class twice.
    const security: any = entry ? position.getField(entry) : null;
    if (!security?.proto || typeof security.getID !== "function") continue;
    const terms = optionTermsOf(security.proto);
    if (!terms) continue;
    const quantity = position.getMeasureValue(MeasureProto.DIRECTED_QUANTITY);
    if (quantity.isZero()) continue;
    choices.push({
      id: security.getID().toString(),
      label: choiceLabel(identifierString(security), terms),
      strike: terms.strike,
      side: quantity.isNegative() ? "short" : "long",
      open: quantity.abs().toString(),
    });
  }
  return choices.sort((a, b) => a.label.localeCompare(b.label));
}
