// US-458: /free/ant-vs-big-tech, does Anthropic (ANT) move more each day
// than the ten biggest US tech companies? Average daily move = the mean of
// |close ÷ previous close − 1| over the chosen timeframe; SPY's stored dates
// are the trading days. Pure functions only: the server load
// (src/lib/server/free-ant-vs-big-tech.ts) reads split-adjusted closes
// through GetPriceSeries, and INTRADAY prices through Price.Search, and
// hands them here.
import { dailyReturns, sampleStdev, type DailyReturn } from "./sigma";
import type { Close } from "./techVsSp500";

export type { Close } from "./techVsSp500";
export type { DailyReturn } from "./sigma";

export interface Company {
  /** The EXCH_TICKER sent to the broker. */
  ticker: string;
  name: string;
  /** The first trading day, for a company that listed recently. A row is
   * labelled "since" only from this date, never from a missing close. */
  listed?: string;
}

/** The ten largest US tech companies by market value, December 2026, kept
 * by hand. Alphabet counts once; TSMC is not a US company. */
export const BIG_TECH: readonly Company[] = [
  { ticker: "AAPL", name: "Apple" },
  { ticker: "GOOGL", name: "Alphabet" },
  { ticker: "MSFT", name: "Microsoft" },
  { ticker: "NVDA", name: "Nvidia" },
  { ticker: "AMZN", name: "Amazon" },
  { ticker: "SPCX", name: "SpaceX", listed: "2026-06-12" },
  { ticker: "AVGO", name: "Broadcom" },
  { ticker: "META", name: "Meta" },
  { ticker: "TSLA", name: "Tesla" },
  { ticker: "MU", name: "Micron" },
];

export const ANT: Company = {
  ticker: "ANT",
  name: "Anthropic",
  listed: "2026-11-19",
};

/** The reference row, not one of the ten; its dates are the trading days. */
export const SPY_REF: Company = { ticker: "SPY", name: "S&P 500" };

/** Every name the page reads: ANT, the ten, then SPY. */
export const ALL_COMPANIES: readonly Company[] = [ANT, ...BIG_TECH, SPY_REF];

/** Annualised volatility is shown only from this many returns. */
export const MIN_VOL_RETURNS = 5;

/** A company needs this share of its expected returns to be shown. */
export const MIN_COVERAGE = 0.9;

/** ANT's ratio to the average inside this band reads "about the same". */
export const LEVEL_BAND = { low: 0.9, high: 1.1 } as const;

const TRADING_DAYS_PER_YEAR = 252;
const DAYS_PER_WEEK = 5;

// ---------------------------------------------------------------------------
// Timeframe

export type RangeUnit = "d" | "w" | "m" | "y" | "ytd";

export interface Timeframe {
  /** The `range` URL value: "1w", "45d", "3m", "ytd", "5y". */
  id: string;
  unit: RangeUnit;
  n: number;
  /** "the last week", "the last 45 trading days", "the year to date". */
  label: string;
}

/** The largest n per unit: 5 years of each. */
export const RANGE_CAPS: Record<Exclude<RangeUnit, "ytd">, number> = {
  d: 1260,
  w: 260,
  m: 60,
  y: 5,
};

export const DEFAULT_RANGE = "1w";

/** The preset links, in order. */
export const PRESETS: readonly { id: string; label: string }[] = [
  { id: "1w", label: "1W" },
  { id: "2w", label: "2W" },
  { id: "1m", label: "1M" },
  { id: "ytd", label: "YTD" },
  { id: "1y", label: "1Y" },
  { id: "3y", label: "3Y" },
  { id: "5y", label: "5Y" },
];

/** The custom control's units. Years are presets only. */
export const CUSTOM_UNITS: readonly { id: "d" | "w" | "m"; label: string }[] = [
  { id: "d", label: "days" },
  { id: "w", label: "weeks" },
  { id: "m", label: "months" },
];

const UNIT_WORDS: Record<Exclude<RangeUnit, "ytd">, [string, string]> = {
  d: ["trading day", "trading days"],
  w: ["week", "weeks"],
  m: ["month", "months"],
  y: ["year", "years"],
};

function rangeLabel(unit: RangeUnit, n: number): string {
  if (unit === "ytd") return "the year to date";
  const [one, many] = UNIT_WORDS[unit];
  return n === 1 ? `the last ${one}` : `the last ${n} ${many}`;
}

/** The `range` URL value: `<n>d|w|m|y` up to 5 years, or `ytd`. Anything
 * else, 0 or over a cap, is the default, 1 week. */
export function parseRange(raw: string | null | undefined): Timeframe {
  const text = (raw ?? "").trim().toLowerCase();
  if (text === "ytd") {
    return { id: "ytd", unit: "ytd", n: 0, label: rangeLabel("ytd", 0) };
  }
  const m = /^(\d{1,4})(d|w|m|y)$/.exec(text);
  if (m) {
    const n = Number(m[1]);
    const unit = m[2] as Exclude<RangeUnit, "ytd">;
    if (n >= 1 && n <= RANGE_CAPS[unit]) {
      return { id: `${n}${unit}`, unit, n, label: rangeLabel(unit, n) };
    }
  }
  return parseRange(DEFAULT_RANGE);
}

/** The custom control's `n` and `unit` as a `range` value; anything the
 * control can't send falls back to 1 week, as parseRange does. */
export function customRangeId(
  n: string | null | undefined,
  unit: string | null | undefined
): string {
  if (!CUSTOM_UNITS.some((u) => u.id === unit)) return DEFAULT_RANGE;
  return parseRange(`${(n ?? "").trim()}${unit}`).id;
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return isoDay(d);
}

/** `iso` minus `months` calendar months; a day past the month's end is
 * its last day (31 Mar − 1 month = 28 or 29 Feb). */
export function monthsBefore(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) - months;
  const year = Math.floor(total / 12);
  const month = total - year * 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return isoDay(new Date(Date.UTC(year, month, Math.min(d, last))));
}

/** Calendar days of margin before the base close, for holidays. */
const FETCH_MARGIN_DAYS = 14;

/**
 * The first date to read SPY from so the window's base close is inside:
 * the timeframe's calendar span back from `today`, plus a margin. A
 * trading day counts as 1.5 calendar days.
 */
export function fetchStart(today: string, tf: Timeframe): string {
  switch (tf.unit) {
    case "d":
    case "w": {
      const trading = tf.unit === "d" ? tf.n : tf.n * DAYS_PER_WEEK;
      return addDays(today, -Math.ceil(trading * 1.5) - FETCH_MARGIN_DAYS);
    }
    case "m":
      return addDays(monthsBefore(today, tf.n), -FETCH_MARGIN_DAYS);
    case "y":
      return addDays(monthsBefore(today, tf.n * 12), -FETCH_MARGIN_DAYS);
    case "ytd":
      return addDays(`${today.slice(0, 4)}-01-01`, -FETCH_MARGIN_DAYS);
  }
}

export interface Window {
  /** The close each first return runs from. */
  base: string;
  /** The trading days with a return, oldest first; the last is latest. */
  returnDays: string[];
}

/**
 * The timeframe over `days` (the trading days, oldest first, the latest
 * last). Nd: the last N return days; Nw: the last 5N. Nm and Ny: the base
 * is the last day on or before the latest minus N calendar months or
 * years. YTD: the base is the last day of the previous year. Null when
 * `days` doesn't reach back far enough.
 */
export function resolveWindow(days: string[], tf: Timeframe): Window | null {
  if (days.length < 2) return null;
  const latest = days[days.length - 1];
  let baseIndex: number;
  if (tf.unit === "d" || tf.unit === "w") {
    const n = tf.unit === "d" ? tf.n : tf.n * DAYS_PER_WEEK;
    baseIndex = days.length - 1 - n;
  } else {
    const cutoff =
      tf.unit === "ytd"
        ? `${Number(latest.slice(0, 4)) - 1}-12-31`
        : monthsBefore(latest, tf.unit === "m" ? tf.n : tf.n * 12);
    baseIndex = -1;
    for (let i = days.length - 2; i >= 0; i--) {
      if (days[i] <= cutoff) {
        baseIndex = i;
        break;
      }
    }
  }
  if (baseIndex < 0) return null;
  return { base: days[baseIndex], returnDays: days.slice(baseIndex + 1) };
}

// ---------------------------------------------------------------------------
// Returns and measures

const usable = (c: Close) => Number.isFinite(c.close) && c.close > 0;

/**
 * dailyReturns, kept only where the company's previous usable close is on
 * the previous trading day in `days`. A return that touches a missing
 * close is skipped, never bridged; a date that isn't a trading day gives
 * no return.
 */
export function calendarReturns(
  closes: Close[],
  days: string[]
): DailyReturn[] {
  const index = new Map(days.map((d, i) => [d, i]));
  const stored = [...new Set(closes.filter(usable).map((c) => c.date))].sort();
  // dailyReturns gives one return per stored date after the first.
  return dailyReturns(closes).filter((r, i) => {
    const at = index.get(r.date);
    return at !== undefined && at > 0 && days[at - 1] === stored[i];
  });
}

export interface MoveStats {
  avgMove: number;
  /** The largest |return|, signed; the latest date wins a tie. */
  biggest: { date: string; ret: number } | null;
  /** Sample stdev × √252, from MIN_VOL_RETURNS returns. */
  annVol: number | null;
  count: number;
}

export function moveStats(rets: DailyReturn[]): MoveStats {
  if (!rets.length) {
    return { avgMove: NaN, biggest: null, annVol: null, count: 0 };
  }
  let sum = 0;
  let biggest = rets[0];
  for (const r of rets) {
    sum += Math.abs(r.ret);
    if (
      Math.abs(r.ret) > Math.abs(biggest.ret) ||
      (Math.abs(r.ret) === Math.abs(biggest.ret) && r.date > biggest.date)
    ) {
      biggest = r;
    }
  }
  return {
    avgMove: sum / rets.length,
    biggest: { date: biggest.date, ret: biggest.ret },
    annVol:
      rets.length >= MIN_VOL_RETURNS
        ? sampleStdev(rets.map((r) => r.ret)) * Math.sqrt(TRADING_DAYS_PER_YEAR)
        : null,
    count: rets.length,
  };
}

// ---------------------------------------------------------------------------
// Today's prices

const NY = "America/New_York";

function nyParts(ms: number, options: Intl.DateTimeFormatOptions) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY,
    ...options,
  }).formatToParts(new Date(ms));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return get;
}

/** The New York calendar date of `ms`, "YYYY-MM-DD". */
export function nyDate(ms: number): string {
  const get = nyParts(ms, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** "1:14 pm ET": the New York time of `ms`. */
export function nyTime(ms: number): string {
  const get = nyParts(ms, { hour: "numeric", minute: "2-digit", hour12: true });
  return `${get("hour")}:${get("minute")} ${get("dayPeriod").toLowerCase()} ET`;
}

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

/** "2026-12-23" → "23 Dec". */
export function dayMonth(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
}

/** "2026-11-19" → "19 Nov 2026". */
export function dayLabel(iso: string): string {
  return `${dayMonth(iso)} ${iso.slice(0, 4)}`;
}

/** "1:14 pm ET, 23 Dec". */
export function asOfLabel(ms: number): string {
  return `${nyTime(ms)}, ${dayMonth(nyDate(ms))}`;
}

export interface IntradayPrice {
  /** as_of, epoch milliseconds. */
  at: number;
  value: number;
}

export interface TodaysPrices {
  /** The New York date the prices were taken on. */
  date: string;
  /** The earliest of the twelve timestamps. */
  asOf: number;
  /** "1:14 pm ET". */
  time: string;
  /** "1:14 pm ET, 23 Dec". */
  label: string;
  /** Each ticker's price. */
  prices: Record<string, number>;
}

/** True when a Monday–Friday lies strictly between the two dates. */
function weekdayBetween(from: string, to: string): boolean {
  for (let d = addDays(from, 1); d < to; d = addDays(d, 1)) {
    const day = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (day !== 0 && day !== 6) return true;
  }
  return false;
}

/**
 * The intraday set the page uses as the timeframe's last day, or null.
 * `latest` holds each ticker's newest INTRADAY price. Used only when all
 * twelve names have one, on one New York date that is after `latestClose`
 * with no weekday between them. Once that day's close is stored, it is
 * not after `latestClose`, so the close replaces it.
 */
export function pickTodaysPrices(
  latest: Readonly<Record<string, IntradayPrice | undefined>>,
  latestClose: string
): TodaysPrices | null {
  const prices: Record<string, number> = {};
  let date: string | null = null;
  let asOf = Infinity;
  for (const { ticker } of ALL_COMPANIES) {
    const p = Object.prototype.hasOwnProperty.call(latest, ticker)
      ? latest[ticker]
      : undefined;
    if (!p || !Number.isFinite(p.value) || p.value <= 0) return null;
    const day = nyDate(p.at);
    if (date !== null && day !== date) return null;
    date = day;
    asOf = Math.min(asOf, p.at);
    prices[ticker] = p.value;
  }
  if (date === null || date <= latestClose) return null;
  if (weekdayBetween(latestClose, date)) return null;
  return { date, asOf, time: nyTime(asOf), label: asOfLabel(asOf), prices };
}

// ---------------------------------------------------------------------------
// The page

export type RowKind = "ant" | "big" | "spy";

export interface Row {
  ticker: string;
  name: string;
  kind: RowKind;
  available: boolean;
  avgMove: number | null;
  biggest: { date: string; ret: number } | null;
  annVol: number | null;
  /** The listing date, when the company listed inside the timeframe. */
  since: string | null;
}

export interface BuildInput {
  tf: Timeframe;
  /** SPY's stored dates, plus today's date when today's prices are used. */
  days: string[];
  window: Window;
  /** SPY's latest stored close. */
  latestClose: string;
  /** Each ticker's split-adjusted closes, or null when its read failed. */
  closes: Readonly<Record<string, Close[] | null | undefined>>;
  today: TodaysPrices | null;
}

export interface AntVsBigTechData {
  range: Timeframe;
  covered: { from: string; to: string };
  today: { date: string; time: string; label: string } | null;
  headline: string;
  /** Available rows by average daily move, largest first, then the rest. */
  rows: Row[];
  /** The simple mean over the available ten; ANT and SPY are left out. */
  average: number | null;
}

function ownList(
  record: Readonly<Record<string, Close[] | null | undefined>>,
  key: string
): Close[] | null {
  return Object.prototype.hasOwnProperty.call(record, key)
    ? record[key] ?? null
    : null;
}

function rowFor(company: Company, kind: RowKind, input: BuildInput): Row {
  const { window, latestClose, today } = input;
  const since =
    company.listed && company.listed > window.base ? company.listed : null;
  const unavailable: Row = {
    ticker: company.ticker,
    name: company.name,
    kind,
    available: false,
    avgMove: null,
    biggest: null,
    annVol: null,
    since,
  };
  const stored = ownList(input.closes, company.ticker);
  if (!stored) return unavailable;
  const inWindow = stored.filter(
    (c) => c.date >= window.base && c.date <= latestClose
  );
  if (!inWindow.some((c) => c.date === latestClose && usable(c))) {
    return unavailable;
  }
  const closes = today
    ? [...inWindow, { date: today.date, close: today.prices[company.ticker] }]
    : inWindow;
  const returnDays = new Set(window.returnDays);
  const rets = calendarReturns(closes, input.days).filter((r) =>
    returnDays.has(r.date)
  );
  const expected = window.returnDays.filter((d) => d > (since ?? window.base));
  if (!expected.length || rets.length < MIN_COVERAGE * expected.length) {
    return unavailable;
  }
  const stats = moveStats(rets);
  return {
    ...unavailable,
    available: true,
    avgMove: stats.avgMove,
    biggest: stats.biggest,
    annVol: stats.annVol,
  };
}

/** "3.9%": a fraction as a percentage. */
export function pct(x: number, digits = 1): string {
  return `${(x * 100).toFixed(digits)}%`;
}

/** The one-line answer, from ANT's row and the ten-company average. */
export function headline(
  ant: Pick<Row, "available" | "avgMove" | "since">,
  average: number | null,
  tf: Timeframe
): string {
  if (!ant.available || ant.avgMove === null) {
    return "The comparison isn't available yet: Anthropic's prices are incomplete.";
  }
  if (average === null || !(average > 0)) {
    return "The comparison isn't available yet: the big tech companies' prices are incomplete.";
  }
  const lead = ant.since
    ? `Since it listed on ${dayLabel(ant.since)}, Anthropic moved ${pct(
        ant.avgMove
      )} a day on average`
    : `Anthropic moved ${pct(ant.avgMove)} a day on average over ${tf.label}`;
  const avg = `the big tech average of ${pct(average)}`;
  const tail = ant.since ? ` over ${tf.label}` : "";
  // Rounded so a ratio of exactly 0.9 or 1.1 isn't lost to float error.
  const ratio = Math.round((ant.avgMove / average) * 1e9) / 1e9;
  if (ratio > LEVEL_BAND.high) {
    return `${lead}, ${ratio.toFixed(1)} times ${avg}${tail}.`;
  }
  if (ratio >= LEVEL_BAND.low) {
    return `${lead}, about the same as ${avg}${tail}.`;
  }
  return `${lead}, less than ${avg}${tail}.`;
}

/** Every row's figures, the average of the ten, the sort and the headline. */
export function buildPage(input: BuildInput): AntVsBigTechData {
  const ant = rowFor(ANT, "ant", input);
  const big = BIG_TECH.map((c) => rowFor(c, "big", input));
  const spy = rowFor(SPY_REF, "spy", input);
  const moves = big
    .filter((r) => r.available && r.avgMove !== null)
    .map((r) => r.avgMove as number);
  const average = moves.length
    ? moves.reduce((a, b) => a + b, 0) / moves.length
    : null;
  const all = [ant, ...big, spy];
  const rows = [
    ...all
      .filter((r) => r.available)
      .sort((a, b) => (b.avgMove as number) - (a.avgMove as number)),
    ...all.filter((r) => !r.available),
  ];
  const { today } = input;
  return {
    range: input.tf,
    covered: {
      from: input.window.base,
      to: input.window.returnDays[input.window.returnDays.length - 1],
    },
    today: today
      ? { date: today.date, time: today.time, label: today.label }
      : null,
    headline: headline(ant, average, input.tf),
    rows,
    average,
  };
}

/** The route's load data: the page, or why it is unavailable. */
export type AntVsBigTechPage =
  | ({ ok: true } & AntVsBigTechData)
  | { ok: false; message: string; range: Timeframe };

export type BarRow =
  | { kind: "row"; row: Row }
  | { kind: "average"; value: number | null };

/** The bar list: the rows in order, with the average in its sorted place
 * among the available ones (after them when there is none). */
export function barRows(rows: Row[], average: number | null): BarRow[] {
  const out: BarRow[] = rows.map((row) => ({ kind: "row", row }));
  const at =
    average === null
      ? rows.filter((r) => r.available).length
      : rows.findIndex((r) => !r.available || (r.avgMove as number) < average);
  out.splice(at < 0 ? rows.length : at, 0, { kind: "average", value: average });
  return out;
}

export const MEASURE_NOTE = `Average daily move is the mean of the absolute daily returns (close ÷ previous close − 1) over the timeframe; SPY's stored dates are the trading days. Annualised volatility is the sample standard deviation of the same returns × √252, shown with ${MIN_VOL_RETURNS} or more returns. Closes are split-adjusted. A return that touches a missing close is skipped, never filled; a company with under ${
  MIN_COVERAGE * 100
}% of its returns, or without the latest close, shows "Not available yet" and is left out of the average.`;

export const PICK_NOTE =
  "The ten are the largest US tech companies by market value in December 2026: Apple, Alphabet (counted once), Microsoft, Nvidia, Amazon, SpaceX, Broadcom, Meta, Tesla and Micron. TSMC is left out: it is not a US company. The big tech average is the simple average of the ten. The S&P 500 (SPY) is a reference, not one of the ten.";

export const ANT_LISTING_NOTE =
  "Anthropic listed on 19 November 2026, so its history is short; SpaceX listed on 12 June 2026. A company that listed inside the timeframe is measured from its first close.";

export const PAST_ONLY_NOTE = "This page describes past moves only.";

export const ANT_VS_BIG_TECH_CODE_NOTE =
  "The page reads the split-adjusted closes over the chosen timeframe, skips any return that touches a missing close, then averages the absolute daily returns. The samples make the same calls over five years and stop at the closes.";
