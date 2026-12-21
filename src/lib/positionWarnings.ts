/**
 * US-392: the P&L warnings of each position, grouped per grid row. Pure.
 *
 * Each row carries its own warnings as `RowWarning`s: a code and, when the
 * warning is about one measure, that measure. Rows show one badge per code,
 * so warnings are grouped by code, keeping the measures each code is about.
 *
 * Used by the /preview/positions-pnl fixtures only: searchPositions is not
 * wired to it yet.
 */
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
const { MeasureProto } = measure_pkg;

/** The P&L warning codes, as ledger-models names them. */
export const POSITION_WARNING_CODES = [
  "STALE_PRICE",
  "NO_PRICE",
  "ZERO_COST",
  "UNSUPPORTED_IN_VIEW",
  "TIPS_NO_CPI",
] as const;
export type PositionWarningCode = (typeof POSITION_WARNING_CODES)[number];

/** One warning on one position. */
export type RowWarning = {
  code: PositionWarningCode;
  /** A MeasureProto value; absent when the warning is about the whole position. */
  measure?: number;
  /** Text for the user, or absent. */
  message?: string;
};

/** A row's warnings for one code, as the grid and panel show them. */
export type PositionWarning = {
  code: PositionWarningCode;
  /** The MeasureProto names this code is about on the row, in order. */
  measures: string[];
  /** The first non-empty message, or "". */
  message: string;
};

// jspb enums are plain name → number objects, with no reverse mapping.
function nameOf(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** The id of a row's warning-panel entry for a code; badges link to it. */
export function warningAnchor(rowId: string, code: string): string {
  return `pnl-warning-${rowId}-${code}`;
}

/** The shape of a PositionProto warning, read without generated types. */
interface PositionWarningLike {
  getCode(): number;
  getMeasure(): number;
}

/**
 * A position proto's warnings, read from `PositionProto.warnings` when the
 * installed ledger-models has it, else none. The old index-based shape (a
 * position index on the response's WarningProtos) is gone in the next
 * ledger-models release, so it is not read.
 *
 * Codes follow `PositionWarningCodeProto` (UNKNOWN_POSITION_WARNING = 0, then
 * the codes in POSITION_WARNING_CODES' order from 1); an unknown code is
 * skipped. An unset measure (UNKNOWN_MEASURE, 0) is a whole-position warning.
 */
export function warningsOfPosition(position: object): RowWarning[] {
  const read = (position as { getWarningsList?: () => PositionWarningLike[] })
    .getWarningsList;
  if (typeof read !== "function") return [];
  const out: RowWarning[] = [];
  for (const warning of read.call(position) ?? []) {
    const code = POSITION_WARNING_CODES[warning.getCode() - 1];
    if (!code) continue;
    const measure = warning.getMeasure();
    out.push(measure ? { code, measure } : { code });
  }
  return out;
}

/** One row's warnings grouped by code, in first-seen order. */
export function groupWarnings(warnings: RowWarning[]): PositionWarning[] {
  const list: PositionWarning[] = [];
  for (const warning of warnings) {
    let entry = list.find((w) => w.code === warning.code);
    if (!entry) {
      entry = { code: warning.code, measures: [], message: "" };
      list.push(entry);
    }
    if (warning.measure !== undefined) {
      const measure = nameOf(MeasureProto, warning.measure);
      if (!entry.measures.includes(measure)) entry.measures.push(measure);
    }
    if (!entry.message && warning.message) entry.message = warning.message;
  }
  return list;
}

/** Grouped warnings per row id. Only rows with warnings get a key. */
export function warningsByPosition(
  rows: Array<{ rowId: string; warnings: RowWarning[] }>
): Record<string, PositionWarning[]> {
  const byRow: Record<string, PositionWarning[]> = {};
  for (const row of rows) {
    if (row.warnings.length > 0) byRow[row.rowId] = groupWarnings(row.warnings);
  }
  return byRow;
}
