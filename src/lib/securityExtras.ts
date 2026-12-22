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

/** Ex-date as YYYY-MM-DD; amount as the decimal string sent; currency is
 * the settlement currency's cash id. A missing field is null. */
export type Dividend = {
  exDate: string | null;
  amount: string | null;
  currency: string | null;
};

/** A `to`-for-`from` split, quantities as the decimal strings sent. */
export type Split = {
  exDate: string | null;
  from: string | null;
  to: string | null;
};

export type CorporateActions = { dividends: Dividend[]; splits: Split[] };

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
