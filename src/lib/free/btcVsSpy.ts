// US-373: /free/btc-vs-spy, Bitcoin's and the S&P 500's cumulative price
// return over 1, 3, 5 or 10 years, or (US-382) any custom date window.
// Both start at exactly 0% on the first US business day of the range: the
// first date on or after its start with a close for both BTCUSD and SPY.
// SPY trades on US market days only, so Bitcoin's weekend and holiday
// closes drop out of the alignment; there is no holiday table. Pure functions only: the server load
// (src/lib/server/free-btc-vs-spy.ts) feeds them PriceService closes.
import { alignCloses, type Close, type Section } from "./techVsSp500";
import { SIGMA_BASIS } from "./sigma";
import { dateLabel } from "./etf";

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

/** US-382: the server reads from here, so the slider spans BTCUSD's whole
 * aligned history (its first close is in Dec 2016), not just 10 years. */
export const HISTORY_START = "2016-12-01";

/** A date window, inclusive "YYYY-MM-DD" bounds: a preset or custom range. */
export interface DateWindow {
  from: string;
  to: string;
}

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

/** A window of 5 calendar years or more (5Y, 10Y) opens on a log axis,
 * a shorter one (1Y, 3Y) on linear. */
export function defaultScale(w: DateWindow): BtcVsSpyScale {
  return w.from <= yearsBefore(w.to, 5) ? "log" : "linear";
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

/** A preset's window: windowStart(asOf, range) to `asOf`. */
export function presetWindow(asOf: string, range: BtcVsSpyRange): DateWindow {
  return { from: windowStart(asOf, range), to: asOf };
}

/** What the server reads: the whole history, HISTORY_START to `asOf`. */
export function fetchRange(asOf: string): CloseRange {
  return { start: HISTORY_START, end: asOf };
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
 * The aligned dates in window `w`, oldest first: the first date on or
 * after w.from up to the last on or before w.to. The one window rule: the
 * chart (rebaseReturns) and the histogram (returns.ts) both read it, for a
 * preset (presetWindow) or a custom range alike; seriesWindow copies it
 * for one series' own closes (US-383). Unavailable when no date
 * is in the window, when its first date is more than MAX_START_GAP_DAYS
 * after w.from, or when fewer than 2 dates are.
 */
export function rangeWindow(
  points: AlignedClose[],
  w: DateWindow
): Section<AlignedClose[]> {
  const start = w.from;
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
      `the shared ${BTC_TICKER} and ${SPY_TICKER} history starts on ${base.date}, too late for a range from ${start}.`
    );
  }
  const window = points.slice(from).filter((p) => p.date <= w.to);
  if (window.length < 2) {
    return unavailable(
      `fewer than 2 shared ${BTC_TICKER} and ${SPY_TICKER} closes from ${start} to ${w.to}.`
    );
  }
  return { ok: true, data: window };
}

/**
 * Each aligned date's return since the window's first US business day
 * (rangeWindow's first date): close ÷ that day's close − 1, and exactly 0
 * on that day. Unavailable when rangeWindow is.
 */
export function rebaseReturns(
  points: AlignedClose[],
  w: DateWindow
): Section<ReturnPoint[]> {
  const window = rangeWindow(points, w);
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

/** True for a real calendar date written YYYY-MM-DD (2026-02-30 is not).
 * The rule of $lib/filters/businessDate's isIsoDate, copied: the free tree
 * may import only from $lib/free (src/tests/free-mock-guard.test.ts). */
function isIsoDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** The index of the first of `dates` (sorted) on or after `iso`. */
function firstOnOrAfter(dates: readonly string[], iso: string): number {
  let lo = 0;
  let hi = dates.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dates[mid] < iso) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * US-382: a shared link's ?from=&to= as a window snapped to the aligned
 * `dates` (oldest first): the first on or after `from`, the last on or
 * before `to`. Null, never a throw, when either is missing or not a real
 * YYYY-MM-DD date, when from ≥ to, when either is outside the history
 * (dates[0] to the last date), or when fewer than 2 dates are in between.
 */
export function parseWindow(
  from: string | null,
  to: string | null,
  dates: readonly string[]
): DateWindow | null {
  if (!isIsoDate(from) || !isIsoDate(to) || from >= to) return null;
  if (!dates.length || from < dates[0] || to > dates[dates.length - 1]) {
    return null;
  }
  const i = firstOnOrAfter(dates, from);
  const after = firstOnOrAfter(dates, to);
  const j = dates[after] === to ? after : after - 1;
  return j - i >= 1 ? { from: dates[i], to: dates[j] } : null;
}

/**
 * The slider handles' indices into the aligned `dates` for window `w`:
 * its first date on or after w.from and its last on or before w.to, kept
 * in range and at least one apart. Needs 2 or more dates.
 */
export function windowIndices(
  dates: readonly string[],
  w: DateWindow
): [number, number] {
  const last = dates.length - 1;
  const i = Math.min(firstOnOrAfter(dates, w.from), last - 1);
  const after = firstOnOrAfter(dates, w.to);
  const j = after <= last && dates[after] === w.to ? after : after - 1;
  return [i, Math.min(Math.max(j, i + 1), last)];
}

/**
 * The preset whose window `w` is: the same from/to, or the same first and
 * last aligned date, so a custom range dragged onto 3Y's days is 3Y. Null
 * for any other window.
 */
export function matchingPreset(
  w: DateWindow,
  points: AlignedClose[],
  asOf: string
): BtcVsSpyRange | null {
  const ends = (s: Section<AlignedClose[]>) =>
    s.ok ? `${s.data[0].date}/${s.data[s.data.length - 1].date}` : null;
  const own = ends(rangeWindow(points, w));
  for (const range of BTC_VS_SPY_RANGES) {
    const p = presetWindow(asOf, range);
    if (p.from === w.from && p.to === w.to) return range;
    if (own && own === ends(rangeWindow(points, p))) return range;
  }
  return null;
}

/** How the page names a window: its preset ("3Y"), or its dates
 * ("Mar 2, 2020 – Dec 4, 2026") for a custom range. */
export function windowLabel(
  w: DateWindow,
  preset: BtcVsSpyRange | null
): string {
  return preset ?? `${dateLabel(w.from)} – ${dateLabel(w.to)}`;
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

/** The page's one-line summary of a window, named by windowLabel: each
 * series' return to the window's last date. */
export function summaryLine(points: ReturnPoint[], label: string): string {
  const last = points[points.length - 1];
  return `${label}: ${BTC_TICKER} ${returnLabel(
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
  `Cumulative price return = the day's close ÷ the close on the range's first US business day − 1. Both lines start at exactly 0% on that day: the first date on or after the range's start (today minus 1, 3, 5 or 10 calendar years, or the custom start date) with a close for both ${BTC_TICKER} and ${SPY_TICKER}.`,
  `Only US business days are plotted: dates with a close for both. ${SPY_TICKER} trades on US market days only, so Bitcoin's weekend and holiday closes are dropped. A date missing either close is skipped, never filled.`,
  SIGMA_BASIS,
  "The log scale plots 1 + the return, so equal heights are equal percentage moves; its labels still show the return.",
  `A range is unavailable when the shared history starts more than ${MAX_START_GAP_DAYS} days after its start.`,
];

/** US-383: the chart's two views, in toggle order. */
export type BtcVsSpyView = "return" | "growth";
export const BTC_VS_SPY_VIEWS: readonly {
  id: BtcVsSpyView;
  label: string;
}[] = [
  { id: "return", label: "% return" },
  { id: "growth", label: "$10k grows to" },
];

/** The hypothetical amount put into each series at its first close. */
export const GROWTH_START = 10_000;
/** "$10,000": how the page writes GROWTH_START. */
export const GROWTH_START_LABEL = `$${GROWTH_START.toLocaleString("en-US")}`;

export interface GrowthPoint {
  date: string;
  value: number;
}

/** One series' $10,000 over window `from`–`to`: its own first close in the
 * window (`start`) to its own last (`end`). */
export interface GrowthSeries {
  ticker: string;
  from: string;
  start: string;
  end: string;
  points: GrowthPoint[];
}

/**
 * One series' own closes (oldest first) in window `w`: its first close on
 * or after w.from up to its last on or before w.to. rangeWindow's rule for
 * a single series, copied rather than shared so rangeWindow stays as it
 * is: a series that trades every day (BTCUSD) starts on a weekend if the
 * window does. Unavailable when no close is in the window, when the first
 * is more than MAX_START_GAP_DAYS after w.from, or when fewer than 2 are.
 */
export function seriesWindow(
  closes: Close[],
  w: DateWindow,
  ticker: string
): Section<Close[]> {
  const start = w.from;
  const unavailable = (message: string): Section<Close[]> => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  const from = closes.findIndex((c) => c.date >= start);
  if (from < 0 || closes[from].date > w.to) {
    return unavailable(
      `${ticker} has no close from ${dateLabel(start)} to ${dateLabel(w.to)}.`
    );
  }
  const base = closes[from];
  if (daysBetween(start, base.date) > MAX_START_GAP_DAYS) {
    return unavailable(
      `the ${ticker} history starts on ${base.date}, too late for a range from ${start}.`
    );
  }
  const window = closes.slice(from).filter((c) => c.date <= w.to);
  if (window.length < 2) {
    return unavailable(
      `fewer than 2 ${ticker} closes from ${start} to ${w.to}.`
    );
  }
  return { ok: true, data: window };
}

/** GROWTH_START × close ÷ the first close, per date; exactly GROWTH_START
 * on the first. */
export function growthOf10k(window: Close[]): GrowthPoint[] {
  const base = window[0].close;
  return window.map((c, i) => ({
    date: c.date,
    value: i === 0 ? GROWTH_START : (GROWTH_START * c.close) / base,
  }));
}

/** seriesWindow, then growthOf10k: one series' $10,000 over window `w`. */
export function growthSeries(
  closes: Close[],
  w: DateWindow,
  ticker: string
): Section<GrowthSeries> {
  const window = seriesWindow(closes, w, ticker);
  if (!window.ok) return window;
  const points = growthOf10k(window.data);
  return {
    ok: true,
    data: {
      ticker,
      from: w.from,
      start: points[0].date,
      end: points[points.length - 1].date,
      points,
    },
  };
}

/** 12345.678 → "$12,345.68". */
export function usdLabel(v: number): string {
  return `$${v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "2024-03-02" → "Sat Mar 2, 2024": the weekday shows why SPY can start
 * later than BTCUSD. */
export function dayLabel(iso: string): string {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return `${WEEKDAYS[day]} ${dateLabel(iso)}`;
}

/** The series' value on its last close. */
export function growthEnd(s: GrowthSeries): number {
  return s.points[s.points.length - 1].value;
}

/** "$10,000 in BTCUSD on Sat Mar 2, 2024 → $12,345.68 on Fri Dec 4, 2026". */
export function growthHeadline(s: GrowthSeries): string {
  return `${GROWTH_START_LABEL} in ${s.ticker} on ${dayLabel(
    s.start
  )} → ${usdLabel(growthEnd(s))} on ${dayLabel(s.end)}`;
}

/** Why a series starts after its window does, or null when it doesn't. */
export function startFlag(s: GrowthSeries): string | null {
  return s.start === s.from
    ? null
    : `No ${s.ticker} close on ${dayLabel(s.from)}. Starts at the next close.`;
}

/** The note under the $10k view. It names SPY by SPY_LEGEND, so a change to
 * the page's SPY series (LM-558) flows through here. */
export const GROWTH_NOTE = `Hypothetical, before fees and taxes. ${SPY_TICKER} uses the ${SPY_LEGEND} series, the same ${SPY_TICKER} series as the rest of this page. Each series starts at its first close in the range.`;

/** The load's payload: today's date, [date, BTCUSD, SPY] closes on the
 * dates both have, and (US-383) BTCUSD's own [date, close] closes, weekends
 * included, for its $10k line. The load always sends btcRows; without
 * them the BTCUSD $10k figure is unavailable and nothing else changes. */
export interface BtcVsSpyData {
  asOf: string;
  rows: [string, number, number][];
  btcRows?: [string, number][];
}

export type BtcVsSpyPageData = Section<BtcVsSpyData>;
