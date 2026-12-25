/**
 * US-474: the expired options awaiting exercise screen
 * (/data/options/expired). Pure: no gRPC, no Svelte, safe in the browser.
 *
 * - awaitingRows keeps the position rows whose ledger status (LS-332, read
 *   by US-471's optionOfPosition) has the code EXPIRED, i.e. "expired,
 *   awaiting exercise". It matches the code, never the sentence, and works
 *   out no expiry: the ledger's status is the only input.
 * - The book state machine (startBooking, bookSubmit, reloadDone) drives the
 *   page's one Book button: disabled while a request runs, and every answer
 *   reloads the list before Book can be used again.
 */
import { Decimal } from "decimal.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import type { OptionCells } from "$lib/positionOption";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

export type Side = "LONG" | "SHORT";
export type BookKind = "exercise" | "assignment" | "expiry";
export const BOOK_KINDS: readonly BookKind[] = [
  "exercise",
  "assignment",
  "expiry",
];

/** One listed position: one option in one portfolio. */
export type AwaitingRow = {
  /** `portfolioId:securityId`. */
  positionKey: string;
  portfolioId: string;
  portfolioName: string;
  securityId: string;
  /** The option's OSI symbol as stored, or "". */
  osi: string;
  putCall: string;
  strike: string;
  /** YYYY-MM-DD, from the option's terms. */
  expiry: string;
  side: Side;
  /** DIRECTED_QUANTITY as sent, e.g. "-885". */
  quantity: string;
  /** Contracts open: the quantity without its sign, e.g. "885". */
  contracts: string;
  /** The ledger's status text, as sent. */
  status: string;
};

/** A row as FetchPosition returns it ($lib/positions elementsToReturn). */
type FetchedRow = Record<string, unknown> & { option?: OptionCells };

const text = (value: unknown) =>
  typeof value === "string" ? value : value == null ? "" : String(value);

/** The row's DIRECTED_QUANTITY, or null when absent or not a number. */
function quantityOf(row: FetchedRow): Decimal | null {
  const raw = text(row[MeasureProto.DIRECTED_QUANTITY]);
  if (!raw) return null;
  try {
    return new Decimal(raw);
  } catch {
    return null;
  }
}

/**
 * The rows LS-332 marks "expired, awaiting exercise" (status code EXPIRED),
 * long and short, in the order sent. Any other status, no status, a zero
 * quantity or a row without its portfolio and security IDs is left out.
 */
export function awaitingRows(rows: FetchedRow[]): AwaitingRow[] {
  const out: AwaitingRow[] = [];
  for (const row of rows) {
    const option = row.option;
    if (option?.statusCode !== "EXPIRED" || !option.status) continue;
    const portfolioId = text(row[FieldProto.PORTFOLIO_ID]);
    const securityId = text(row[FieldProto.SECURITY_ID]);
    const quantity = quantityOf(row);
    if (!portfolioId || !securityId || !quantity || quantity.isZero()) {
      continue;
    }
    out.push({
      positionKey: `${portfolioId}:${securityId}`,
      portfolioId,
      portfolioName: text(row[FieldProto.PORTFOLIO_NAME]),
      securityId,
      osi: option.osi,
      putCall: option.putCall,
      strike: option.strike,
      expiry: option.expiry,
      side: quantity.isNegative() ? "SHORT" : "LONG",
      quantity: text(row[MeasureProto.DIRECTED_QUANTITY]),
      contracts: quantity.abs().toString(),
      status: option.status,
    });
  }
  return out;
}

/**
 * How many rows LS-332 marks with the underlier close missing
 * (MISSING_INPUT). They are not listed: the page points to US-473's expiry
 * form instead.
 */
export function closeMissingCount(rows: FetchedRow[]): number {
  return rows.filter((row) => row.option?.statusCode === "MISSING_INPUT")
    .length;
}

/** Long rows can be exercised, short rows assigned; any row can expire. */
export function allowedKinds(side: Side): BookKind[] {
  return side === "LONG" ? ["exercise", "expiry"] : ["assignment", "expiry"];
}

/** The answer of the page's `book` action, read by `outcome` only. */
export type BookOutcome = "booked" | "refused" | "unclear" | "gone" | "invalid";

export type BookAnswer = {
  outcome: BookOutcome;
  positionKey: string;
  /** refused and invalid: the reason, word for word. */
  message?: string;
  /** refused: "server" when broker-service wrote the message. */
  source?: "server" | "input";
};

/** A message shown on one row (positionKey) or above the list (null). */
export type BookNotice = {
  positionKey: string | null;
  text: string;
  source: "server" | "input" | "page";
};

export type BookState = {
  /** A book request is running. */
  booking: boolean;
  /** The list is being read again; Book stays disabled until it lands. */
  reloading: boolean;
  notice: BookNotice | null;
};

export const INITIAL_BOOK_STATE: BookState = {
  booking: false,
  reloading: false,
  notice: null,
};

export const UNCLEAR_TEXT =
  "We couldn't confirm this booking. The list was reloaded: check it before booking again.";
export const GONE_TEXT =
  "This position is no longer awaiting exercise, so nothing was booked. The list was reloaded.";

/** Book can be clicked: no request running and no reload pending. */
export function canBook(state: BookState): boolean {
  return !state.booking && !state.reloading;
}

/** The state once Book is clicked, or null when Book must not send now. */
export function startBooking(state: BookState): BookState | null {
  return canBook(state)
    ? { booking: true, reloading: false, notice: null }
    : null;
}

/**
 * The state after the action answers. Every answer reloads the list
 * (`reload: true`) and Book stays disabled until reloadDone: a booked row
 * drops out, a refused one stays with its message, and after an unclear
 * answer the fresh list decides what can be booked.
 */
export function bookSubmit(
  state: BookState,
  answer: BookAnswer
): { state: BookState; reload: true } {
  const after = (notice: BookNotice | null) => ({
    state: { ...state, booking: false, reloading: true, notice },
    reload: true as const,
  });
  switch (answer.outcome) {
    case "booked":
      return after(null);
    case "refused":
    case "invalid":
      return after({
        positionKey: answer.positionKey,
        text: answer.message ?? "",
        source: answer.source ?? "input",
      });
    case "gone":
      return after({ positionKey: null, text: GONE_TEXT, source: "page" });
    default:
      return after({ positionKey: null, text: UNCLEAR_TEXT, source: "page" });
  }
}

/** The state once the reload has landed: Book can be used again. */
export function reloadDone(state: BookState): BookState {
  return { ...state, reloading: false };
}

/**
 * The action's answer from a SvelteKit ActionResult: success or failure
 * data with a known outcome; anything else (an error, a reply without an
 * outcome) is unclear.
 */
export function answerOf(
  result: { type: string; data?: unknown },
  positionKey: string
): BookAnswer {
  const data = result.data as Partial<BookAnswer> | undefined;
  const outcomes: readonly string[] = [
    "booked",
    "refused",
    "unclear",
    "gone",
    "invalid",
  ];
  if (
    (result.type === "success" || result.type === "failure") &&
    data &&
    typeof data.outcome === "string" &&
    outcomes.includes(data.outcome)
  ) {
    return {
      outcome: data.outcome,
      positionKey: data.positionKey ?? positionKey,
      ...(typeof data.message === "string" ? { message: data.message } : {}),
      ...(data.source === "server" || data.source === "input"
        ? { source: data.source }
        : {}),
    };
  }
  return { outcome: "unclear", positionKey };
}
