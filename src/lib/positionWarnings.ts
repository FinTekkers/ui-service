/**
 * US-392: the LM-585 position warnings of one QueryPositionResponseProto,
 * grouped per grid row. Pure: it reads the response and nothing else.
 *
 * Each WarningProto in `errors_or_warnings.warnings` names one position (by
 * `position_index`, an index into this same message's `positions`) and one
 * measure. Rows show one badge per code, so warnings are grouped by row and
 * code, keeping the measures each code is about. A warning with no
 * `position_warning`, or an index outside `positions`, goes under
 * PORTFOLIO_KEY.
 *
 * warningsByPosition is used by the /preview/positions-pnl fixtures only;
 * searchPositions reads page-level texts through pageMessages (US-393).
 */
import type { QueryPositionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
const { ErrorCode } = error_pkg;
const { MeasureProto } = measure_pkg;

export const PORTFOLIO_KEY = "portfolio";

export type PositionWarning = {
  /** The ErrorCode name, e.g. `STALE_PRICE`. */
  code: string;
  /** The MeasureProto names this code is about on the row, in order. */
  measures: string[];
  /** The first non-empty `detail.message_for_user`, or "". */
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
 * US-393: the `message_for_user` texts of a response's errors and of its
 * warnings that name no position (e.g. LM-587's "no holdings for SPY on or
 * before …"), in order, without empty texts. Warnings about one position
 * are row badges (warningsByPosition), not page messages.
 */
export function pageMessages(response: QueryPositionResponseProto): string[] {
  const summary = response.getErrorsOrWarnings();
  if (!summary) return [];
  const texts = [
    ...summary.getErrorsList().map((e) => e.getDetail()?.getMessageForUser()),
    ...summary
      .getWarningsList()
      .filter((w) => !w.hasPositionWarning())
      .map((w) => w.getDetail()?.getMessageForUser()),
  ];
  return texts.filter((t): t is string => !!t);
}

/** The id of a row's warning-panel entry for a code; badges link to it. */
export function warningAnchor(rowId: string, code: string): string {
  return `pnl-warning-${rowId}-${code}`;
}

/**
 * Warnings per row id. `rowIds[i]` is the grid row of `positions[i]`.
 * Only rows with warnings get a key.
 */
export function warningsByPosition(
  response: QueryPositionResponseProto,
  rowIds: string[]
): Record<string, PositionWarning[]> {
  const byRow = new Map<string, PositionWarning[]>();
  const warnings = response.getErrorsOrWarnings()?.getWarningsList() ?? [];
  for (const warning of warnings) {
    const subject = warning.getPositionWarning();
    const index = subject ? subject.getPositionIndex() : -1;
    const rowId =
      index >= 0 && index < rowIds.length ? rowIds[index] : PORTFOLIO_KEY;
    const code = nameOf(ErrorCode, warning.getCode());
    const message = warning.getDetail()?.getMessageForUser() ?? "";

    const list = byRow.get(rowId) ?? [];
    let entry = list.find((w) => w.code === code);
    if (!entry) {
      entry = { code, measures: [], message: "" };
      list.push(entry);
      byRow.set(rowId, list);
    }
    if (subject) {
      const measure = nameOf(MeasureProto, subject.getMeasure());
      if (!entry.measures.includes(measure)) entry.measures.push(measure);
    }
    if (!entry.message && message) entry.message = message;
  }
  return Object.fromEntries(byRow);
}
