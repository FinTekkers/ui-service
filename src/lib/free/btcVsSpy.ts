// US-373: /free/btc-vs-spy, Bitcoin's and the S&P 500's cumulative price
// return over 1, 3, 5 or 10 years. Both start at exactly 0% on the first
// US business day of the range: the first date on or after its start with
// a close for both BTCUSD and SPY. SPY trades on US market days only, so
// Bitcoin's weekend and holiday closes drop out of the alignment; there is
// no holiday table. Pure functions only: the server load
// (src/lib/server/free-btc-vs-spy.ts) feeds them PriceService closes.
import { alignCloses, type Close, type Section } from "./techVsSp500";
import { SIGMA_BASIS } from "./sigma";

export type { Close, Section } from "./techVsSp500";

export const BTC_TICKER = "BTCUSD";
export const SPY_TICKER = "SPY";

/** Modelled on sigma.ts's SigmaRange: the page's range buttons, in order. */
export type BtcVsSpyRange = "1Y" | "3Y" | "5Y" | "10Y";
export const BTC_VS_SPY_RANGES: readonly BtcVsSpyRange[] = [
  "1Y",
  "3Y",
  "5Y",
  "10Y",
];
export const DEFAULT_RANGE: BtcVsSpyRange = "10Y";

const RANGE_YEARS: Record<BtcVsSpyRange, number> = {
  "1Y": 1,
  "3Y": 3,
  "5Y": 5,
  "10Y": 10,
};

/** The longest range: the server reads no further back than this. */
export const MAX_YEARS = 10;

/** A range whose first shared close is later than this many days after its
 * start is unavailable: the history doesn't reach back far enough. */
export const MAX_START_GAP_DAYS = 7;

export type BtcVsSpyScale = "linear" | "log";
export const BTC_VS_SPY_SCALES: readonly {
  id: BtcVsSpyScale;
  label: string;
}[] = [
  { id: "linear", label: "Linear" },
  { id: "log", label: "Log" },
];

/** 5Y and 10Y open on a log axis, 1Y and 3Y on linear. */
export function defaultScale(range: BtcVsSpyRange): BtcVsSpyScale {
  return range === "5Y" || range === "10Y" ? "log" : "linear";
}

/** Inclusive "YYYY-MM-DD" bounds of the dates the server reads. */
export interface CloseRange {
  start: string;
  end: string;
}

/** The ISO date `years` calendar years before `iso` (UTC). sigma.ts has
 * the same private rule; it is copied, not shared, to leave sigma.ts be. */
function yearsBefore(iso: string, years: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d.toISOString().slice(0, 10);
}

/** The range's start: `asOf` minus 1, 3, 5 or 10 calendar years. */
export function windowStart(asOf: string, range: BtcVsSpyRange): string {
  return yearsBefore(asOf, RANGE_YEARS[range]);
}

/** What the server reads: the longest range back from `asOf`. */
export function fetchRange(asOf: string): CloseRange {
  return { start: yearsBefore(asOf, MAX_YEARS), end: asOf };
}

export interface AlignedClose {
  date: string;
  btc: number;
  spy: number;
}

const usable = (c: Close) => Number.isFinite(c.close) && c.close > 0;

function lastUsable(closes: Close[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const c of closes) if (usable(c)) out.set(c.date, c.close);
  return out;
}

/** Saturday or Sunday, for an ISO date taken as a UTC day. */
function isWeekend(iso: string): boolean {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Both closes on every date both have a usable one, oldest first: the
 * dates alignCloses keeps, with no weekend date (SPY has none; this is a
 * guard). A date missing either close is dropped, never filled; a repeated
 * date keeps its last close, as in alignCloses.
 */
export function alignBtcSpy(btc: Close[], spy: Close[]): AlignedClose[] {
  const b = lastUsable(btc);
  const s = lastUsable(spy);
  return alignCloses(btc, spy)
    .filter((p) => !isWeekend(p.date))
    .map(({ date }) => ({
      date,
      btc: b.get(date) as number,
      spy: s.get(date) as number,
    }));
}

/** Cumulative price returns as fractions: 0.12 is +12%. */
export interface ReturnPoint {
  date: string;
  btc: number;
  spy: number;
}

function daysBetween(from: string, to: string): number {
  return (
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
    86_400_000
  );
}

/**
 * The aligned dates in `range`, oldest first: the first date on or after
 * windowStart(asOf, range) up to `asOf`. The one window rule: the chart
 * (rebaseReturns) and the histogram (returns.ts) both read it. Unavailable
 * when no date is in the range, when its first date is more than
 * MAX_START_GAP_DAYS after the start, or when fewer than 2 dates are.
 */
export function rangeWindow(
  points: AlignedClose[],
  range: BtcVsSpyRange,
  asOf: string
): Section<AlignedClose[]> {
  const start = windowStart(asOf, range);
  const unavailable = (message: string): Section<AlignedClose[]> => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  const from = points.findIndex((p) => p.date >= start);
  if (from < 0) {
    return unavailable(
      `no shared ${BTC_TICKER} and ${SPY_TICKER} close on or after ${start}.`
    );
  }
  const base = points[from];
  if (daysBetween(start, base.date) > MAX_START_GAP_DAYS) {
    return unavailable(
      `the shared ${BTC_TICKER} and ${SPY_TICKER} history starts on ${base.date}, too late for a ${range} range from ${start}.`
    );
  }
  const window = points.slice(from).filter((p) => p.date <= asOf);
  if (window.length < 2) {
    return unavailable(
      `fewer than 2 shared ${BTC_TICKER} and ${SPY_TICKER} closes since ${start}.`
    );
  }
  return { ok: true, data: window };
}

/**
 * Each aligned date's return since the range's first US business day
 * (rangeWindow's first date): close ÷ that day's close − 1, and exactly 0
 * on that day. Unavailable when rangeWindow is.
 */
export function rebaseReturns(
  points: AlignedClose[],
  range: BtcVsSpyRange,
  asOf: string
): Section<ReturnPoint[]> {
  const window = rangeWindow(points, range, asOf);
  if (!window.ok) return window;
  const base = window.data[0];
  return {
    ok: true,
    data: window.data.map((p, i) =>
      i === 0
        ? { date: p.date, btc: 0, spy: 0 }
        : { date: p.date, btc: p.btc / base.btc - 1, spy: p.spy / base.spy - 1 }
    ),
  };
}

/** 8.124 → "+812.4%", -0.123 → "−12.3%" (U+2212), 0 → "0.0%". */
export function returnLabel(r: number): string {
  const pct = Math.abs(r * 100).toLocaleString("en-US", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  if (pct === "0.0") return "0.0%";
  return `${r < 0 ? "−" : "+"}${pct}%`;
}

/** The page's one-line summary of a range: each series' return to date. */
export function summaryLine(
  points: ReturnPoint[],
  range: BtcVsSpyRange
): string {
  const last = points[points.length - 1];
  return `${range}: ${BTC_TICKER} ${returnLabel(
    last.btc
  )}, ${SPY_TICKER} ${returnLabel(last.spy)}.`;
}

export const BTC_LEGEND = `${BTC_TICKER} price return`;
export const SPY_LEGEND = `${SPY_TICKER} price return`;

/** The ledger-models item on whether stored closes include dividends. */
export const LM_493_URL = "https://shoreward.ai/horizon/lm-493";

/** The chart's SPY footnote: its text, then a link to LM-493. */
export const SPY_FOOTNOTE = {
  text: `${SPY_TICKER} closes come from Yahoo Finance, as the Fintekkers price service stores them. Whether they include dividends is open in`,
  linkLabel: "LM-493",
  href: LM_493_URL,
};

/** The Method card, one paragraph per entry. */
export const BTC_VS_SPY_METHOD: readonly string[] = [
  `Cumulative price return = the day's close ÷ the close on the range's first US business day − 1. Both lines start at exactly 0% on that day: the first date on or after the range's start (today minus 1, 3, 5 or 10 calendar years) with a close for both ${BTC_TICKER} and ${SPY_TICKER}.`,
  `Only US business days are plotted: dates with a close for both. ${SPY_TICKER} trades on US market days only, so Bitcoin's weekend and holiday closes are dropped. A date missing either close is skipped, never filled.`,
  SIGMA_BASIS,
  "The log scale plots 1 + the return, so equal heights are equal percentage moves; its labels still show the return.",
  `A range is unavailable when the shared history starts more than ${MAX_START_GAP_DAYS} days after its start.`,
];

/** The load's payload: today's date and [date, BTCUSD, SPY] closes. */
export interface BtcVsSpyData {
  asOf: string;
  rows: [string, number, number][];
}

export type BtcVsSpyPageData = Section<BtcVsSpyData>;
