/**
 * US-453: the portfolios page's dividend income and owed cash, as the
 * server load ($lib/server/income) hands them to the page. Client-safe:
 * types only.
 *
 * Every figure is the ledger's decimal string, as received. null means the
 * figure is not known (its call failed, or the reply had no measure) and
 * shows "—", never 0. An owed or settled search that has no row for a
 * holding is an empty result and reads "0".
 */
import type { Section } from "$lib/securityExtras";

/** One portfolio's holding of one equity or ETF. */
export type IncomeRow = {
  portfolioId: string;
  portfolioName: string | null;
  /** The security's exchange ticker, else its first identifier. */
  security: string;
  /** DIVIDEND_INCOME, no status filter: owed and paid credits both. */
  income: string | null;
  /** DIVIDEND_INCOME of its PENDING credits. */
  owed: string | null;
  /** DIVIDEND_INCOME of its SETTLED credits. */
  settled: string | null;
};

/** One PENDING dividend deposit, as stored. */
export type OwedPayment = {
  portfolioId: string;
  amount: string | null;
  /** The settlement date as YYYY-MM-DD; null when the ledger has none. */
  payDate: string | null;
};

export type PortfolioIncomeSummary = {
  rows: IncomeRow[];
  /** True when the owed (PENDING) search failed: every owed figure is null. */
  owedUnavailable: boolean;
  /** True when the settled search failed: every settled figure is null. */
  settledUnavailable: boolean;
  owedPayments: Section<{ payments: OwedPayment[]; truncated: boolean }>;
};
