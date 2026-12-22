/**
 * US-428: the positions page's strategy view. Client-safe: no gRPC imports.
 */

/** PositionGrid's label for a position with no strategy. */
export const UNASSIGNED_STRATEGY = "Unassigned";

export type StrategyGroup<T> = { strategy: string; rows: T[] };

/**
 * One group per distinct value of `row[key]`, in first-seen order; a null,
 * undefined or blank value goes under "Unassigned". Every row lands in
 * exactly one group, in its input order. Only own keys are read.
 */
export function groupByStrategy<T extends Record<string | number, any>>(
  rows: T[],
  key: string | number
): StrategyGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const value = Object.hasOwn(row, key) ? row[key] : null;
    const strategy =
      value == null || String(value).trim() === ""
        ? UNASSIGNED_STRATEGY
        : String(value);
    const group = groups.get(strategy);
    if (group) group.push(row);
    else groups.set(strategy, [row]);
  }
  return Array.from(groups, ([strategy, rows]) => ({ strategy, rows }));
}
