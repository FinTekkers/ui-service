// What /free/soma's and /free's server loads (src/lib/server/free-soma.ts)
// return: display strings and numbers only, built on the server from the
// ledger's SOMA Treasury positions. Each section loads on its own; a failed
// one carries a message naming its week instead of figures, never a mock.
import type { Section } from "./tips";

export type { Section } from "./tips";

/** Shown next to the headline whether or not the figures loaded. US-394:
 * it points to /treasuries2's tie-out. */
export const SOMA_SCOPE_NOTE =
  "Agency MBS and CMBS holdings are on /treasuries2, tied out against the H.4.1 MBS line.";

/** The snapshot table's last row. */
export const SOMA_TOTAL_LABEL = "Total Treasury securities held outright";

/** H.4.1 Table 2's remaining-maturity buckets, in order. */
export const SOMA_BUCKET_LABELS = [
  "Within 15 days",
  "16–90 days",
  "91 days–1 yr",
  "1–5 yrs",
  "5–10 yrs",
  "Over 10 yrs",
] as const;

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

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** "2026-10-14" → its UTC midnight in ms, or null when not a real date. */
function isoMillis(iso: string): number | null {
  const m = ISO_DATE.exec(iso);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(ms).toISOString().slice(0, 10) === iso ? ms : null;
}

/** The Wednesday (H.4.1 week) on or before the UTC date at `ms`. */
function wednesdayOnOrBefore(ms: number): string {
  const back = (new Date(ms).getUTCDay() - 3 + 7) % 7;
  return new Date(ms - back * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The H.4.1 week (a Wednesday) to show for a requested date: the Wednesday
 * on or before it. A missing, invalid or future date gives the latest
 * Wednesday on or before `today` (ISO).
 */
export function somaWeek(requested: string | null, today: string): string {
  const todayMs = isoMillis(today) as number;
  const ms = requested ? isoMillis(requested) : null;
  return wednesdayOnOrBefore(ms === null || ms > todayMs ? todayMs : ms);
}

/** "2026-10-14" → "Oct 14, 2026". */
export function weekLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

/** The section message when a week's holdings could not be loaded. */
export function somaUnavailable(asOfLabel: string): string {
  return `Unavailable for ${asOfLabel}: the live SOMA holdings could not be loaded.`;
}

/** One row of the snapshot table, in $ billions; prior and change are null
 * when the year-ago week did not load. */
export interface SomaTableRow {
  label: string;
  current: number;
  prior: number | null;
  change: number | null;
}

/** One slice of the snapshot's composition bar. */
export interface SomaSlice {
  /** Legend text, e.g. "Notes & bonds". */
  label: string;
  /** The same slice in words, for the bar's accessible name. */
  spoken: string;
  /** Share of the Treasury total, %, to 1 decimal place. */
  pct: number;
  color: string;
}

export interface SomaSnapshotView {
  /** e.g. "$4.57T". */
  total: string;
  /** e.g. "+$373.1B vs a year ago"; null without the year-ago week. */
  change: string | null;
  composition: SomaSlice[];
  /** Column headings: the week, and the year-ago week or null. */
  columns: [string, string | null];
  rows: SomaTableRow[];
  totalRow: SomaTableRow;
}

/** One card of "What the portfolio is telling us". */
export interface SomaFinding {
  figure: string;
  title: string;
  body: string;
  link?: { href: string; label: string };
}

export interface SomaFindingsView {
  cards: SomaFinding[];
}

/** US-327: one Holdings over time stack's part of a maturity bucket. */
export interface SomaSegment {
  stack: SomaStack;
  /** Holdings in $ millions; TIPS include inflation compensation. */
  valueM: number;
  /** Share of its bucket, %, to 1 decimal place. */
  sharePct: number;
}

/** One remaining-maturity bucket. */
export interface SomaBucket {
  /** Holdings in $ millions, inflation compensation included. */
  valueM: number;
  /** Share of the Treasury total, %, to 1 decimal place. */
  sharePct: number;
  /** US-327: the bucket by stack, in SOMA_STACKS order; zero stacks are
   * left out. */
  segments: SomaSegment[];
}

export interface SomaMaturityView {
  note: string;
  /** The Treasury total in $ millions: what the buckets sum to. */
  totalM: number;
  /** One per SOMA_BUCKET_LABELS entry, in the same order. */
  buckets: SomaBucket[];
}

/** One row of Positions by CUSIP. */
export interface SomaPosition {
  cusip: string;
  /** Bill, Note, Bond, TIPS, FRN or STRIPS. */
  type: string;
  /** ISO date. */
  maturity: string;
  /** Dollars of face, exact; inflation compensation excluded. */
  par: string;
  /** Par in $ billions, to 2 decimal places (1 would show many CUSIPs as
   * $0.0B). */
  parB: number;
  /** Par over the week's table total, %, to 2 decimal places. */
  weightPct: number;
}

export interface SomaPositionsView {
  /** Par descending, then CUSIP ascending. */
  rows: SomaPosition[];
}

/** Positions by CUSIP's rows per page: 100 (owner, 11 Nov; US-316).
 * Previous and Next show only for a finite page size. */
export const SOMA_PAGE_SIZE = 100;

/** The rows whose CUSIP contains `query`, ignoring case and surrounding
 * spaces; every row for a blank query. */
export function filterPositions(
  rows: SomaPosition[],
  query: string
): SomaPosition[] {
  const q = query.trim().toUpperCase();
  return q ? rows.filter((r) => r.cusip.toUpperCase().includes(q)) : rows;
}

/** Page `page` (0-based, clamped to the pages there are) of `rows`, `size`
 * per page (Infinity: all on one page), and where it starts and ends,
 * 1-based; from and to are 0 when there are no rows. */
export function pageOf<T>(
  rows: T[],
  page: number,
  size: number
): { page: number; pages: number; from: number; to: number; rows: T[] } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  const start = Number.isFinite(size) ? p * size : 0;
  const slice = rows.slice(start, start + size);
  return {
    page: p,
    pages,
    from: slice.length ? start + 1 : 0,
    to: start + slice.length,
    rows: slice,
  };
}

/** "Showing 1–25 of 434 positions"; "Showing 0 of 0 positions" when none.
 * `to` never passes `n`. */
export function showingLabel(from: number, to: number, n: number): string {
  if (n === 0 || from === 0) return `Showing 0 of ${n} positions`;
  return `Showing ${from}–${Math.min(to, n)} of ${n} positions`;
}

/** US-317: Holdings over time's stacks, bottom to top. */
export const SOMA_STACKS = ["bills", "notesBonds", "tips", "frns"] as const;
export type SomaStack = (typeof SOMA_STACKS)[number];

export const SOMA_STACK_LABELS: Record<SomaStack, string> = {
  bills: "Bills",
  notesBonds: "Notes & bonds",
  tips: "TIPS",
  frns: "FRNs",
};

/** The stacks' colours, shared by Holdings over time and the maturity
 * profile (US-327). */
export const SOMA_STACK_COLORS: Record<SomaStack, string> = {
  bills: "#B9D0FA",
  notesBonds: "#5B8DEF",
  tips: "#2F5BB7",
  frns: "#E8A33D",
};

/** The chart's caption: TIPS are principal only, unlike the headline. */
export const SOMA_HISTORY_LABEL = "Par, excluding inflation compensation";

/** One H.4.1 Wednesday of Holdings over time. */
export interface SomaHistoryPoint {
  /** ISO date, a Wednesday. */
  week: string;
  /** Dollars of face held that week, exact, per stack. */
  par: Record<SomaStack, string>;
  /** The stacks' exact sum. */
  total: string;
}

export interface SomaHistoryView {
  /** The first week the ledger holds (ISO): where All starts. */
  firstWeek: string;
  /** Every week from firstWeek to the page's week, oldest first. */
  points: SomaHistoryPoint[];
}

export type SomaRangeLabel = "1Y" | "5Y" | "All";

export interface SomaRange {
  label: SomaRangeLabel;
  /** Weeks back from the page's week; null for All. */
  weeks: number | null;
}

export const SOMA_RANGES: SomaRange[] = [
  { label: "1Y", weeks: 52 },
  { label: "5Y", weeks: 260 },
  { label: "All", weeks: null },
];

/**
 * The weeks `range` shows, ending at `asOf` (the page's week). All starts at
 * the first loaded week; 1Y and 5Y start `weeks` Wednesdays before `asOf`,
 * and are enabled only when the ledger holds that week. A disabled range
 * gets a note saying how far back it needs.
 */
export function rangeWindow(
  view: SomaHistoryView,
  range: SomaRange,
  asOf: string
): { enabled: boolean; note: string | null; points: SomaHistoryPoint[] } {
  const start =
    range.weeks === null
      ? view.firstWeek
      : new Date(Date.parse(asOf) - range.weeks * 7 * DAY_MS)
          .toISOString()
          .slice(0, 10);
  const enabled = view.firstWeek <= start;
  return {
    enabled,
    note: enabled
      ? null
      : `${range.label} needs history from ${weekLabel(
          start
        )}. The ledger starts ${weekLabel(view.firstWeek)}.`,
    points: view.points.filter((p) => p.week >= start && p.week <= asOf),
  };
}

/** $ billions to the cent, e.g. "$1,234.56B": Positions by CUSIP and the
 * Holdings over time tooltip (US-331). */
export function somaBillions(b: number): string {
  return `$${b.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}B`;
}

/** US-331: Holdings over time's tooltip for one week. */
export interface SomaWeekTooltip {
  date: string;
  /** In SOMA_STACKS order, each value in $ billions to the cent. */
  rows: { stack: SomaStack; label: string; color: string; value: string }[];
  /** The sum of the rows as shown, so it always adds up. */
  total: string;
  /** All of it in one line, for the aria-live region. */
  text: string;
}

export function weekTooltip(point: SomaHistoryPoint): SomaWeekTooltip {
  // Whole cents of $1B: summing them keeps the total exact. `|| 0` turns
  // a rounded -0 into 0, so it never shows "$-0.00B".
  const cents = SOMA_STACKS.map(
    (stack) => Math.round(Number(point.par[stack]) / 1e7) || 0
  );
  const rows = SOMA_STACKS.map((stack, i) => ({
    stack,
    label: SOMA_STACK_LABELS[stack],
    color: SOMA_STACK_COLORS[stack],
    value: somaBillions(cents[i] / 100),
  }));
  const total = somaBillions(cents.reduce((a, c) => a + c, 0) / 100);
  const date = weekLabel(point.week);
  return {
    date,
    rows,
    total,
    text: `${date}. ${rows
      .map((r) => `${r.label} ${r.value}`)
      .join(", ")}. Total ${total}.`,
  };
}

/** US-365: Maturity mix over time's remaining-maturity buckets, short to
 * long. */
export const SOMA_MIX_BUCKETS = [
  "Under 1 yr",
  "1–3 yrs",
  "3–5 yrs",
  "5–10 yrs",
  "10–20 yrs",
  "20+ yrs",
] as const;

/** The buckets' shades, light (short) to dark (long), around the stacks'
 * blues. */
export const SOMA_MIX_COLORS = [
  "#DCE7FC",
  "#B9D0FA",
  "#8FB2F5",
  "#5B8DEF",
  "#2F5BB7",
  "#1B3A7A",
];

/** The average-maturity line: the free pages' orange. */
export const SOMA_MIX_AVG_COLOR = "#E8A33D";

/** The right-hand axis, in years. */
export const SOMA_MIX_YEARS_RANGE: [number, number] = [0, 12];

/** One quarter's bar: its last H.4.1 week on or before the page's week. */
export interface SomaMixPoint {
  /** e.g. "2026Q4". */
  quarter: string;
  /** ISO date, a Wednesday. */
  week: string;
  /** % of par per SOMA_MIX_BUCKETS entry, to 2 decimal places. */
  shares: number[];
  /** Par-weighted average remaining maturity, years, to 2 decimal places. */
  avgYears: number;
}

export interface SomaMixView {
  /** The first bar's quarter: where All starts. */
  firstQuarter: string;
  /** Every quarter from firstQuarter to the page's week, oldest first. */
  points: SomaMixPoint[];
  /** The last bar's week, under-1-year share (%) and average maturity. */
  latest: { week: string; under1: number; avgYears: number };
  /** Under-1-year share over the past year, average maturity now vs a year
   * ago, and the lowest under-1-year quarter. */
  findings: SomaFinding[];
}

export interface SomaMixRange {
  label: SomaRangeLabel;
  /** Bars back to the page's week, inclusive; null for All. */
  quarters: number | null;
}

export const SOMA_MIX_RANGES: SomaMixRange[] = [
  { label: "1Y", quarters: 5 },
  { label: "5Y", quarters: 21 },
  { label: "All", quarters: null },
];

/** The bars `range` shows: its last `quarters` bars, or every bar there is
 * when fewer. */
export function mixWindow(
  view: SomaMixView,
  range: SomaMixRange
): SomaMixPoint[] {
  return range.quarters === null
    ? view.points
    : view.points.slice(-range.quarters);
}

/** One bar's hover: its quarter and week, each bucket's share and the
 * average maturity. */
export function mixTooltip(point: SomaMixPoint): {
  title: string;
  rows: { label: string; value: string }[];
} {
  return {
    title: `${point.quarter}, week of ${weekLabel(point.week)}`,
    rows: [
      ...SOMA_MIX_BUCKETS.map((label, i) => ({
        label,
        value: `${point.shares[i].toFixed(1)}%`,
      })),
      { label: "Average maturity", value: `${point.avgYears.toFixed(1)} yrs` },
    ],
  };
}

/** US-500: one published rate: the NY Fed's EFFR target or the Treasury's
 * average. `date` is the series' own date (ISO), `pct` its percent. */
export interface RatePoint {
  date: string;
  pct: number;
}

/** US-507: one month of the Fed's book yield: the face-weighted average
 * yield at the price paid (`pct`, %), the face held (`face`, exact
 * dollars), and the priced share of that face (`coveredPct`, %). */
export interface SomaBookYieldPoint {
  /** ISO date: a month-end Wednesday, or the page's week. */
  date: string;
  pct: number;
  face: string;
  coveredPct: number;
}

export interface SomaBookYieldView {
  /** The Fed's book yield on its bills, notes and bonds, one point per
   * month from January 2019. */
  fed: SomaBookYieldPoint[];
  /** The NY Fed's target upper bound, at the Fed's dates it publishes. */
  effr: RatePoint[];
  /** Treasury marketable debt, at the Fiscal Data series' own month-ends. */
  marketable: RatePoint[];
  /** The latest marketable month on or before the page's week; null when
   * the series could not be read. */
  marketableNow: RatePoint | null;
  /** The Fed's lowest point; a tie goes to the earliest date. */
  low: { date: string; pct: number };
  /** Months in a row the Fed's book yield has risen, back from the latest. */
  risingMonths: number;
  /** The face held at the page's week, exact dollars. */
  faceNow: string;
  /** The priced share of the face held at the page's week, %. */
  coveredPctNow: number;
  /** The face left out of the SOMA line at the page's week, exact
   * dollars, by type; null when a TIPS or floating-rate-note row could
   * not be used, so the figure is never guessed. */
  leftOut: { tips: string; frns: string } | null;
  /** One plain sentence per public series that could not be read. */
  missing: string[];
}

/** US-507: the three lines, as the chart and the key name them. */
export const SOMA_BOOK_YIELD_LINE_NAMES = {
  fed: "Fed's book yield",
  effr: "Fed funds target, upper bound",
  marketable: "Treasury marketable debt",
} as const;

/** US-507: where each line comes from, one linked entry per line. */
export const SOMA_BOOK_YIELD_SOURCES = [
  {
    line: "Fed's book yield",
    href: "https://www.newyorkfed.org/markets/soma-holdings",
    text: "the yield at the price paid, on the trade date (a bill's on its auction settlement date), for each SOMA bill, note and bond, weighted by face still held",
  },
  {
    line: "Treasury marketable debt",
    href: "https://fiscaldata.treasury.gov/datasets/average-interest-rates-treasury-securities/average-interest-rates-on-u-s-treasury-securities",
    text: "the Treasury's Total Marketable average rate: bills, notes and bonds",
  },
  {
    line: "Fed funds target",
    href: "https://www.newyorkfed.org/markets/reference-rates/effr",
    text: "the upper end, from the New York Fed",
  },
] as const;

/** US-507: what the SOMA line leaves out, under the chart. The amounts
 * come from the week's left-out face; when that figure is blank the
 * sentence still names the types, with no dollar figure. Both wordings
 * share their ending: free-soma-page.test.ts strips that exact string. */
export function somaBookYieldLeftOut(
  leftOut: {
    tips: string;
    frns: string;
  } | null
): string {
  if (leftOut === null) {
    return "TIPS, floating-rate notes and mortgage securities are left out of both lines.";
  }
  return (
    `TIPS (${somaBillionsExact(leftOut.tips)}), floating-rate notes ` +
    `(${somaBillionsExact(
      leftOut.frns
    )}) and mortgage securities are left out of both lines.`
  );
}

/** US-507: the share of face the book yield covers, under the chart. */
export function somaBookYieldCovered(coveredPct: number): string {
  return (
    `Book yields cover ${coveredPct.toFixed(1)}% of the face counted: ` +
    "purchases stored at a price of 100 have no known price and are left out."
  );
}

/**
 * US-507: the gap between the two headline rates, from the two headline
 * figures and the Treasury month. Both figures are rounded to 2 dp
 * first, so the sentence always matches the headlines: it reads
 * correctly whichever line is higher, and when the rounded figures are
 * equal but the raw ones are not.
 */
export function bookYieldGapText(
  fedPct: number,
  govPct: number,
  govMonth: string
): string {
  const fed = Math.round(fedPct * 100) / 100;
  const gov = Math.round(govPct * 100) / 100;
  if (fed === gov) {
    return (
      `The Fed's book yield of ${fed.toFixed(2)}% is the same as the ` +
      `Treasury's ${gov.toFixed(2)}% for ${govMonth}.`
    );
  }
  const gap = Math.abs(fed - gov).toFixed(2);
  const side = fed < gov ? "below" : "above";
  return (
    `The Fed's book yield of ${fed.toFixed(2)}% is ${gap} points ${side} ` +
    `the Treasury's ${gov.toFixed(2)}% for ${govMonth}.`
  );
}

const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "2026-01-15" → "January 2026". */
export function monthLabel(iso: string): string {
  const [year, month] = iso.split("-").map(Number);
  return `${FULL_MONTHS[month - 1]} ${year}`;
}

/** US-513: "2026-02" → "Feb 2026". */
export function shortMonthLabel(ym: string): string {
  const [year, month] = ym.split("-").map(Number);
  return `${MONTHS[month - 1]} ${year}`;
}

/** Exact dollars of face in $ trillions, e.g. "$2.02 trillion". */
export function somaTrillions(face: string): string {
  return `$${(Number(face) / 1e12).toFixed(2)} trillion`;
}

/** US-505: exact dollars of face in $ billions, e.g. "$605.9 billion". */
export function somaBillionsExact(face: string): string {
  return `$${(Number(face) / 1e9).toFixed(1)} billion`;
}

/** The section message when the SOMA book yield could not be loaded. */
export function somaBookYieldUnavailable(asOfLabel: string): string {
  return `Unavailable for ${asOfLabel}: the Fed's book yield could not be loaded.`;
}

/** US-507: what /free/treasury-book-yield computes from the sample's trades. */
export const SOMA_BOOK_YIELD_CODE_NOTE =
  "The page turns each purchase's price, coupon and maturity into a book yield at the price paid, and reads the two public series. These samples stop at the raw trades.";

export interface SomaPageData {
  /** The H.4.1 week shown (a Wednesday, ISO) and the same in words. */
  asOf: string;
  asOfLabel: string;
  /** Today (UTC, ISO): the Business date picker's latest date. */
  today: string;
  snapshot: Section<SomaSnapshotView>;
  findings: Section<SomaFindingsView>;
  maturity: Section<SomaMaturityView>;
  positions: Section<SomaPositionsView>;
}

/** US-317: the server loads' data. Holdings over time arrives after the
 * rest of the page: SvelteKit streams a promise nested in the data (a
 * top-level one it awaits), and this one never rejects. US-365: so does
 * Maturity mix over time, from its own search; optional only so pages
 * built without it still type-check. US-505 moved US-500's average-coupon
 * card to its own page, with its own streamed data below. */
export type SomaPageWithHistory = SomaPageData & {
  streamed: {
    history: Promise<Section<SomaHistoryView>>;
    mix?: Promise<Section<SomaMixView>>;
  };
};

/** US-507: /free/treasury-book-yield's load: the week shown, and the book yield
 * under `streamed`, so the page renders at once and fills in when the
 * search ends. The promise never rejects. US-509: so do the two new
 * cards, which never depend on `asOf`. */
export interface SomaCouponPageData {
  /** The H.4.1 week shown (a Wednesday, ISO) and the same in words. */
  asOf: string;
  asOfLabel: string;
  /** Today (UTC, ISO): the Business date picker's latest date. */
  today: string;
  streamed: {
    bookYield: Promise<Section<SomaBookYieldView>>;
    projection: Promise<Section<BookYieldProjectionView>>;
    interest: Promise<Section<InterestCostView>>;
  };
}

/** US-509: one projected yield line, one point a month for 30 years. */
export interface ProjectionLineView {
  /** ISO date the line starts from. */
  start: string;
  points: { date: string; pct: number }[];
  /** Each starting length's face share times today's yield for it, %. */
  terminalPct: number;
  /** Years to halfway there; null when past the 30-year horizon. */
  halfwayYears: number | null;
  /** Years to within 0.25 points; null when past the horizon. */
  within025Years: number | null;
  /** The line's yield 10 years on, %. */
  in10YearsPct: number;
}

/** US-509: the yield card: the Fed's and the Treasury's book yields over
 * the next 30 years, always from the latest data whatever week is picked. */
export interface BookYieldProjectionView {
  fed: ProjectionLineView;
  treasury: ProjectionLineView;
  /** The data's dates: the Fed's latest week, the MSPD table_3 record
   * date, and the par curve's date (all ISO). */
  dates: { fedWeek: string; mspd: string; curve: string };
}

/** US-509: one month's yearly interest bill, in dollars. */
export interface InterestPointView {
  /** "YYYY-MM". */
  month: string;
  dollars: number;
}

/** US-515: one month's new money needed a year, in dollars, and as a %
 * of today's M2 (null when M2 could not be read). */
export interface NewMoneyPointView {
  /** "YYYY-MM". */
  month: string;
  dollars: number;
  m2Pct: number | null;
}

/** US-513: a published debt path's key, as debtPaths.ts tables it.
 * Defined here, next to DebtPathView, so client code never imports
 * $lib/server. */
export type DebtPathKey = "cbo" | "pwbm" | "house";

/** US-513: one debt path's interest line: the 3% row or a published path. */
export interface DebtPathView {
  key: "3pct" | DebtPathKey;
  /** "3% a year" for the 3% row; the short source name otherwise. */
  name: string;
  /** The publication month ("YYYY-MM"); null for the 3% row. */
  published: string | null;
  /** The source document; null for the 3% row. */
  url: string | null;
  /** The path's projected interest, from the history's last point. */
  projection: InterestPointView[];
  /** The average yearly real GDP growth needed to each whole year the
   * line reaches; null when the inflation figure could not be read. */
  needed: { years: number; pct: number }[] | null;
  /** The September 2036 comparison row; null when the line does not
   * reach it. */
  at: {
    month: string;
    debtGrowthPct: number;
    dollars: number;
    neededPct: number | null;
    /** US-515: that interest as a % of today's M2; null when M2 could
     * not be read. */
    m2Pct: number | null;
  } | null;
  /** US-515: the new money needed a year per projected month, stopping
   * where the path stops; null when GDP or inflation could not be
   * read. */
  newMoney: NewMoneyPointView[] | null;
  /** US-515: the new-money table's cells, one per
   * NEW_MONEY_TABLE_MONTHS entry; null past the path's end. Null with
   * `newMoney`. */
  newMoneyAt: (NewMoneyPointView | null)[] | null;
}

/** US-509: the interest card: a year's interest on all Treasury bills,
 * notes and bonds, 20 years back and 30 forward, and the real GDP
 * growth needed for it to be no bigger a share of the economy. */
export interface InterestCostView {
  /** The last 20 years, one point a month. */
  history: InterestPointView[];
  /** The next 30 years, one point a month, from the history's last point. */
  projection: InterestPointView[];
  /** A year's interest now and in 10 years, in dollars. */
  nowDollars: number;
  in10YearsDollars: number;
  /** The average yearly real GDP growth needed to each year, 1 to 30;
   * null when the inflation figure could not be read. */
  needed: { years: number; pct: number }[] | null;
  /** The one inflation figure taken off, from FRED T10YIE; null with
   * `needed`. */
  inflation: { date: string; pct: number } | null;
  /** Real GDP growth over the last four quarters; null when GDPC1 could
   * not be read. */
  gdp: { date: string; pct: number } | null;
  /** US-515: today's M2 money supply, always its latest reading; null
   * when M2SL could not be read. */
  m2: { dollars: number; growth12mPct: number | null } | null;
  /** The data's dates: the face and average-rate months ("YYYY-MM") and
   * the curve, inflation, GDP and M2 dates (ISO, null when not read). */
  dates: {
    face: string;
    avgRate: string;
    curve: string;
    mspd: string;
    inflation: string | null;
    gdp: string | null;
    m2: string | null;
  };
  /** One plain sentence per FRED series that could not be read. */
  missing: string[];
  /** US-513: the 3% row first, then each published path the table covers. */
  paths: DebtPathView[];
}

/** US-509: the yield card's region name, as the approved canvas titles it. */
export const SOMA_PROJECTION_REGION =
  "Where both yields end up if rates stay as they are";

/** US-509: the interest card's region name, as the approved canvas titles it. */
export const SOMA_INTEREST_REGION =
  "Interest cost on all Treasury bills, notes and bonds";

/** US-509: what the yield card assumes, in plain words. */
export const SOMA_PROJECTION_ASSUMPTIONS = [
  "Par yields stay as they are today.",
  "The term mix is kept the same: maturing face is bought again at the same original length.",
  "Both the Fed's holdings and all Treasury debt grow 3% a year.",
  "This is arithmetic, not a forecast.",
  "TIPS, floating-rate notes and mortgage securities are left out of both lines. Fed purchases with no known price are left out of the Fed's line.",
  "This card always starts from the latest data, whichever Business date is picked.",
] as const;

/** US-509: what the interest card assumes, in plain words. */
export const SOMA_INTEREST_ASSUMPTIONS = [
  "Par yields stay as they are today.",
  "The term mix is kept the same.",
  "The headline figures assume debt grows 3% a year, compounded.",
  "Each source's line takes only its debt growth, not its interest rates.",
  "The House plan is a budget proposal, not a forecast.",
  "This is arithmetic, not a forecast.",
  "This card always starts from the latest data, whichever Business date is picked.",
] as const;

/** US-509: the interest card's notes, in plain words. */
export const TREASURY_INTEREST_NOTES = {
  /** Interest keeps its share of the budget too when these grow with GDP. */
  budget:
    "Interest also keeps its share of the budget if tax income and spending grow in line with GDP.",
  /** The chart's dollars are a rate, not cash paid. */
  rate: "This is a yearly rate at that month's yield, not cash paid.",
  /** What the dollar figures leave out. */
  leftOut:
    "TIPS, floating-rate notes, savings bonds and debt the government owes itself are left out.",
} as const;

/** US-509: the section message when the yield projection could not be loaded. */
export function somaProjectionUnavailable(): string {
  return "Unavailable: where both yields end up could not be loaded.";
}

/** US-509: the section message when the interest card could not be loaded. */
export function treasuryInterestUnavailable(): string {
  return "Unavailable: the interest cost could not be loaded.";
}

/** US-509: the interest card's sentence when the inflation figure could
 * not be read: the growth chart and its figures are left out. */
export const TREASURY_INTEREST_NO_INFLATION =
  "Real GDP growth needed is not shown: the market's expected inflation could not be read.";

/** US-509: the interest card's sentence when real GDP could not be read:
 * only the level and its figure are left out. */
export const TREASURY_INTEREST_NO_GDP =
  "The last four quarters' real GDP growth is not shown: the series could not be read.";

/** US-515: the interest card's sentence when M2 could not be read: the
 * new-money dollars still show, but no share of M2 does. */
export const TREASURY_INTEREST_NO_M2 =
  "New money as a share of M2 is not shown: the M2 money supply could not be read.";

/** US-515: the new-money table's months, oldest first. */
export const NEW_MONEY_TABLE_MONTHS = [
  "2027-09",
  "2031-09",
  "2036-09",
  "2046-09",
  "2056-09",
] as const;

/** US-515: the new-money chart's heading and subheading. */
export const SOMA_NEW_MONEY_TITLE = "New money needed a year";
export const SOMA_NEW_MONEY_SUB =
  "Amount of interest expense that GDP does not cover, annualized. This chart shows how much money would need to be printed yearly to make up the shortfall, if the government decided to monetize debt rather than cut services or increase taxes.";

/** US-517: the new-money chart's right axis title: a yearly share of M2. */
export const SOMA_NEW_MONEY_RIGHT_AXIS = "% of today's M2, a year";

/** US-517: whether the new-money chart and table line show a share of
 * M2: the same test `newMoneyAxes` uses to draw the right axis, so the
 * two can never disagree. */
export function hasNewMoneyM2(
  view: InterestCostView | null | undefined
): boolean {
  return (view?.m2?.dollars ?? 0) > 0;
}

/** US-517: the line above the new-money table: one year's amount at
 * each date, with or without its share of today's M2. */
export function newMoneyTableLead(withM2: boolean): string {
  return withM2
    ? "One year's new money at each date, in dollars and as a share of today's M2."
    : "One year's new money at each date, in dollars.";
}

/** US-517: one new-money trace's hover line: the short name keeps the
 * box narrow at 375 px, so the yearly form stays short (`/yr`). */
export function newMoneyHoverTemplate(name: string, withM2: boolean): string {
  return withM2
    ? `${name}: $%{y:,.2f}T/yr, %{customdata:.1f}% M2<extra></extra>`
    : `${name}: $%{y:,.2f}T/yr<extra></extra>`;
}

/**
 * US-515: what the new-money chart assumes, in plain words, with the
 * card's own growth figures: real GDP to 1 decimal place, like its
 * headline, and expected inflation to 2, like its caption.
 */
export function newMoneyAssumptions(
  gdpPct: number,
  inflationPct: number
): string[] {
  return [
    `The economy grows at the last four quarters' real rate, ${gdpPct.toFixed(
      1
    )}%, plus expected inflation, ${inflationPct.toFixed(2)}%.`,
    "Each year's gap is met with new money in that year. The debt paths are not lowered for it.",
    "The inflation and higher rates that new money could cause are not included.",
    "Today the government borrows to cover interest, so this is a what-if.",
  ];
}
