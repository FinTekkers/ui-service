/**
 * US-392: portfolio P&L totals for the /preview/positions-pnl grid, and
 * (US-405) for /data/positions. Pure.
 *
 * Rules (US-392 defines P&L % for the preview; LM-585 leaves portfolio
 * totals to the UI). /data/positions sums returned values only: it never
 * shows `cost` or `pnlPercent` (ui-service may not derive P&L there).
 * - A row is included only when its unrealised P&L (PROFIT_LOSS) is a
 *   number and, with `requireMarketValue` (the default), its market value
 *   too. Its cost is market value − unrealised P&L, as PROFIT_LOSS is
 *   market value − cost. `excluded` counts the rest. /data/positions
 *   requires market value only when MARKET_VALUE is requested.
 * - An excluded row adds nothing to any total, its realised P&L included:
 *   a row with no price drops out of the realised total too.
 * - Realised P&L sums the included rows that have it. It is `null` when
 *   none does (e.g. the TAX_LOT view, where LM-585 makes it absent), never 0.
 * - P&L % = total unrealised P&L ÷ total cost of the included rows, as a
 *   0-1 ratio (0.0255 means 2.55%, as the PROFIT_LOSS_PERCENT measure). It
 *   is `null` when that cost is 0.
 */

export type PnlInput = {
  label: string;
  marketValue: unknown;
  unrealised: unknown;
  realised: unknown;
};

export type PnlTotals = {
  marketValue: number;
  unrealised: number;
  realised: number | null;
  cost: number;
  /** 0-1 ratio: 0.0255 means 2.55%. */
  pnlPercent: number | null;
  /** Rows summed. With none, there is no total: the grid shows —, not 0. */
  included: number;
  excluded: number;
  excludedLabels: string[];
};

function numberOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function pnlTotals(
  rows: PnlInput[],
  opts: { requireMarketValue?: boolean } = {}
): PnlTotals {
  const requireMarketValue = opts.requireMarketValue ?? true;
  let marketValue = 0;
  let unrealised = 0;
  let realised: number | null = null;
  let included = 0;
  const excludedLabels: string[] = [];

  for (const row of rows) {
    const mv = numberOf(row.marketValue);
    const pl = numberOf(row.unrealised);
    if (pl === null || (requireMarketValue && mv === null)) {
      excludedLabels.push(row.label);
      continue;
    }
    included += 1;
    marketValue += mv ?? 0;
    unrealised += pl;
    const r = numberOf(row.realised);
    if (r !== null) realised = (realised ?? 0) + r;
  }

  const cost = marketValue - unrealised;
  return {
    marketValue,
    unrealised,
    realised,
    cost,
    pnlPercent: cost === 0 ? null : unrealised / cost,
    included,
    excluded: excludedLabels.length,
    excludedLabels,
  };
}
