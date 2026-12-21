/**
 * US-393: display helpers for /data/positions with "Look through ETFs" on.
 * Pure, and browser-safe (no gRPC imports).
 *
 * Rows come from $lib/positions: keyed by FieldProto / MeasureProto number,
 * plus the server's look-through tags (`_lineKind`, `_via`, `_securityKey`).
 * Every value is the server's. Combine only puts rows the server returned
 * for one security on one line and sums their quantity; it never changes the
 * request and computes nothing else.
 */
import { Decimal } from "decimal.js";

export type LookthroughRow = Record<string | number, any> & {
  _lineKind?: string;
  _via?: string;
  _securityKey?: string;
  _combined?: boolean;
  _combinedDirect?: boolean;
};

// Fields that name the security. The cash and premium/discount labels go in
// the first of these the request has, so a portfolio column keeps its value.
const SECURITY_LABEL_FIELDS = [
  "SECURITY",
  "SECURITY_DESCRIPTION",
  "IDENTIFIER",
  "SECURITY_ISSUER_NAME",
  "SECURITY_ID",
];
// The fields that carry the security's id, which combine groups on.
const SECURITY_KEY_FIELDS = ["SECURITY", "SECURITY_ID"];

const LINE_LABELS: Record<string, string> = {
  CASH_AND_OTHER: "Cash & other",
  PREMIUM_DISCOUNT: "ETF premium/discount",
};

/** The column for a row's label and badge: a security field, else the first. */
export function labelColumn(fields: string[]): number {
  const index = fields.findIndex((f) => SECURITY_LABEL_FIELDS.includes(f));
  return index === -1 ? 0 : index;
}

/** "Cash & other" or "ETF premium/discount" for those lines, else null. */
export function lineLabel(row: LookthroughRow): string | null {
  const kind = row._lineKind;
  return kind && Object.hasOwn(LINE_LABELS, kind) ? LINE_LABELS[kind] : null;
}

/** "via SPY" on look-through lines, "direct + via SPY" on a combined row. */
export function badgeText(row: LookthroughRow): string | null {
  if (!row._via) return null;
  if (row._combined) {
    return `${row._combinedDirect ? "direct + " : ""}via ${row._via}`;
  }
  return row._lineKind && row._lineKind !== "DIRECT" ? `via ${row._via}` : null;
}

/**
 * Why combine can't run for these fields and measures, or null if it can.
 * It needs the security's id to group on and the quantity to sum.
 */
export function combineBlocker(
  fields: string[],
  measures: string[]
): string | null {
  const missing: string[] = [];
  if (!fields.some((f) => SECURITY_KEY_FIELDS.includes(f))) {
    missing.push("the Security field");
  }
  if (!measures.includes("DIRECTED_QUANTITY")) {
    missing.push("the Directed Quantity measure");
  }
  return missing.length === 0
    ? null
    : `To combine, add ${missing.join(" and ")} to the request.`;
}

/** The row keys combine matches on: every requested field but the id ones. */
export function matchKeys(
  fields: string[],
  fieldKeys: (string | number)[]
): (string | number)[] {
  return fieldKeys.filter((_, i) => !SECURITY_KEY_FIELDS.includes(fields[i]));
}

function isHolding(row: LookthroughRow): boolean {
  return (
    !!row._securityKey &&
    (row._lineKind === undefined ||
      row._lineKind === "DIRECT" ||
      row._lineKind === "DERIVED")
  );
}

function quantityOf(row: LookthroughRow, key: string | number): Decimal | null {
  const value = row[key];
  if (value == null || value === "") return null;
  try {
    return new Decimal(value);
  } catch {
    return null;
  }
}

/**
 * Rows with each security held more than one way (directly and via an ETF,
 * or via two ETFs) on one row, in the first row's place. A group needs a
 * look-through (DERIVED) row: rows held only directly stay as they are. The row keeps the
 * first row's field values, `quantityKey` is the sum of the rows'
 * quantities, and every other measure is left out (shown as —). Rows match
 * on `_securityKey` and the `match` keys' values, e.g. the portfolio. Cash &
 * other and premium/discount lines, rows without a security id, and groups
 * where a quantity is missing are returned as they are.
 */
export function combineRows(
  rows: LookthroughRow[],
  quantityKey: string | number,
  measureKeys: (string | number)[],
  match: (string | number)[]
): LookthroughRow[] {
  const groups = new Map<string, LookthroughRow[]>();
  const keyOf = (row: LookthroughRow) =>
    JSON.stringify([row._securityKey, ...match.map((k) => row[k] ?? null)]);
  for (const row of rows) {
    if (!isHolding(row)) continue;
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }

  const out: LookthroughRow[] = [];
  for (const row of rows) {
    if (!isHolding(row)) {
      out.push(row);
      continue;
    }
    const group = groups.get(keyOf(row)) as LookthroughRow[];
    const quantities = group.map((r) => quantityOf(r, quantityKey));
    if (
      group.length < 2 ||
      !group.some((r) => r._lineKind === "DERIVED") ||
      quantities.some((q) => q === null)
    ) {
      out.push(row);
      continue;
    }
    if (group[0] !== row) continue; // folded into the group's first row

    const combined: LookthroughRow = { ...row };
    for (const key of measureKeys) delete combined[key];
    combined[quantityKey] = (quantities as Decimal[])
      .reduce((sum, q) => sum.plus(q), new Decimal(0))
      .toFixed();
    const vias = [...new Set(group.map((r) => r._via).filter(Boolean))];
    combined._combined = true;
    combined._combinedDirect = group.some((r) => r._lineKind !== "DERIVED");
    combined._lineKind = combined._combinedDirect ? "DIRECT" : "DERIVED";
    combined._via = vias.join(", ");
    out.push(combined);
  }
  return out;
}
