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
 *    portfolio's rows. A dividend deposit sits on the cash security, so
 *    each owed payment is labelled from its dividend_id: the dividends of
 *    this portfolio's holdings with dividends owed (and only those) are
 *    read with fetchCorporateActions, and the holding whose dividend has
 *    that uuid names it. A failed or fruitless search leaves it unnamed;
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
import { fetchCorporateActions } from "$lib/server/corporate-actions";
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
  /** `missingMarketValue` of the `holdingCount` open holdings have no
   * market value; both 0 when the holdings could not be loaded.
   * US-523: `profitLoss` adds up every open holding's P&L (null shows
   * "—"); `profitLossCount` is the securities summed. */
  summary: {
    marketValue: string | null;
    missingMarketValue: number;
    holdingCount: number;
    profitLoss: string | null;
    profitLossCount: number;
  };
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
  fetchCorporateActions: typeof fetchCorporateActions;
};

const DEFAULT_DEPS: PortfolioDetailDeps = {
  fetchPortfolioProto,
  fetchPosition: FetchPosition,
  loadIncome,
  searchRecent,
  fetchCorporateActions,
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

/** US-523: every open holding's P&L added up, over the same rows as
 * totalMarketValue (every open holding, before the list is cut to 20).
 * `value` is null (shown "—", not a partial total) when any holding has no
 * market value, or when no holding has a P&L at all. `count` is the
 * securities summed: rows with a P&L, so cash (no P&L) neither nulls the
 * total nor counts. Only adds up the page's own rows; no new formula. */
export function totalProfitLoss(rows: HoldingRow[]): {
  value: string | null;
  count: number;
} {
  const totals = pnlTotals(
    rows.map((r) => ({
      label: r.security,
      marketValue: r.marketValue,
      unrealised: r.profitLoss,
      realised: null,
    })),
    { requireMarketValue: true }
  );
  if (rows.some((r) => r.marketValue === null) || totals.included === 0) {
    return { value: null, count: totals.included };
  }
  return { value: String(totals.unrealised), count: totals.included };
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

/** `section` kept to `portfolioId`'s holdings and owed payments, each
 * payment named by `owners` (dividend uuid → holding) or left null. */
function incomeOf(
  section: Section<PortfolioIncomeSummary> | undefined,
  portfolioId: string,
  owners: Map<string, string>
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
                payments: data.owedPayments.data.payments
                  .filter((p) => p.portfolioId === portfolioId)
                  .map((p) => ({
                    ...p,
                    security:
                      p.dividendId === null
                        ? null
                        : owners.get(p.dividendId) ?? null,
                  })),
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
 * US-477: dividend uuid → the holding it belongs to. Only `portfolioId`'s
 * holdings with dividends owed are searched, one call each in parallel,
 * and only when the portfolio has an owed payment with a dividend_id. A
 * failed search is logged and names nothing.
 */
async function dividendOwners(
  section: Section<PortfolioIncomeSummary> | undefined,
  portfolioId: string,
  apiKey: string | undefined,
  deps: PortfolioDetailDeps
): Promise<Map<string, string>> {
  const owners = new Map<string, string>();
  if (!apiKey || section?.status !== "ok") return owners;
  const { rows, owedPayments } = section.data;
  if (
    owedPayments.status !== "ok" ||
    !owedPayments.data.payments.some(
      (p) => p.portfolioId === portfolioId && p.dividendId !== null
    )
  ) {
    return owners;
  }
  const owing = rows.filter(
    (r) =>
      r.portfolioId === portfolioId &&
      r.securityId !== null &&
      r.owed !== null &&
      !isZero(r.owed)
  );
  const searches = await Promise.allSettled(
    owing.map((r) => deps.fetchCorporateActions(r.securityId!, apiKey))
  );
  searches.forEach((search, i) => {
    if (search.status === "rejected") {
      logFailure(`Dividends search for ${owing[i].security}`, search.reason);
      return;
    }
    for (const d of search.value.dividends) {
      if (d.uuid !== null) owners.set(d.uuid, owing[i].security);
    }
  });
  return owners;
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
  let missingMarketValue = 0;
  let holdingCount = 0;
  let profitLoss: string | null = null;
  let profitLossCount = 0;
  if (holdings.status === "fulfilled" && Array.isArray(holdings.value)) {
    const open = openHoldings(holdings.value.map(holdingOf));
    marketValue = totalMarketValue(open);
    missingMarketValue = open.filter((r) => r.marketValue === null).length;
    holdingCount = open.length;
    ({ value: profitLoss, count: profitLossCount } = totalProfitLoss(open));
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
  const owners =
    income.status === "fulfilled"
      ? await dividendOwners(income.value, portfolioId, apiKey, deps)
      : new Map<string, string>();

  return {
    portfolio: { id: portfolioId, name: proto.getPortfolioName() },
    today,
    summary: {
      marketValue,
      missingMarketValue,
      holdingCount,
      profitLoss,
      profitLossCount,
    },
    holdings: holdingsSection,
    income:
      income.status === "fulfilled"
        ? incomeOf(income.value, portfolioId, owners)
        : { status: "unavailable" },
    elections: { asOf: asOfIso(proto), elections: readElections(proto) },
    recent:
      recent.status === "fulfilled"
        ? { status: "ok", data: recent.value }
        : { status: "unavailable" },
  };
}
