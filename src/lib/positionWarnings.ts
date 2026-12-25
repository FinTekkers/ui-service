/**
 * US-392: the P&L warnings of each position, grouped per grid row. Pure.
 *
 * Each row carries its own warnings as `RowWarning`s: a code and, when the
 * warning is about one measure, that measure. Rows show one badge per code,
 * so warnings are grouped by code, keeping the measures each code is about.
 *
 * Rows on /data/positions (elementsToReturn, US-405) and the
 * /preview/positions-pnl fixtures read them with warningsOfPosition; the
 * response's request-level texts are read through pageMessages (US-393).
 */
import type { QueryPositionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb";
import type { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import type { AbsenceReason } from "$lib/optionValuation";
const { MeasureProto } = measure_pkg;
const { ErrorCode } = error_pkg;

/** The P&L warning codes, as ledger-models names them. */
export const POSITION_WARNING_CODES = [
  "STALE_PRICE",
  "NO_PRICE",
  "ZERO_COST",
  "UNSUPPORTED_IN_VIEW",
  "TIPS_NO_CPI",
] as const;
export type PositionWarningCode = (typeof POSITION_WARNING_CODES)[number];

/** ErrorCode value → P&L warning code, built from the enum by name. */
const CODE_BY_VALUE = new Map<number, PositionWarningCode>(
  POSITION_WARNING_CODES.flatMap((name) => {
    const value = (ErrorCode as unknown as Record<string, number | undefined>)[
      name
    ];
    return value === undefined ? [] : [[value, name] as const];
  })
);

/** The text a warning shows when its detail carries none. */
const DEFAULT_MESSAGE: Record<PositionWarningCode, string> = {
  STALE_PRICE: "The price is older than the as-of date. Values use that price.",
  NO_PRICE:
    "No price at or before the as-of date. Market value, unrealized P&L and P&L % are absent.",
  ZERO_COST: "Cost basis is 0.00, so P&L % is not defined.",
  UNSUPPORTED_IN_VIEW: "This measure is not defined in this position view.",
  TIPS_NO_CPI:
    "No CPI-U index ratio for the as-of date, so the inflation-adjusted values are absent.",
};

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

/**
 * US-393: the `message_for_user` texts of a response's errors and warnings
 * (e.g. LM-587's "no holdings for SPY on or before …"), in order, without
 * empty texts. Warnings about one position live on `PositionProto.warnings`
 * and are row badges (warningsOfPosition), not page messages.
 */
export function pageMessages(response: QueryPositionResponseProto): string[] {
  const summary = response.getErrorsOrWarnings();
  if (!summary) return [];
  return [...summary.getErrorsList(), ...summary.getWarningsList()]
    .map((w) => w.getDetail()?.getMessageForUser())
    .filter((t): t is string => !!t);
}

/** The id of a row's warning-panel entry for a code; badges link to it. */
export function warningAnchor(rowId: string, code: string): string {
  return `pnl-warning-${rowId}-${code}`;
}

/**
 * A position proto's warnings, read from `PositionProto.warnings` (repeated
 * WarningProto, LM-585).
 *
 * Codes are ErrorCode values, matched by name; other codes are skipped. An
 * unset measure (0) is a whole-position warning. The message is the
 * detail's message_for_user, else the code's default text.
 */
export function warningsOfPosition(position: PositionProto): RowWarning[] {
  const out: RowWarning[] = [];
  for (const warning of position.getWarningsList()) {
    const code = CODE_BY_VALUE.get(warning.getCode());
    if (!code) continue;
    const measure = warning.getMeasure();
    const message =
      warning.getDetail()?.getMessageForUser() || DEFAULT_MESSAGE[code];
    out.push(measure ? { code, measure, message } : { code, message });
  }
  return out;
}

/**
 * US-472: why a position's measures are absent, keyed by MeasureProto
 * value: the first warning naming each measure, with any ErrorCode (e.g.
 * LS-330's NO_IMPLIED_VOLATILITY), read by name. The message is the
 * detail's message_for_user, or "". Whole-position warnings are left to
 * warningsOfPosition.
 */
export function measureReasonsOfPosition(
  position: PositionProto
): Record<number, AbsenceReason> {
  const out: Record<number, AbsenceReason> = {};
  for (const warning of position.getWarningsList()) {
    const measure = warning.getMeasure();
    if (!measure || Object.prototype.hasOwnProperty.call(out, measure)) {
      continue;
    }
    out[measure] = {
      code: nameOf(ErrorCode, warning.getCode()),
      message: warning.getDetail()?.getMessageForUser() ?? "",
    };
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
