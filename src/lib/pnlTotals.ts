/**
 * US-392: portfolio P&L totals for the /preview/positions-pnl grid. Pure.
 *
 * Rules (the item defines P&L %; LM-585 leaves portfolio totals to the UI):
 * - A row is included only when its market value and unrealised P&L
 *   (PROFIT_LOSS) are both numbers. Its cost is market value − unrealised
 *   P&L, as PROFIT_LOSS is market value − cost. `excluded` counts the rest.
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
  excluded: number;
  excludedLabels: string[];
};

function numberOf(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function pnlTotals(rows: PnlInput[]): PnlTotals {
  let marketValue = 0;
  let unrealised = 0;
  let realised: number | null = null;
  const excludedLabels: string[] = [];

  for (const row of rows) {
    const mv = numberOf(row.marketValue);
    const pl = numberOf(row.unrealised);
    if (mv === null || pl === null) {
      excludedLabels.push(row.label);
      continue;
    }
    marketValue += mv;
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
    excluded: excludedLabels.length,
    excludedLabels,
  };
}
