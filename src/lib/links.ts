import { base } from "$app/paths";

/**
 * Href for a menu entry. Internal entries are absolute paths ("/data/...")
 * so they resolve the same from every page; prefix them with the app's base
 * path. External URLs pass through unchanged.
 */
export const menuHref = (url: string): string =>
  url.startsWith("/") ? base + url : url;

/** US-475: a portfolio's own page. */
export const portfolioDetailHref = (portfolioId: string): string =>
  `/data/portfolios/${encodeURIComponent(portfolioId)}`;

/** The transactions page scoped to one portfolio. The /data/transactions
 * page-server reads portfolioId and routes to FetchTransactionByPortfolio
 * (PORTFOLIO_ID PositionFilter), mirroring the positions-side wiring fixed
 * under second-brain#220 / PR #123. */
export const portfolioTransactionsHref = (portfolioId: string): string =>
  `/data/transactions?portfolioId=${encodeURIComponent(portfolioId)}`;

/**
 * The positions page scoped to one portfolio.
 *
 * Only request measures the ledger-service position-search currently
 * implements. ACCRUED_INTEREST, DIRTY_PRICE, CLEAN_PRICE, CONVEXITY,
 * MODIFIED_DURATION, and UNADJUSTED_COST_BASIS return UNIMPLEMENTED today
 * (they live in the valuation pipeline, not the position search) and a
 * single unsupported measure 500s the whole positions page. Backend gap
 * tracked in second-brain#219; restore the bond analytics columns here once
 * that issue is closed.
 *
 * View defaults:
 *   - positionType=TRANSACTION rolls up positions at the transaction level
 *     (current state), not per tax lot — what a portfolio manager wants on
 *     first load.
 *   - businessDate=today (US-291) sends TRADE_DATE <= today, which excludes
 *     future-dated trades while including today's. A PM checking their book
 *     at end-of-day expects trades booked today to appear.
 *   - hideZeros suppresses positions whose every measure is zero.
 *   - portfolioId scopes the search to the portfolio. The /data/positions
 *     page-server wires this through to FetchPosition's PORTFOLIO_ID filter.
 */
export function portfolioPositionsHref(
  portfolioId: string,
  today: string = new Date().toISOString().slice(0, 10)
): string {
  const params = new URLSearchParams({
    portfolioId,
    fields: "SECURITY_DESCRIPTION,PORTFOLIO_NAME",
    measures:
      "DIRECTED_QUANTITY,MARKET_VALUE,PROFIT_LOSS,CURRENT_YIELD,YIELD_TO_MATURITY",
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
    businessDate: today,
    hideZeros: "true",
  });
  return `/data/positions?${params.toString()}`;
}
