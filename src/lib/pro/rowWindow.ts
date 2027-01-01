/**
 * US-524: the pro lists' 100-row window. Pure code, no fetch: both lists
 * load every row once, and "Show 100 more" only slices more of the rows
 * the page already has, in the same order.
 */

/** Rows shown at first, and added per "Show 100 more" click. */
export const ROW_STEP = 100;

/** The first `shown` rows, in the order given. */
export function windowRows<T>(rows: readonly T[], shown: number): T[] {
  return rows.slice(0, shown);
}

/** The next window after one "Show 100 more" click, capped at the total. */
export function showMore(shown: number, total: number): number {
  return Math.min(shown + ROW_STEP, total);
}

/** "1 transaction", "250 transactions", "2,431 securities". */
export function countText(total: number, one: string, many: string): string {
  const grouped = total.toLocaleString("en-US");
  return `${grouped} ${total === 1 ? one : many}`;
}

/**
 * One ProList column. `text` is what the cell shows; `sortValue` is what
 * it sorts on, so a computed column (a date shown as "21 Dec 2026", Side
 * in sentence case, a product-type label) sorts on its raw value, never
 * on display text. Without `sortValue` the cell text sorts.
 */
export type ProColumn<T> = {
  key: string;
  label: string;
  align?: "left" | "right";
  mono?: boolean;
  // Method shorthand, not function properties: their parameters check
  // bivariantly, so a ProColumn<TransactionData> is a ProColumn<unknown>
  // and Svelte 3 (no component generics) still type-checks the ProList
  // boundary without `any`.
  text(row: T): string;
  href?(row: T): string | undefined;
  sortValue?(row: T): string | number;
};
