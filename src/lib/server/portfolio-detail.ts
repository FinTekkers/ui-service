/**
 * US-475: one portfolio's page, read through the broker with the caller's
 * key. Every ledger call for the page runs from here:
 *
 *  - the portfolio itself (fetchPortfolioProto): its name and its
 *    amortisation elections. Nothing found, or a broker NOT_FOUND /
 *    PERMISSION_DENIED, is "not found": the key decides what can be read;
 *  - holdings: the positions page's search on this portfolio, with P&L.
 *    The Summary's market value totals every holding before the list is cut
 *    to the largest 20;
 *  - dividends: loadIncome as it is (it reads every portfolio), kept to this
 *    portfolio's rows;
 *  - recent transactions: the ledger's latest 20 traded on or before today,
 *    newest first. They are shown in the order sent, never re-sorted or cut
 *    here.
 *
 * The three sections load in parallel and each fails on its own: a failed
 * one is { status: "unavailable" } and the others still show. Every figure
 * is the ledger's decimal string; null shows "—", never 0.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { TransactionService } from "@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService";
import LinkResolver from "@fintekkers/ledger-models/node/wrappers/util/link-resolver";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { FetchPosition } from "$lib/positions";
import { toTransactionData, type TransactionData } from "$lib/transactions";
import {
  asOfIso,
  fetchPortfolioProto,
  readElections,
  type PortfolioElections,
} from "$lib/portfolioElections";
import { pnlTotals } from "$lib/pnlTotals";
import { todayUtc } from "$lib/filters/businessDate";
import type { Section } from "$lib/securityExtras";
import type { PortfolioIncomeSummary } from "$lib/income";
import { loadIncome } from "$lib/server/income";
import {
  holdingsQuery,
  recentTransactionsQuery,
  type RecentTransactionsQuery,
} from "$lib/server/requests/portfolioDetail";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

/** Holdings shown on the page; the positions page lists the rest. */
export const TOP_HOLDINGS = 20;

export type HoldingRow = {
  security: string;
  quantity: string | null;
  marketValue: string | null;
  profitLoss: string | null;
};

export type PortfolioDetail = {
  portfolio: { id: string; name: string };
  /** YYYY-MM-DD (UTC): the holdings and recent transactions' TRADE_DATE
   * bound. */
  today: string;
  summary: { marketValue: string | null };
  /** `total`: the open positions, after zero-quantity rows are dropped. */
  holdings: Section<{ rows: HoldingRow[]; total: number }>;
  /** undefined: no key, so no income call (no section). */
  income: Section<PortfolioIncomeSummary> | undefined;
  elections: PortfolioElections;
  recent: Section<TransactionData[]>;
};

export type SearchRecent = (
  query: RecentTransactionsQuery,
  apiKey: string | undefined
) => Promise<TransactionData[]>;

/** Transaction/Search with the query's filter, limit and order_by, its
 * securities and portfolios resolved with the caller's key. */
export const searchRecent: SearchRecent = async (query, apiKey) => {
  const results = await new TransactionService(
    apiKey
  ).searchWithSecurityAndPortfolio(
    ZonedDateTime.now().toProto(),
    query.filter,
    query.limit,
    // The default resolver is built without the API key, and the broker
    // rejects keyless GetByIds calls.
    new LinkResolver({ apiKey }),
    query.orderBy
  );
  return toTransactionData(results);
};

export type PortfolioDetailDeps = {
  fetchPortfolioProto: typeof fetchPortfolioProto;
  fetchPosition: typeof FetchPosition;
  loadIncome: typeof loadIncome;
  searchRecent: SearchRecent;
};

const DEFAULT_DEPS: PortfolioDetailDeps = {
  fetchPortfolioProto,
  fetchPosition: FetchPosition,
  loadIncome,
  searchRecent,
};

/** gRPC NOT_FOUND and PERMISSION_DENIED: the key cannot read this id. */
const NOT_FOUND_CODES = [5, 7];

function figureOf(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text === "" ? null : text;
}

function holdingOf(row: Record<string, unknown>): HoldingRow {
  return {
    security: figureOf(row[FieldProto.SECURITY_DESCRIPTION]) ?? "—",
    quantity: figureOf(row[MeasureProto.DIRECTED_QUANTITY]),
    marketValue: figureOf(row[MeasureProto.MARKET_VALUE]),
    profitLoss: figureOf(row[MeasureProto.PROFIT_LOSS]),
  };
}

const isZero = (value: string | null) => value !== null && Number(value) === 0;

/** The open positions: rows whose quantity is zero are closed. */
export function openHoldings(rows: HoldingRow[]): HoldingRow[] {
  return rows.filter((r) => !isZero(r.quantity));
}

/** The largest `n` by market value; rows with none go last. */
export function topHoldings(
  rows: HoldingRow[],
  n = TOP_HOLDINGS
): HoldingRow[] {
  const valueOf = (r: HoldingRow) => {
    const v = r.marketValue === null ? NaN : Number(r.marketValue);
    return Number.isFinite(v) ? v : -Infinity;
  };
  return [...rows].sort((a, b) => valueOf(b) - valueOf(a)).slice(0, n);
}

/** Every holding's market value added up, as /data/positions totals it; null
 * (shown "—", not a partial total) when any holding has none. */
export function totalMarketValue(rows: HoldingRow[]): string | null {
  if (rows.length === 0) return null;
  const totals = pnlTotals(
    rows.map((r) => ({
      label: r.security,
      marketValue: r.marketValue,
      unrealised: r.profitLoss,
      realised: null,
    })),
    { requireMarketValue: false }
  );
  return totals.marketValueRows < rows.length
    ? null
    : String(totals.marketValue);
}

/** `section` kept to `portfolioId`'s holdings and owed payments. */
function incomeOf(
  section: Section<PortfolioIncomeSummary> | undefined,
  portfolioId: string
): Section<PortfolioIncomeSummary> | undefined {
  if (section?.status !== "ok") return section;
  const data = section.data;
  return {
    status: "ok",
    data: {
      ...data,
      rows: data.rows.filter((r) => r.portfolioId === portfolioId),
      owedPayments:
        data.owedPayments.status === "ok"
          ? {
              status: "ok",
              data: {
                ...data.owedPayments.data,
                payments: data.owedPayments.data.payments.filter(
                  (p) => p.portfolioId === portfolioId
                ),
              },
            }
          : data.owedPayments,
    },
  };
}

function logFailure(what: string, e: any) {
  console.error(`${what} failed:`, e?.details ?? e?.message ?? e);
}

/**
 * The page's data, or null when the caller's key finds no such portfolio.
 * Throws when the portfolio lookup itself fails (the page's 502).
 */
export async function loadPortfolioDetail(
  portfolioId: string,
  apiKey: string | undefined,
  deps: PortfolioDetailDeps = DEFAULT_DEPS
): Promise<PortfolioDetail | null> {
  let proto;
  try {
    proto = await deps.fetchPortfolioProto(portfolioId, apiKey);
  } catch (e: any) {
    if (NOT_FOUND_CODES.includes(e?.code)) return null;
    throw e;
  }
  if (!proto) return null;

  const today = todayUtc();
  const h = holdingsQuery(portfolioId, today);
  const [holdings, income, recent] = await Promise.allSettled([
    deps.fetchPosition(
      h.requestData,
      h.positionView,
      h.positionType,
      undefined,
      "asc",
      undefined,
      h.tradeDate,
      h.tradeDateOperator,
      undefined,
      h.portfolioId,
      apiKey
    ),
    deps.loadIncome(apiKey),
    deps.searchRecent(recentTransactionsQuery(portfolioId, today), apiKey),
  ]);

  let holdingsSection: PortfolioDetail["holdings"] = { status: "unavailable" };
  let marketValue: string | null = null;
  if (holdings.status === "fulfilled" && Array.isArray(holdings.value)) {
    const open = openHoldings(holdings.value.map(holdingOf));
    marketValue = totalMarketValue(open);
    holdingsSection = {
      status: "ok",
      data: { rows: topHoldings(open), total: open.length },
    };
  } else if (holdings.status === "rejected") {
    logFailure("Holdings search", holdings.reason);
  }
  if (income.status === "rejected") {
    logFailure("Income load", income.reason);
  }
  if (recent.status === "rejected") {
    logFailure("Recent transactions search", recent.reason);
  }

  return {
    portfolio: { id: portfolioId, name: proto.getPortfolioName() },
    today,
    summary: { marketValue },
    holdings: holdingsSection,
    income:
      income.status === "fulfilled"
        ? incomeOf(income.value, portfolioId)
        : { status: "unavailable" },
    elections: { asOf: asOfIso(proto), elections: readElections(proto) },
    recent:
      recent.status === "fulfilled"
        ? { status: "ok", data: recent.value }
        : { status: "unavailable" },
  };
}
