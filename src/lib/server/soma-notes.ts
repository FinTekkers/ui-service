/**
 * US-500: /free/soma's What the Fed's notes pay, from the ledger's SOMA
 * trades by TRADE_DATE, PRODUCT_TYPE and SECURITY (DIRECTED_QUANTITY, so
 * par excluding inflation compensation). Pure maths: the search, its
 * Treasury scope and its cache live in free-soma.ts and soma-cache.ts, and
 * the two public series in rates-public.ts.
 *
 * Par is summed cumulatively per note CUSIP and read off at every H.4.1
 * Wednesday from 2019-01-02, as Holdings over time reads its stacks. At
 * each week a note maturing on or before it is excluded; the rest give
 * their par-weighted average coupon. The page gets one point per month:
 * each month's last Wednesday before the page's month, then the page's
 * week itself. Only percentages, faces and counts leave this module.
 */
import Decimal from "decimal.js";
import {
  monthLabel,
  type RatePoint,
  type SomaNotesPoint,
  type SomaNotesView,
} from "$lib/free/soma";

/** The first week the chart covers: January 2019's first Wednesday.
 * Trades before it still count towards it. */
export const SOMA_NOTES_FIRST_WEEK = "2019-01-02";

/** Only Treasury notes count; bills, bonds, TIPS, FRNs and STRIPS don't. */
const NOTE_TYPE = "TREASURY_NOTE";

const DAY_MS = 24 * 60 * 60 * 1000;

/** One grouped trade row of the notes' search. */
export interface SomaNotesRow {
  /** ISO date. */
  tradeDate: string | null;
  productType: string;
  /** The security's CUSIP; null when its security has none. */
  cusip: string | null;
  /** ISO date, from the security. */
  maturityDate: string | null;
  /** The coupon in percent, as the ledger sends it; null when missing. */
  couponPct: string | null;
  /** Dollars of face, signed: negative for a SELL or MATURATION. */
  directedQuantity: string | null;
}

/** One H.4.1 Wednesday's notes. */
export interface SomaNotesWeek {
  /** ISO date, a Wednesday. */
  week: string;
  /** Par-weighted average coupon, %, at full precision. */
  avgCouponPct: number;
  /** Dollars of face held, exact. */
  face: string;
}

/** Every week's notes, and the trade date of the earliest note row that
 * could not be used ("" when one had no trade date): no week on or after
 * it has a value. */
export interface SomaNotesWeeks {
  weeks: SomaNotesWeek[];
  badFrom: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The notes' average coupon at every Wednesday from
 * SOMA_NOTES_FIRST_WEEK to `upTo`, from TREASURY_NOTE rows only. Zero-par
 * rows are skipped, whatever they lack. A note row with no trade date,
 * quantity, CUSIP, maturity or coupon is never filled in: the weeks from
 * its trade date on are left out, so a bad row in 2026 can't blank a 2019
 * week. Null when no week has face.
 */
export function somaNotesWeeks(
  rows: SomaNotesRow[],
  upTo: string
): SomaNotesWeeks | null {
  let badFrom: string | null = null;
  const dropped = new Map<string, number>();
  const usable: {
    tradeDate: string;
    cusip: string;
    maturity: string;
    coupon: Decimal;
    par: Decimal;
  }[] = [];
  for (const row of rows) {
    if (row.directedQuantity && new Decimal(row.directedQuantity).isZero()) {
      continue;
    }
    if (row.productType !== NOTE_TYPE) {
      dropped.set(row.productType, (dropped.get(row.productType) ?? 0) + 1);
      continue;
    }
    if (
      !row.tradeDate ||
      !row.directedQuantity ||
      !row.cusip ||
      !row.maturityDate ||
      !row.couponPct
    ) {
      console.log("SOMA trade row unusable for What the Fed's notes pay", row);
      const from = row.tradeDate ?? "";
      if (badFrom === null || from < badFrom) badFrom = from;
      continue;
    }
    if (row.tradeDate > upTo) continue;
    usable.push({
      tradeDate: row.tradeDate,
      cusip: row.cusip,
      maturity: row.maturityDate,
      coupon: new Decimal(row.couponPct),
      par: new Decimal(row.directedQuantity),
    });
  }
  if (dropped.size > 0) {
    console.log(
      "SOMA notes rows outside the Treasury-note scope dropped",
      Object.fromEntries(dropped)
    );
  }
  usable.sort((a, b) => (a.tradeDate < b.tradeDate ? -1 : 1));
  if (usable.length === 0) return null;

  // Par per CUSIP: exact, then as a number for the average.
  const held = new Map<string, { face: Decimal; coupon: Decimal }>();
  const maturityOf = new Map<string, string>();
  const weeks: SomaNotesWeek[] = [];
  let next = 0;
  for (
    let ms = Date.parse(SOMA_NOTES_FIRST_WEEK);
    ms <= Date.parse(upTo);
    ms += 7 * DAY_MS
  ) {
    const week = new Date(ms).toISOString().slice(0, 10);
    if (badFrom !== null && week >= badFrom) break;
    for (; next < usable.length && usable[next].tradeDate <= week; next++) {
      const { cusip, maturity, coupon, par } = usable[next];
      const sum = held.get(cusip);
      // One CUSIP is one note: its coupon and maturity never change.
      if (sum) sum.face = sum.face.plus(par);
      else held.set(cusip, { face: par, coupon });
      maturityOf.set(cusip, maturity);
    }
    let face = new Decimal(0);
    let faceCoupon = new Decimal(0);
    for (const [cusip, { face: par, coupon }] of held) {
      if ((maturityOf.get(cusip) as string) <= week) {
        // Matured: out of this week and every later one.
        held.delete(cusip);
        maturityOf.delete(cusip);
        continue;
      }
      face = face.plus(par);
      faceCoupon = faceCoupon.plus(par.times(coupon));
    }
    if (face.lte(0)) continue;
    weeks.push({
      week,
      avgCouponPct: faceCoupon.dividedBy(face).toNumber(),
      face: face.toFixed(),
    });
  }
  return weeks.length ? { weeks, badFrom } : null;
}

/** The last Wednesday of the month holding the UTC date at `ms`. */
function lastWednesdayOfMonth(ms: number): string {
  const date = new Date(ms);
  const last = Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0);
  const back = (new Date(last).getUTCDay() - 3 + 7) % 7;
  return new Date(last - back * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The chart's points for the page's week `asOf`: the last Wednesday of
 * each month from January 2019 before `asOf`'s month, then `asOf` itself.
 * Each point displays rounded to 2 dp, but the low and the rises compare
 * unrounded averages. A date with no week is left out, never carried
 * forward. Null when no date up to `asOf` has notes, or a row the weeks
 * could not use is dated on or before it.
 */
export function somaNotesView(
  notes: SomaNotesWeeks,
  asOf: string,
  effr: RatePoint[] | null,
  fiscal: RatePoint[] | null
): SomaNotesView | null {
  if (notes.badFrom !== null && notes.badFrom <= asOf) return null;
  const byWeek = new Map(notes.weeks.map((w) => [w.week, w]));
  const [asOfYear, asOfMonth] = asOf.split("-").map(Number);
  const dates: string[] = [];
  let y = 2019;
  let m = 0;
  while (y < asOfYear || (y === asOfYear && m < asOfMonth - 1)) {
    dates.push(lastWednesdayOfMonth(Date.UTC(y, m, 1)));
    m++;
    if (m === 12) {
      y++;
      m = 0;
    }
  }
  dates.push(asOf);
  const fed: SomaNotesPoint[] = [];
  const raw: number[] = [];
  for (const date of dates) {
    const week = byWeek.get(date);
    if (!week) continue;
    fed.push({ date, pct: round2(week.avgCouponPct), face: week.face });
    raw.push(week.avgCouponPct);
  }
  if (fed.length === 0) return null;
  // Unrounded, so 1.4300 then 1.4285 marks the second month and 2.7417
  // then 2.7440 counts as a rise, though each pair displays the same.
  let lowIdx = 0;
  for (let i = 1; i < raw.length; i++) {
    if (raw[i] < raw[lowIdx]) lowIdx = i;
  }
  const low = fed[lowIdx];
  let risingMonths = 0;
  for (let i = raw.length - 1; i > 0 && raw[i] > raw[i - 1]; i--) {
    risingMonths++;
  }
  const peak = fed.reduce((peak, p) =>
    new Decimal(p.face).greaterThan(peak.face) ? p : peak
  );
  const latest = fed[fed.length - 1];
  const published = new Map((effr ?? []).map((p) => [p.date, p.pct]));
  const missing: string[] = [];
  if (effr === null) {
    missing.push(
      "Fed funds target not shown: the New York Fed's rates API could not be read."
    );
  }
  if (fiscal === null) {
    missing.push(
      "All Treasury notes not shown: the Treasury's Fiscal Data series could not be read."
    );
  }
  return {
    fed,
    // The NY Fed publishes most business days; a month-end Wednesday
    // holiday has no row, so that point is left out, never filled in.
    effr: fed.flatMap((p) =>
      published.has(p.date)
        ? [{ date: p.date, pct: published.get(p.date) as number }]
        : []
    ),
    fiscal: (fiscal ?? []).filter((p) => p.date >= "2019-01" && p.date <= asOf),
    low: { date: low.date, pct: low.pct },
    risingMonths,
    faceNow: latest.face,
    peak: { month: monthLabel(peak.date), face: peak.face },
    peakIsNow: new Decimal(latest.face).equals(peak.face),
    missing,
  };
}
