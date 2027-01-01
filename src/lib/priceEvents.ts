/**
 * US-460: the events on /data/prices' chart: a stock's stored dividends
 * ("D") and splits ("S"), or a bond's coupon dates ("C") from
 * valuation-service. Pure and browser-safe: the reads live in
 * $lib/server/price-events.
 *
 * Every date and amount comes from the ledger or valuation-service as
 * sent. Nothing here works out a date, estimates an amount or predicts a
 * dividend; a missing amount reads "—", never 0.
 */
import { Decimal } from "decimal.js";
import { splitRatio, type CorporateActions } from "$lib/securityExtras";
import type { CashflowRow } from "$lib/valuation";

export type PriceEventKind = "D" | "S" | "C";

export const EVENT_NAMES: Record<PriceEventKind, string> = {
  D: "Dividend",
  S: "Split",
  C: "Coupon",
};

export interface PriceEvent {
  kind: PriceEventKind;
  /** YYYY-MM-DD, as sent. */
  date: string;
  /** "15 Feb 2027". */
  dateText: string;
  /** "$0.26 per share", "4-for-1", "$2.3125 per $100" or "—". */
  amountText: string;
  /** The chart's hover text, one fact per line, joined by <br>. */
  hover: string;
}

export type PriceEventsFamily = "corporate-actions" | "coupons";

export type PriceEvents =
  | {
      status: "ok";
      family: PriceEventsFamily;
      /** Newest first. */
      events: PriceEvent[];
      /** "Next coupon: 15 Feb 2027, $2.3125 per $100", or null. */
      nextCoupon: string | null;
    }
  | { status: "error"; message: string };

/** The first and last stored price dates, YYYY-MM-DD, both included. */
export interface DateRange {
  from: string;
  to: string;
}

export const EVENTS_ERROR: Record<PriceEventsFamily, string> = {
  "corporate-actions": "Couldn't load dividends and splits",
  coupons: "Couldn't load coupon payments",
};

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** "2027-02-15" as "15 Feb 2027" (d MMM yyyy); any other text as it is. */
export function eventDateText(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}`;
}

function trimZeros(decimal: string): string {
  return decimal.includes(".")
    ? decimal.replace(/0+$/, "").replace(/\.$/, "")
    : decimal;
}

/**
 * "$0.26 per share" for a stored "0.260000"; "—" when no amount is stored,
 * never 0. The amount is shown as stored, in USD: every stock on the page
 * today is a US listing. A non-USD stock needs its settlement currency
 * here (a follow-up), not a silent "$".
 */
export function dividendAmountText(amount: string | null): string {
  if (amount === null || amount.trim() === "") return "—";
  return `$${trimZeros(amount.trim())} per share`;
}

/** "4-for-1" from from 1 and to 4; "—" when either side is missing. */
export function splitRatioText(from: string | null, to: string | null): string {
  return splitRatio({ exDate: null, from, to }) ?? "—";
}

/**
 * A coupon's fv_amount per $100 of face: 23.125 on 1,000 face is
 * "$2.3125 per $100". Only a change of units; the amount is
 * valuation-service's. "—" with no amount or no face.
 */
export function couponAmountText(
  fv: string | undefined,
  face: string | null
): string {
  if (!fv || !face) return "—";
  try {
    const faceValue = new Decimal(face);
    if (faceValue.isZero()) return "—";
    const per100 = new Decimal(fv).times(100).dividedBy(faceValue);
    return `$${trimZeros(per100.toFixed())} per $100`;
  } catch {
    return "—";
  }
}

const inRange = (date: string, range: DateRange) =>
  date >= range.from && date <= range.to;

function newestFirst(a: PriceEvent, b: PriceEvent): number {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  return a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0;
}

function event(
  kind: PriceEventKind,
  date: string,
  amountText: string,
  note?: string
): PriceEvent {
  const dateText = eventDateText(date);
  return {
    kind,
    date,
    dateText,
    amountText,
    // One fact per line: a long single line is cut at the chart's edge
    // on a phone.
    hover: [EVENT_NAMES[kind], dateText, amountText, note]
      .filter(Boolean)
      .join("<br>"),
  };
}

/**
 * One "D" per stored dividend and one "S" per stored split with an ex-date
 * in `range`, newest first. Undated rows have no place on the axis and are
 * left out. In the split-adjusted view a dividend's hover adds that its
 * amount is as stored when a split followed it, since the closes around
 * it are adjusted and the amount is not.
 */
export function corporateActionEvents(
  actions: CorporateActions,
  view: "split-adjusted" | "as-traded" | null,
  range: DateRange
): PriceEvent[] {
  const datedSplits = actions.splits
    .filter((s): s is typeof s & { exDate: string } => s.exDate !== null)
    .sort((a, b) => (a.exDate < b.exDate ? -1 : a.exDate > b.exDate ? 1 : 0));
  const events: PriceEvent[] = [];
  for (const d of actions.dividends) {
    if (d.exDate === null || !inRange(d.exDate, range)) continue;
    const exDate = d.exDate;
    const amountText = dividendAmountText(d.amount);
    const later =
      view === "split-adjusted" && amountText !== "—"
        ? datedSplits.find((s) => s.exDate > exDate)
        : undefined;
    const ratio = later ? splitRatio(later) : null;
    const note = later
      ? `As stored.<br>A ${
          ratio ? `${ratio} ` : ""
        }split followed on ${eventDateText(later.exDate)}.`
      : undefined;
    events.push(event("D", exDate, amountText, note));
  }
  for (const s of datedSplits) {
    if (!inRange(s.exDate, range)) continue;
    events.push(event("S", s.exDate, splitRatioText(s.from, s.to)));
  }
  return events.sort(newestFirst);
}

/**
 * A bond's "C" events from its RunCashflowSchedule rows, newest first.
 * Only rows with coupon_rate set count, so a bill's or a STRIPS's
 * principal-only schedule gives none.
 * - Fixed-coupon arm (`bond`): one per coupon date in `range`, with its
 *   amount per $100, and the next coupon after `today` as one line.
 * - TIPS and FRN: only dates in `range` on or before `today`, with no
 *   amount and no next-coupon line: one old valuation can't know the
 *   inflation or rates that followed.
 * - Any other arm: none.
 */
export function couponEvents(
  rows: CashflowRow[],
  opts: { arm: string; face: string | null; range: DateRange; today: string }
): { events: PriceEvent[]; nextCoupon: string | null } {
  const coupons = rows
    .filter((r) => r.coupon)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (opts.arm === "bond") {
    const events = coupons
      .filter((r) => inRange(r.date, opts.range))
      .map((r) => event("C", r.date, couponAmountText(r.fvAmount, opts.face)));
    const next = coupons.find((r) => r.date > opts.today);
    let nextCoupon: string | null = null;
    if (next) {
      const amount = couponAmountText(next.fvAmount, opts.face);
      nextCoupon = `Next coupon: ${eventDateText(next.date)}${
        amount === "—" ? "" : `, ${amount}`
      }`;
    }
    return { events: events.sort(newestFirst), nextCoupon };
  }
  if (opts.arm === "tips" || opts.arm === "frn") {
    const events = coupons
      .filter((r) => inRange(r.date, opts.range) && r.date <= opts.today)
      .map((r) => event("C", r.date, "—"));
    return { events: events.sort(newestFirst), nextCoupon: null };
  }
  return { events: [], nextCoupon: null };
}
