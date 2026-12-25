export function formatAmount(amount: string | number): string {
  const numAmount = typeof amount === "string" ? parseFloat(amount) : amount;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
  }).format(numAmount);
}

export function formatPercent(value: string | number): string {
  const numValue = typeof value === "string" ? parseFloat(value) : value;
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numValue / 100);
}

/** A 0-1 ratio as a percent: 0.05 shows as 5.00%. */
export function formatRatioPercent(value: string | number): string {
  const numValue = typeof value === "string" ? parseFloat(value) : value;
  return new Intl.NumberFormat("en-US", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numValue);
}

type Shown = string | number | null | undefined;

function finiteOf(value: Shown): number | null {
  if (value == null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = typeof value === "string" ? Number(value) : value;
  return Number.isFinite(n) ? n : null;
}

/** A value no formatter can read, shown as it came; null or undefined as "". */
function unchanged(value: Shown): string {
  return value == null ? "" : String(value);
}

/**
 * US-487: a quantity (contracts, shares or face value) as a plain number with
 * thousands separators and no $: 1000000 shows as 1,000,000. A value that is
 * not a finite number is returned unchanged.
 */
export function formatQuantity(value: Shown): string {
  const n = finiteOf(value);
  if (n === null) return unchanged(value);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(n);
}

/**
 * US-487: an implied volatility (a 0-1 ratio) as a percent with 2 decimals:
 * 0.2967 shows as 29.67%. A value that is not a finite number is returned
 * unchanged.
 */
export function formatVolatility(value: Shown): string {
  const n = finiteOf(value);
  return n === null ? unchanged(value) : formatRatioPercent(n);
}

/**
 * US-487: a greek (delta, gamma, theta, vega, rho) with at most 4 decimals.
 * One smaller than 0.001 in size shows 4 significant digits instead, so it
 * never rounds to 0. A value that is not a finite number is returned
 * unchanged.
 */
export function formatGreek(value: Shown): string {
  const n = finiteOf(value);
  if (n === null) return unchanged(value);
  const tiny = n !== 0 && Math.abs(n) < 0.001;
  return new Intl.NumberFormat(
    "en-US",
    tiny ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 4 }
  ).format(n);
}

/**
 * US-487: one option measure's value for display, by measure: implied
 * volatility as a percent, DELTA_SHARES (a share count) as a quantity, every
 * other option measure (model price and the greeks) as a greek.
 */
export function formatOptionMeasure(measure: string, value: Shown): string {
  if (measure === "IMPLIED_VOLATILITY") return formatVolatility(value);
  if (measure === "DELTA_SHARES") return formatQuantity(value);
  return formatGreek(value);
}
