/**
 * US-474: the expired options awaiting exercise screen, server side.
 *
 * - fetchExpiredOptions reads positions with the existing FetchPosition
 *   (one TRANSACTION position per portfolio and security, DEFAULT_VIEW,
 *   the same request /data/positions sends for these fields and business
 *   date, US-471's option columns, filtered to PRODUCT_TYPE EQUALS
 *   EQUITY_VANILLA so only options are read) and keeps the rows LS-332 marks
 *   "expired, awaiting exercise" ($lib/optionExpiry). No request field is
 *   added and no expiry is worked out here.
 * - reviewExpiredOption and bookExpiredOption take one listed row and build
 *   its exercise, assignment or expiry with US-473's builder
 *   ($lib/server/optionEvents); only bookExpiredOption sends it, once,
 *   through broker-service, with no retry.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { FetchPosition } from "$lib/positions";
import {
  businessDateFilter,
  isIsoDate,
  resolveBusinessDate,
  todayUtc,
  type BusinessDateState,
} from "$lib/filters/businessDate";
import {
  awaitingRows,
  closeMissingCount,
  type AwaitingRow,
  type BookAnswer,
  type BookKind,
} from "$lib/optionExpiry";
import {
  buildOptionEvent,
  previewRows,
  recordOptionEvent,
  type OptionEventInput,
  type PreviewRow,
} from "$lib/server/optionEvents";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;

/** The request's fields: who holds it, which option, and its terms (SECURITY). */
export const EXPIRED_OPTION_FIELDS = [
  FieldProto.PORTFOLIO_ID,
  FieldProto.PORTFOLIO_NAME,
  FieldProto.SECURITY_ID,
  FieldProto.SECURITY,
];
/** MARKET_VALUE carries LS-332's status warning; DIRECTED_QUANTITY the side. */
export const EXPIRED_OPTION_MEASURES = [
  MeasureProto.DIRECTED_QUANTITY,
  MeasureProto.MARKET_VALUE,
];
export const EXPIRED_OPTION_VIEW = PositionViewProto.DEFAULT_VIEW;
export const EXPIRED_OPTION_TYPE = PositionTypeProto.TRANSACTION;
/** Options only: the query filters PRODUCT_TYPE EQUALS this. */
export const EXPIRED_OPTION_PRODUCT_TYPE = "EQUITY_VANILLA";

/**
 * The business date a review or book request names, as the page's
 * ?businessDate= reads it ("" is today, "all" every date); null when it is
 * neither a date nor "all".
 */
export function businessDateOf(value: string): BusinessDateState | null {
  if (value && value !== "all" && !isIsoDate(value)) return null;
  return resolveBusinessDate(
    new URLSearchParams(value ? { businessDate: value } : {}),
    todayUtc()
  );
}

export type ExpiredOptions = {
  rows: AwaitingRow[];
  closeMissing: number;
  warnings: string[];
};

/** The listed rows for the business date. Throws when the query fails. */
export async function fetchExpiredOptions(
  businessDate: BusinessDateState,
  apiKey: string
): Promise<ExpiredOptions> {
  const { tradeDate, tradeDateOperator } = businessDateFilter(businessDate);
  const warnings: string[] = [];
  const fetched = await FetchPosition(
    { fields: EXPIRED_OPTION_FIELDS, measures: EXPIRED_OPTION_MEASURES },
    EXPIRED_OPTION_VIEW,
    EXPIRED_OPTION_TYPE,
    undefined,
    "asc",
    undefined,
    tradeDate,
    tradeDateOperator,
    undefined,
    undefined,
    apiKey,
    undefined,
    { warnings, productType: EXPIRED_OPTION_PRODUCT_TYPE }
  );
  const rows = Array.isArray(fetched) ? fetched : [];
  return {
    rows: awaitingRows(rows),
    closeMissing: closeMissingCount(rows),
    warnings,
  };
}

const EVENT_KIND = {
  exercise: "EXERCISE",
  assignment: "ASSIGNMENT",
  expiry: "EXPIRY",
} as const;

/**
 * US-473's form input for one row: all its contracts, dated on the
 * option's expiry date (its terms, as sent), settling the same day.
 */
export function eventInputOf(
  row: AwaitingRow,
  kind: BookKind
): OptionEventInput {
  return {
    kind: EVENT_KIND[kind],
    portfolioId: row.portfolioId,
    optionSecurityId: row.securityId,
    contracts: row.contracts,
    tradeDate: row.expiry,
  };
}

/** The transaction US-473's builder makes for the row; nothing is sent. */
export async function reviewExpiredOption(
  row: AwaitingRow,
  kind: BookKind,
  apiKey: string
): Promise<PreviewRow[]> {
  const tx = await buildOptionEvent(eventInputOf(row, kind), apiKey);
  return previewRows(tx.proto);
}

/**
 * Books the row's event once through broker-service (US-473's
 * recordOptionEvent: its builder, then one CreateOrUpdate). A refusal is
 * passed on word for word. No reply, or a reply naming no transaction, is
 * unclear: the ledger may have booked it.
 */
export async function bookExpiredOption(
  row: AwaitingRow,
  kind: BookKind,
  apiKey: string
): Promise<BookAnswer> {
  const result = await recordOptionEvent(eventInputOf(row, kind), apiKey);
  const positionKey = row.positionKey;
  if (result.ok) {
    return result.recordedId
      ? { outcome: "booked", positionKey }
      : { outcome: "unclear", positionKey };
  }
  if (result.source === "no-reply") return { outcome: "unclear", positionKey };
  return {
    outcome: "refused",
    positionKey,
    message: result.refusal,
    source: result.source,
  };
}
