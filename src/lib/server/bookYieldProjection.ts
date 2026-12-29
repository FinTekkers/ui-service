/**
 * US-509: /free/treasury-book-yield's two new cards, as pure functions on
 * plain objects (no I/O): where the Fed's and the Treasury's book yields
 * settle when maturing face is bought again at the same original length
 * at today's par yields, and what that means for the yearly interest
 * bill. The server load calls them; so does the Vitest suite. The two
 * cards' figures are worked out once, on the server; the client gets
 * about 360 points per line, never the 895 MSPD rows or the curve file.
 *
 * Nothing is filled in: a held length with no curve yield, or a held
 * CUSIP with no face, yield or dates, gives null, and the card shows
 * its message.
 */
import Decimal from "decimal.js";
import { billInvestmentYield } from "./soma-book-yield";

/** The growth both portfolios are assumed to grow at, a year, compounded. */
export const PROJECTION_GROWTH = 0.03;

/**
 * US-513: the debt growth a projection compounds: today's yearly rate, or
 * a published path's monthly rates in order, one per projected month.
 * Where the monthly list ends, the line stops: it is never extended.
 */
export type Growth = number | readonly number[];

/** The projection's horizon, in months. */
export const PROJECTION_MONTHS = 360;

/** The interest history's span, in months. */
export const INTEREST_HISTORY_MONTHS = 240;

/** One of the 14 lengths the Treasury sells, bills in weeks then years. */
export interface SoldLength {
  key: string;
  /** The length in years (weeks over 365.25), for nearest-length rounding. */
  years: number;
  /** Days to add when a bill of this length rolls; years use months. */
  days: number | null;
  /** Calendar months to add when a note or bond of this length rolls. */
  months: number | null;
}

export const SOLD_LENGTHS: SoldLength[] = [
  { key: "4w", years: 28 / 365.25, days: 28, months: null },
  { key: "6w", years: 42 / 365.25, days: 42, months: null },
  { key: "8w", years: 56 / 365.25, days: 56, months: null },
  { key: "13w", years: 91 / 365.25, days: 91, months: null },
  { key: "17w", years: 119 / 365.25, days: 119, months: null },
  { key: "26w", years: 182 / 365.25, days: 182, months: null },
  { key: "52w", years: 364 / 365.25, days: 364, months: null },
  { key: "2y", years: 2, days: null, months: 24 },
  { key: "3y", years: 3, days: null, months: 36 },
  { key: "5y", years: 5, days: null, months: 60 },
  { key: "7y", years: 7, days: null, months: 84 },
  { key: "10y", years: 10, days: null, months: 120 },
  { key: "20y", years: 20, days: null, months: 240 },
  { key: "30y", years: 30, days: null, months: 360 },
];

/** Today's par yield per sold length key, %; a missing key has no yield. */
export type CurveYields = Partial<Record<string, number>>;

const DAY_MS = 24 * 60 * 60 * 1000;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole days from `a` to `b` (ISO dates). */
function daysBetweenISO(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

/** An ISO date shifted by `months` calendar months, clamped to the end of
 * the month it lands in. */
function addMonthsISO(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month0 = ((total % 12) + 12) % 12;
  const day = Math.min(d, daysInMonth(year, month0 + 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${year}-${pad(month0 + 1)}-${pad(day)}`;
}

/** An ISO date shifted by `days` days. */
function addDaysISO(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The sold length nearest the original length (issue to maturity, in
 * years over 365.25); a tie goes to the shorter length.
 */
export function originalLength(issue: string, maturity: string): string {
  const years = daysBetweenISO(issue, maturity) / 365.25;
  let best = SOLD_LENGTHS[0];
  for (const length of SOLD_LENGTHS) {
    if (Math.abs(length.years - years) < Math.abs(best.years - years)) {
      best = length;
    }
  }
  return best.key;
}

/** A rolled security's new maturity: its step date plus its sold length. */
function rolledMaturity(stepDate: string, key: string): string {
  const length = SOLD_LENGTHS.find((l) => l.key === key) as SoldLength;
  return length.days !== null
    ? addDaysISO(stepDate, length.days)
    : addMonthsISO(stepDate, length.months as number);
}

/**
 * A bill's discount rate (%, on a 360-day year) as an investment yield,
 * %: priced at 100 x (1 - d x days/360), then the existing
 * billInvestmentYield from its issue to its maturity.
 */
export function billDiscountToInvestment(
  discountPct: number,
  issue: string,
  maturity: string
): number {
  const days = daysBetweenISO(issue, maturity);
  const price = new Decimal(100).times(
    new Decimal(1).minus(
      new Decimal(discountPct).dividedBy(100).times(days).dividedBy(360)
    )
  );
  return billInvestmentYield(price, issue, maturity);
}

/** One held security: face in dollars, its book yield in %, and its dates. */
export interface ProjectionHolding {
  cusip: string;
  face: number;
  yieldPct: number;
  issueDate: string;
  maturityDate: string;
}

/** One MSPD table_3 row, as the Fiscal Data reply carries it. */
export interface MspdRow {
  record_date?: unknown;
  security_class1_desc?: unknown;
  security_class2_desc?: unknown;
  issue_date?: unknown;
  maturity_date?: unknown;
  yield_pct?: unknown;
  issued_amt?: unknown;
  outstanding_amt?: unknown;
}

/** The MSPD table_3 classes in scope: notes, bonds and bills at maturity
 * value. TIPS, floating-rate notes and the totals are left out. */
const MSPD_IN_SCOPE = new Set(["Notes", "Bonds", "Bills Maturity Value"]);

/** A Fiscal Data amount or yield: null when missing, "null" or unparseable. */
function mspdNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * The Treasury's bills, notes and bonds from MSPD table_3's rows: one
 * holding per 9-character CUSIP in the in-scope classes. A reopened
 * CUSIP's rows weight `yield_pct` by `issued_amt` (a bill row is turned
 * into an investment yield first, from its own dates); the face comes
 * from the one row with `outstanding_amt`, in millions; the issue date
 * is the earliest row's. Null when a held CUSIP has no face row, no
 * usable yield or no dates: nothing is filled in.
 */
export function mspdSecurities(rows: MspdRow[]): ProjectionHolding[] | null {
  const byCusip = new Map<string, MspdRow[]>();
  for (const row of rows) {
    if (typeof row.security_class2_desc !== "string") continue;
    if (row.security_class2_desc.length !== 9) continue;
    if (
      typeof row.security_class1_desc !== "string" ||
      !MSPD_IN_SCOPE.has(row.security_class1_desc)
    ) {
      continue;
    }
    const list = byCusip.get(row.security_class2_desc) ?? [];
    list.push(row);
    byCusip.set(row.security_class2_desc, list);
  }
  const out: ProjectionHolding[] = [];
  for (const [cusip, list] of byCusip) {
    const faceRows = list.filter(
      (row) => mspdNumber(row.outstanding_amt) !== null
    );
    if (faceRows.length === 0) return null;
    const face = (mspdNumber(faceRows[0].outstanding_amt) as number) * 1e6;
    let weighted = 0;
    let issued = 0;
    for (const row of list) {
      const weight = mspdNumber(row.issued_amt);
      const pct = mspdNumber(row.yield_pct);
      if (weight === null || pct === null) continue;
      let investment = pct;
      if (row.security_class1_desc === "Bills Maturity Value") {
        if (
          typeof row.issue_date !== "string" ||
          typeof row.maturity_date !== "string"
        ) {
          continue;
        }
        investment = billDiscountToInvestment(
          pct,
          row.issue_date,
          row.maturity_date
        );
      }
      weighted += investment * weight;
      issued += weight;
    }
    if (!(issued > 0)) return null;
    const issues = list
      .map((row) => row.issue_date)
      .filter((d): d is string => typeof d === "string" && ISO_DATE.test(d))
      .sort();
    const maturities = list
      .map((row) => row.maturity_date)
      .filter((d): d is string => typeof d === "string" && ISO_DATE.test(d));
    if (issues.length === 0 || maturities.length === 0) return null;
    const faceMaturity = faceRows
      .map((row) => row.maturity_date)
      .find((d): d is string => typeof d === "string" && ISO_DATE.test(d));
    out.push({
      cusip,
      face,
      yieldPct: weighted / issued,
      issueDate: issues[0],
      maturityDate: faceMaturity ?? maturities[0],
    });
  }
  return out;
}

/** One month of a projected yield line. */
export interface YieldPoint {
  /** ISO date: the start date plus whole calendar months. */
  date: string;
  pct: number;
}

/** A 30-year yield line with its terminal yield and times to it. */
export interface YieldLine {
  points: YieldPoint[];
  /** Each starting length's face share times today's yield for it, %. */
  terminalPct: number;
  /** Years to the first month from which the gap to terminal stays at or
   * under half the starting gap; null past the horizon. */
  halfwayYears: number | null;
  /** Years to the first month from which the gap stays at or under 0.25
   * points; null past the horizon. */
  within025Years: number | null;
  /** The line's yield 10 years on, %. */
  in10YearsPct: number;
}

interface Lot {
  face: number;
  yieldPct: number;
  maturity: string;
  /** `maturity` as UTC ms, turned into a number once: the monthly loop
   * compares numbers, not date strings. */
  maturityMs: number;
  length: string;
}

/**
 * The book yield over `months` monthly steps from `start`, when each
 * maturing lot is bought again at the same face and original length at
 * `curve` for that length, and the portfolio grows `growth` a year,
 * compounded monthly, in the starting mix at today's yields (the added
 * face rolls like the rest). Point 0 is the holdings' own average at
 * `start`. US-513: `growth` may instead be a published path's monthly
 * rates, one per step (`growth[t - 1]` at step t), and then `months`
 * defaults to the list's length and the line stops there. Null when a
 * held length has no curve yield.
 */
export function projectYield(
  holdings: ProjectionHolding[],
  start: string,
  curve: CurveYields,
  growth: Growth = PROJECTION_GROWTH,
  months?: number
): YieldLine | null {
  const lots: Lot[] = holdings.map((h) => ({
    face: h.face,
    yieldPct: h.yieldPct,
    maturity: h.maturityDate,
    maturityMs: Date.parse(h.maturityDate),
    length: originalLength(h.issueDate, h.maturityDate),
  }));
  for (const lot of lots) {
    const yield_ = curve[lot.length];
    if (typeof yield_ !== "number" || !Number.isFinite(yield_)) return null;
  }
  const startingFace = lots.reduce((sum, lot) => sum + lot.face, 0);
  if (!(startingFace > 0)) return null;
  const share = new Map<string, number>();
  for (const lot of lots) {
    share.set(
      lot.length,
      (share.get(lot.length) ?? 0) + lot.face / startingFace
    );
  }
  const terminalPct = [...share].reduce(
    (sum, [length, weight]) => sum + weight * (curve[length] as number),
    0
  );
  const monthlyGrowth =
    typeof growth === "number" ? Math.pow(1 + growth, 1 / 12) - 1 : 0;
  const steps =
    months ?? (typeof growth === "number" ? PROJECTION_MONTHS : growth.length);
  // A monthly list is never read past its end, whatever `months` says.
  const capped =
    typeof growth === "number" ? steps : Math.min(steps, growth.length);
  const lengths = [...share.keys()].sort();
  const points: YieldPoint[] = [];
  const average = () => {
    let face = 0;
    let faceYield = 0;
    for (const lot of lots) {
      face += lot.face;
      faceYield += lot.face * lot.yieldPct;
    }
    return faceYield / face;
  };
  points.push({ date: start, pct: average() });
  for (let t = 1; t <= capped; t++) {
    const stepDate = addMonthsISO(start, t);
    const stepMs = Date.parse(stepDate);
    for (const lot of lots) {
      if (lot.maturityMs <= stepMs) {
        lot.yieldPct = curve[lot.length] as number;
        lot.maturity = rolledMaturity(stepDate, lot.length);
        lot.maturityMs = Date.parse(lot.maturity);
      }
    }
    const stepGrowth =
      typeof growth === "number" ? monthlyGrowth : growth[t - 1];
    if (stepGrowth !== 0) {
      const total = lots.reduce((sum, lot) => sum + lot.face, 0);
      const added = total * stepGrowth;
      for (const length of lengths) {
        const maturity = rolledMaturity(stepDate, length);
        lots.push({
          face: added * (share.get(length) as number),
          yieldPct: curve[length] as number,
          maturity,
          maturityMs: Date.parse(maturity),
          length,
        });
      }
    }
    points.push({ date: stepDate, pct: average() });
  }
  const gap = points.map((p) => Math.abs(p.pct - terminalPct));
  // The suffix maximum: the first month the gap stays under a bar from is
  // the first whose suffix maximum is under it (a gap that crosses back
  // counts from its last crossing).
  const suffixMax = new Array<number>(gap.length);
  let running = -Infinity;
  for (let t = gap.length - 1; t >= 0; t--) {
    running = Math.max(running, gap[t]);
    suffixMax[t] = running;
  }
  const yearsTo = (bar: number): number | null => {
    const t = suffixMax.findIndex((m) => m <= bar);
    return t === -1 ? null : Math.round((t / 12) * 10) / 10;
  };
  return {
    points,
    terminalPct,
    halfwayYears: yearsTo(gap[0] / 2),
    within025Years: yearsTo(0.25),
    in10YearsPct: points[Math.min(120, points.length - 1)].pct,
  };
}

/** One month's face outstanding, in dollars. */
export interface MonthValue {
  /** "YYYY-MM". */
  month: string;
  face: number;
}

/** One month's yearly interest bill, in dollars. */
export interface InterestPoint {
  /** "YYYY-MM". */
  month: string;
  dollars: number;
  /** US-513: the face outstanding that month, in dollars, on projected
   * lines (the comparison table annualises it); histories leave it out. */
  face?: number;
}

/**
 * A year's interest per month: face times the average rate over 100, for
 * the months both cover, the last `months` of them. A month missing
 * either one is dropped, never filled in.
 */
export function interestHistory(
  face: MonthValue[],
  avgRate: { date: string; pct: number }[],
  months = INTEREST_HISTORY_MONTHS
): InterestPoint[] {
  const faceByMonth = new Map(face.map((f) => [f.month, f.face]));
  const rateByMonth = new Map<string, number>();
  for (const p of avgRate) {
    rateByMonth.set(p.date.slice(0, 7), p.pct);
  }
  const out: InterestPoint[] = [];
  for (const [month, value] of faceByMonth) {
    const pct = rateByMonth.get(month);
    if (pct === undefined) continue;
    out.push({ month, dollars: (value * pct) / 100 });
  }
  out.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  return out.slice(-months);
}

/** Whole months from month `a` to month `b` ("YYYY-MM"). */
function monthsBetween(a: string, b: string): number {
  return (
    (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 +
    (Number(b.slice(5, 7)) - Number(a.slice(5, 7)))
  );
}

/**
 * A year's interest for the next 30 years, one point a month: point 0 is
 * `now`, so the solid and dashed lines meet, and month t is today's
 * face growing `growth` a year times the Treasury line's yield t months
 * on from the `now` month. Past the line's end the terminal yield holds;
 * before its start its first point does (the sources share their month
 * in practice, so neither rule bites). US-513: `growth` may instead be
 * the line's monthly rates in order, built from the line's start month,
 * and then month t compounds `growth[offset + t - 1]`, months before the
 * line's start grow 0%, and the line stops at the list's end: it never
 * falls back to the terminal yield past the source's last date.
 */
export function interestProjection(
  now: InterestPoint,
  treasuryLine: YieldLine,
  faceNow: number,
  growth: Growth = PROJECTION_GROWTH
): InterestPoint[] {
  const lineStart = treasuryLine.points[0].date.slice(0, 7);
  const offset = monthsBetween(lineStart, now.month);
  const yieldAt = (t: number): number => {
    const index = offset + t;
    if (index <= 0) return treasuryLine.points[0].pct;
    if (index >= treasuryLine.points.length) return treasuryLine.terminalPct;
    return treasuryLine.points[index].pct;
  };
  const [y, m] = now.month.split("-").map(Number);
  const at = (t: number): string => {
    const total = m - 1 + t;
    const year = y + Math.floor(total / 12);
    const month = String((total % 12) + 1).padStart(2, "0");
    return `${year}-${month}`;
  };
  if (typeof growth === "number") {
    const out: InterestPoint[] = [
      { month: now.month, dollars: now.dollars, face: faceNow },
    ];
    for (let t = 1; t <= PROJECTION_MONTHS; t++) {
      const face = faceNow * Math.pow(1 + growth, t / 12);
      out.push({
        month: at(t),
        dollars: ((faceNow * Math.pow(1 + growth, t / 12)) / 100) * yieldAt(t),
        face,
      });
    }
    return out;
  }
  const out: InterestPoint[] = [
    { month: now.month, dollars: now.dollars, face: faceNow },
  ];
  let face = faceNow;
  for (let t = 1; ; t++) {
    const gi = offset + t - 1;
    if (gi >= growth.length) break;
    face = face * (1 + (gi < 0 ? 0 : growth[gi]));
    out.push({ month: at(t), dollars: (face / 100) * yieldAt(t), face });
  }
  return out;
}

/**
 * The average yearly real GDP growth needed from today to each year, 1
 * to 30, for interest to be no bigger a share of GDP than today:
 * (interest then / interest now)^(1/years) / (1 + inflation) - 1, in %.
 * Interest is in ordinary dollars, so the one inflation figure comes
 * off first. US-513: a line shorter than 30 years covers only the whole
 * years it reaches.
 */
export function gdpGrowthNeeded(
  projection: InterestPoint[],
  inflationPct: number
): { years: number; pct: number }[] {
  const now = projection[0].dollars;
  const out: { years: number; pct: number }[] = [];
  for (let years = 1; years <= 30 && years * 12 < projection.length; years++) {
    const then = projection[years * 12].dollars;
    out.push({
      years,
      pct:
        (Math.pow(then / now, 1 / years) / (1 + inflationPct / 100) - 1) * 100,
    });
  }
  return out;
}

/**
 * US-515: the new money needed a year to pay each month's interest, in
 * dollars: the part growth does not cover if interest is to take no
 * bigger a share of GDP than today. `g` is the economy's yearly growth
 * rate, (1 + real GDP growth) x (1 + expected inflation); month t needs
 * max(0, interest then - interest now x g^(t/12)). One point per
 * projection month, so the line stops where the path stops. Never
 * below zero.
 */
export function newMoneyNeeded(
  projection: InterestPoint[],
  gdpPct: number,
  inflationPct: number
): { month: string; dollars: number }[] {
  if (projection.length === 0) return [];
  const g = (1 + gdpPct / 100) * (1 + inflationPct / 100);
  const now = projection[0].dollars;
  return projection.map((p, t) => ({
    month: p.month,
    dollars: Math.max(0, p.dollars - now * Math.pow(g, t / 12)),
  }));
}

/** US-515: the latest M2 reading and its growth over the 12 months
 * before it. */
export interface M2Snapshot {
  /** The latest reading's date (ISO). */
  date: string;
  /** The latest reading in dollars (the series is in $ billions). */
  dollars: number;
  /** % growth over the reading 12 months before; null when that month
   * is missing. */
  growth12mPct: number | null;
}

/**
 * US-515: the M2 money supply's latest reading, in dollars, with its
 * growth over the reading 12 months before it. Null for an empty
 * series.
 */
export function m2Snapshot(
  series: { date: string; pct: number }[]
): M2Snapshot | null {
  if (series.length === 0) return null;
  const latest = series[series.length - 1];
  const [y, m] = latest.date.split("-").map(Number);
  const back = `${y - 1}-${String(m).padStart(2, "0")}`;
  const before = series.find((p) => p.date.slice(0, 7) === back);
  return {
    date: latest.date,
    dollars: latest.pct * 1e9,
    growth12mPct:
      before && before.pct > 0 ? (latest.pct / before.pct - 1) * 100 : null,
  };
}

/**
 * Real GDP growth over the last four quarters, %: the latest quarter
 * over the one four quarters before, minus 1. Null with fewer than
 * five quarters.
 */
export function gdpFourQuarterGrowth(
  quarters: { date: string; pct: number }[]
): { date: string; pct: number } | null {
  if (quarters.length < 5) return null;
  const latest = quarters[quarters.length - 1];
  const before = quarters[quarters.length - 5];
  if (!(before.pct > 0)) return null;
  return { date: latest.date, pct: (latest.pct / before.pct - 1) * 100 };
}
