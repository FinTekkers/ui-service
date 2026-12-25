/**
 * US-418: the security page's extra sections (dividends and splits, price
 * history), as the server load hands them to the page. Client-safe: types
 * and the equity product types only. The reads live in
 * $lib/server/security-extras.
 */
import type { Close } from "$lib/free/techVsSp500";

/** Product types whose page lists dividends and splits. The other types
 * never call SearchCorporateActions. SecurityDetail's equity badge reads
 * the same list. */
export const CORPORATE_ACTION_TYPES: readonly string[] = [
  "COMMON_STOCK",
  "PREFERRED_STOCK",
  "ADR",
  "ETF",
];

/** US-453: one part of a dividend's tax split (LM-676
 * DividendTaxSplitProto). `taxType` is the DividendTaxTypeProto name;
 * `perShare` the stored amount per share, as sent; `status` null when the
 * ledger sent neither ESTIMATED nor FINAL. */
export type TaxSplit = {
  taxType: string;
  perShare: string | null;
  status: "ESTIMATED" | "FINAL" | null;
};

/** Ex-date as YYYY-MM-DD; amount as the decimal string sent; currency is
 * the settlement currency's cash id. A missing field is null. An empty
 * `taxSplits` means the split is not known yet, never 0. `uuid` (US-477)
 * is the DividendProto's id, which a dividend deposit's dividend_id names. */
export type Dividend = {
  uuid: string | null;
  exDate: string | null;
  amount: string | null;
  currency: string | null;
  taxSplits: TaxSplit[];
};

/** A `to`-for-`from` split, quantities as the decimal strings sent. */
export type Split = {
  exDate: string | null;
  from: string | null;
  to: string | null;
};

/** `sharesHeld` (US-453) is today's DIRECTED_QUANTITY of the security
 * across the caller's portfolios, as sent; null when it is not known. */
export type CorporateActions = {
  dividends: Dividend[];
  splits: Split[];
  sharesHeld: string | null;
};

/** A section's data, or "unavailable" when its read failed. */
export type Section<T> = { status: "ok"; data: T } | { status: "unavailable" };

/** An absent key means the page shows no such section. */
export type SecurityExtras = {
  corporateActions?: Section<CorporateActions>;
  priceHistory?: Section<Close[]>;
};

function trimZeros(decimal: string): string {
  return decimal.includes(".")
    ? decimal.replace(/0+$/, "").replace(/\.$/, "")
    : decimal;
}

/** "4-for-1" from from 1.000000 and to 4.000000; null when either side is
 * missing, never a guess. */
export function splitRatio(split: Split): string | null {
  if (!split.from || !split.to) return null;
  return `${trimZeros(split.to)}-for-${trimZeros(split.from)}`;
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * US-453: a stored per-share tax split times the shares held, rounded half
 * away from zero to cents, for display only. Exact: BigInt on the decimal
 * strings, no Number. "0.066227" on "1000" is "66.23". Null when either
 * value is not a plain decimal.
 */
export function splitAmount(perShare: string, shares: string): string | null {
  const a = DECIMAL.exec(perShare.trim());
  const b = DECIMAL.exec(shares.trim());
  if (!a || !b) return null;
  const scale = (a[3] ?? "").length + (b[3] ?? "").length;
  let units = BigInt(a[2] + (a[3] ?? "")) * BigInt(b[2] + (b[3] ?? ""));
  // Rescale to cents, rounding the dropped digits half away from zero.
  if (scale > 2) {
    const divisor = 10n ** BigInt(scale - 2);
    units = (units * 2n + divisor) / (divisor * 2n);
  } else {
    units *= 10n ** BigInt(2 - scale);
  }
  const negative = (a[1] === "-") !== (b[1] === "-") && units !== 0n;
  const digits = units.toString().padStart(3, "0");
  return `${negative ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}
