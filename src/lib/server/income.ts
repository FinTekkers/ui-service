/**
 * US-453: the portfolios page's dividend income and owed cash, read
 * through the broker with the caller's key (requests/income.ts):
 *
 *  - three Position/Search calls in parallel: DIVIDEND_INCOME with no
 *    filter (income), PENDING (owed) and SETTLED (settled), each by
 *    portfolio and security;
 *  - one Transaction/Search for the owed payments: each PENDING deposit
 *    with a dividend_id, with its own amount and settlement date.
 *
 * Nothing here adds up or computes a figure: each one is the ledger's
 * decimal string, joined to its holding by portfolio and security id. Only
 * equity and ETF holdings are shown (CORPORATE_ACTION_TYPES); cash and
 * bond rows earn no dividends. A failed income call is "unavailable" for
 * the whole card; a failed owed or settled call shows "—" in that column
 * only. The price P&L figures elsewhere on the page are never touched.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { TransactionClient } from "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js";
import type { QueryTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js";
import type { QueryTransactionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_response_pb.js";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import type { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import type { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import type Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import { searchPositions } from "$lib/positions";
import { identifierString, productTypeNameOf } from "$lib/security";
import { CORPORATE_ACTION_TYPES, type Section } from "$lib/securityExtras";
import type {
  IncomeRow,
  OwedPayment,
  PortfolioIncomeSummary,
} from "$lib/income";
import {
  OWED_PAYMENTS_LIMIT,
  incomeRequest,
  owedPaymentsRequest,
} from "$lib/server/requests/income";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { TransactionTypeProto } = transaction_type_pkg;
const { IdentifierTypeProto } = identifier_type_pkg;

/** One Transaction/Search, every streamed page's transactions in order. */
export type SearchTransactions = (
  request: QueryTransactionRequestProto,
  apiKey: string
) => Promise<TransactionProto[]>;

/** Transaction.Search through the broker with `apiKey` (tenant header on). */
export const searchTransactions: SearchTransactions = (request, apiKey) => {
  const conn = getServiceConnection(apiKey);
  const client = new TransactionClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const transactions: TransactionProto[] = [];
  return new Promise((resolve, reject) => {
    const stream = client.search(request);
    stream.on("data", (response: QueryTransactionResponseProto) => {
      transactions.push(...response.getTransactionResponseList());
    });
    stream.on("end", () => resolve(transactions));
    stream.on("error", (err) => reject(err));
  });
};

/**
 * One Transaction/Search, streamed: `onTx` runs for each trade as its
 * reply arrives, so the caller maps it at once and the reply objects are
 * never kept. `done` resolves when the stream ends and rejects when it
 * errors; `cancel` stops it.
 */
export type StreamTransactions = (
  request: QueryTransactionRequestProto,
  apiKey: string,
  onTx: (tx: TransactionProto) => void
) => { done: Promise<void>; cancel: () => void };

/** Transaction.Search through the broker with `apiKey`, streamed. */
export const streamTransactions: StreamTransactions = (
  request,
  apiKey,
  onTx
) => {
  const conn = getServiceConnection(apiKey);
  const client = new TransactionClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const stream = client.search(request);
  let cancelled = false;
  const done = new Promise<void>((resolve, reject) => {
    stream.on("data", (response: QueryTransactionResponseProto) => {
      if (cancelled) return;
      for (const tx of response.getTransactionResponseList()) {
        onTx(tx);
      }
    });
    stream.on("end", () => resolve());
    stream.on("error", (err: Error) => reject(err));
  });
  done.catch(() => undefined);
  const cancel = () => {
    cancelled = true;
    try {
      stream.cancel();
    } catch {
      // Already ended: nothing to stop.
    }
  };
  return { done, cancel };
};

export type IncomeDeps = {
  searchPositions: typeof searchPositions;
  searchTransactions: SearchTransactions;
};

const DEFAULT_DEPS: IncomeDeps = { searchPositions, searchTransactions };

/** A holding's figure from one search. */
type Holding = {
  portfolioId: string;
  portfolioName: string | null;
  security: string;
  securityId: string;
  productType: string;
  /** DIVIDEND_INCOME as sent; null when the row has no such measure. */
  value: string | null;
};

function uuidOf(proto: UUIDProto | undefined): string | null {
  const raw = proto?.getRawUuid_asU8();
  return raw?.length ? UUID.fromU8Array(raw).toString() : null;
}

function tickerOf(security: Security): string {
  const ticker = security.proto
    .getIdentifiersList()
    .find((id) => id.getIdentifierType() === IdentifierTypeProto.EXCH_TICKER)
    ?.getIdentifierValue();
  return ticker || identifierString(security);
}

/** The row's holding, or null when it has no portfolio or security. */
function holdingOf(p: Position): (Holding & { key: string }) | null {
  let portfolioId: string | null = null;
  let portfolioName: string | null = null;
  let security: Security | null = null;
  for (const entry of p.getFields()) {
    try {
      const field = entry.getField();
      if (field === FieldProto.PORTFOLIO_ID) {
        portfolioId = p.getFieldDisplay(entry) || null;
      } else if (field === FieldProto.PORTFOLIO_NAME) {
        portfolioName = p.getFieldDisplay(entry) || null;
      } else if (field === FieldProto.SECURITY) {
        // Duck-typed: the SSR build can bundle the wrapper class twice, so
        // instanceof is not reliable (see $lib/security baseCpiOf).
        const value: any = p.getField(entry);
        if (value?.proto && typeof value.getID === "function") {
          security = value as Security;
        }
      }
    } catch {
      // An unreadable field leaves its value unknown.
    }
  }
  if (!portfolioId || !security) return null;
  const measure = p
    .getMeasures()
    .find((m) => m.getMeasure() === MeasureProto.DIVIDEND_INCOME);
  const value = measure
    ? fromDecimalProto(measure.getMeasureDecimalValue()) || null
    : null;
  return {
    key: `${portfolioId}|${security.getID().toString()}`,
    portfolioId,
    portfolioName,
    security: tickerOf(security),
    securityId: security.getID().toString(),
    productType: productTypeNameOf(security),
    value,
  };
}

/** Each holding by key. A key sent twice has no known figure (null),
 * never a sum. */
function byHolding(positions: Position[]): Map<string, Holding> {
  const map = new Map<string, Holding>();
  for (const p of positions) {
    const h = holdingOf(p);
    if (!h) continue;
    const { key, ...holding } = h;
    const seen = map.get(key);
    map.set(key, seen ? { ...seen, value: null } : holding);
  }
  return map;
}

/** One status column's figure: an empty result is "0"; a failed call or a
 * row with no measure is null. */
function figure(
  search: Map<string, Holding> | null,
  key: string
): string | null {
  if (search === null) return null;
  if (!search.has(key)) return "0";
  return search.get(key)!.value;
}

function isoOf(t: TransactionProto): string | null {
  if (!t.hasSettlementDate()) return null;
  const d = t.getSettlementDate()!;
  if (!d.getYear()) return null;
  const pad = (n: number, width: number) => String(n).padStart(width, "0");
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

/** The owed payments: PENDING deposits with a dividend_id, as stored. */
export function owedPaymentsOf(
  transactions: TransactionProto[]
): OwedPayment[] {
  return transactions
    .filter(
      (t) =>
        t.getTransactionType() === TransactionTypeProto.DEPOSIT &&
        t.hasDividendId()
    )
    .map((t) => ({
      portfolioId: uuidOf(t.getPortfolio()?.getUuid()) ?? "",
      securityId: uuidOf(t.getSecurity()?.getUuid()),
      dividendId: uuidOf(t.getDividendId()),
      security: null,
      amount: fromDecimalProto(t.getQuantity()) || null,
      payDate: isoOf(t),
    }));
}

function logFailure(what: string, e: any) {
  console.error(`${what} failed:`, e?.details ?? e?.message ?? e);
}

/**
 * Every portfolio's dividend income and owed cash. With no key it makes no
 * calls and returns undefined: the page shows no card.
 */
export async function loadIncome(
  apiKey: string | undefined,
  deps: IncomeDeps = DEFAULT_DEPS
): Promise<Section<PortfolioIncomeSummary> | undefined> {
  if (!apiKey) return undefined;
  const search = (status?: "PENDING" | "SETTLED") =>
    deps.searchPositions(incomeRequest(status), apiKey).then(byHolding);
  const [income, owed, settled, transactions] = await Promise.allSettled([
    search(),
    search("PENDING"),
    search("SETTLED"),
    deps.searchTransactions(owedPaymentsRequest(), apiKey),
  ]);
  if (income.status === "rejected") {
    logFailure("DIVIDEND_INCOME search", income.reason);
    return { status: "unavailable" };
  }
  if (owed.status === "rejected") {
    logFailure("DIVIDEND_INCOME PENDING search", owed.reason);
  }
  if (settled.status === "rejected") {
    logFailure("DIVIDEND_INCOME SETTLED search", settled.reason);
  }
  if (transactions.status === "rejected") {
    logFailure("Owed payments search", transactions.reason);
  }
  const owedMap = owed.status === "fulfilled" ? owed.value : null;
  const settledMap = settled.status === "fulfilled" ? settled.value : null;

  const rows: IncomeRow[] = [];
  for (const [key, holding] of income.value) {
    if (!CORPORATE_ACTION_TYPES.includes(holding.productType)) continue;
    rows.push({
      portfolioId: holding.portfolioId,
      portfolioName: holding.portfolioName,
      security: holding.security,
      securityId: holding.securityId,
      income: holding.value,
      owed: figure(owedMap, key),
      settled: figure(settledMap, key),
    });
  }
  return {
    status: "ok",
    data: {
      rows,
      owedUnavailable: owedMap === null,
      settledUnavailable: settledMap === null,
      owedPayments:
        transactions.status === "fulfilled"
          ? {
              status: "ok",
              data: {
                payments: owedPaymentsOf(transactions.value),
                truncated: transactions.value.length >= OWED_PAYMENTS_LIMIT,
              },
            }
          : { status: "unavailable" },
    },
  };
}
