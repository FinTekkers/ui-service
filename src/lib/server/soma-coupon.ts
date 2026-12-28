/**
 * US-505: /free/soma-coupon's SOMA Treasury debt average, from the ledger's
 * SOMA trades by TRADE_DATE, PRODUCT_TYPE and SECURITY (DIRECTED_QUANTITY,
 * so par excluding inflation compensation). Pure maths: the search and its
 * cache live in free-soma-coupon.ts and soma-cache.ts, and the two public
 * series in rates-public.ts. Renamed in place from US-500's soma-notes.ts;
 * the average now covers every Treasury the report gives a coupon for.
 *
 * Par is summed cumulatively per security CUSIP and read off at every H.4.1
 * Wednesday from 2019-01-02, as Holdings over time reads its stacks. At
 * each week a security maturing on or before it is excluded; the rest give
 * their par-weighted average coupon. Bills and floating-rate notes have no
 * reported coupon, so they are summed the same way as face left out of the
 * line, never counted at 0%. The page gets one point per month: each
 * month's last Wednesday before the page's month, then the page's week
 * itself. Only percentages, faces and counts leave this module.
 */
import Decimal from "decimal.js";
import type {
  RatePoint,
  SomaCouponPoint,
  SomaCouponView,
} from "$lib/free/soma";

/** The first week the chart covers: January 2019's first Wednesday.
 * Trades before it still count towards it. */
export const SOMA_COUPON_FIRST_WEEK = "2019-01-02";

/** The Treasury types the SOMA line averages: every type the SOMA report
 * gives a coupon for. Defined once, here: a type missing from this set is
 * silently left out of the average. */
export const SOMA_COUPON_PRODUCT_TYPES = new Set([
  "TREASURY_NOTE",
  "TREASURY_BOND",
  "TIPS",
]);

/** Types with face but no reported coupon, to their left-out face key:
 * summed per CUSIP and aged out at maturity like coupon rows, but never
 * averaged in. Defined once, here. */
export const SOMA_LEFT_OUT_PRODUCT_TYPES = new Map<string, "bills" | "frns">([
  ["TBILL", "bills"],
  ["TREASURY_FRN", "frns"],
]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** One grouped trade row of the coupon search. */
export interface SomaCouponRow {
  /** ISO date. */
  tradeDate: string | null;
  productType: string;
  /** The security's CUSIP; null when its security has none. */
  cusip: string | null;
  /** ISO date, from the security. */
  maturityDate: string | null;
  /** The coupon in percent, as the ledger sends it; null when missing or
   * when the type (bills, floating-rate notes) has none. */
  couponPct: string | null;
  /** Dollars of face, signed: negative for a SELL or MATURATION. */
  directedQuantity: string | null;
}

/** One H.4.1 Wednesday's coupon-paying Treasuries. */
export interface SomaCouponWeek {
  /** ISO date, a Wednesday. */
  week: string;
  /** Par-weighted average coupon, %, at full precision. */
  avgCouponPct: number;
  /** Dollars of face held, exact. */
  face: string;
  /** Dollars of face left out of the line that week, exact, by type. */
  leftOut: { bills: string; frns: string };
}

/** Every week's Treasuries, the trade date of the earliest coupon row that
 * could not be used ("" when one had no trade date): no week on or after
 * it has a value; and the same for the earliest unusable bill or
 * floating-rate-note row, which blanks only the left-out figure. */
export interface SomaCouponWeeks {
  weeks: SomaCouponWeek[];
  badFrom: string | null;
  leftOutBadFrom: string | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

interface UsableCoupon {
  tradeDate: string;
  cusip: string;
  maturity: string;
  coupon: Decimal;
  par: Decimal;
}

interface UsableLeftOut {
  tradeDate: string;
  cusip: string;
  maturity: string;
  kind: "bills" | "frns";
  par: Decimal;
}

/**
 * The coupon-paying Treasuries' average coupon at every Wednesday from
 * SOMA_COUPON_FIRST_WEEK to `upTo`, from SOMA_COUPON_PRODUCT_TYPES rows
 * only, and the bills' and floating-rate notes' face left out. Zero-par
 * rows are skipped, whatever they lack. A coupon row with no trade date,
 * quantity, CUSIP, maturity or coupon is never filled in: the weeks from
 * its trade date on are left out, so a bad row in 2026 can't blank a 2019
 * week; a bill or floating-rate-note row with no trade date, quantity,
 * CUSIP or maturity (it needs no coupon) blanks only the left-out figure
 * from its trade date on. Null when no week has face.
 */
export function somaCouponWeeks(
  rows: SomaCouponRow[],
  upTo: string
): SomaCouponWeeks | null {
  let badFrom: string | null = null;
  let leftOutBadFrom: string | null = null;
  const dropped = new Map<string, number>();
  const usable: UsableCoupon[] = [];
  const usableLeftOut: UsableLeftOut[] = [];
  for (const row of rows) {
    if (row.directedQuantity && new Decimal(row.directedQuantity).isZero()) {
      continue;
    }
    const leftOutKind = SOMA_LEFT_OUT_PRODUCT_TYPES.get(row.productType);
    if (leftOutKind) {
      if (
        !row.tradeDate ||
        !row.directedQuantity ||
        !row.cusip ||
        !row.maturityDate
      ) {
        console.log(
          "SOMA trade row unusable for the coupon line's left-out face",
          row
        );
        const from = row.tradeDate ?? "";
        if (leftOutBadFrom === null || from < leftOutBadFrom) {
          leftOutBadFrom = from;
        }
        continue;
      }
      if (row.tradeDate > upTo) continue;
      usableLeftOut.push({
        tradeDate: row.tradeDate,
        cusip: row.cusip,
        maturity: row.maturityDate,
        kind: leftOutKind,
        par: new Decimal(row.directedQuantity),
      });
      continue;
    }
    if (!SOMA_COUPON_PRODUCT_TYPES.has(row.productType)) {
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
      console.log(
        "SOMA trade row unusable for the SOMA average coupon",
        row
      );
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
      "SOMA coupon rows outside the Treasury scope dropped",
      Object.fromEntries(dropped)
    );
  }
  usable.sort((a, b) => (a.tradeDate < b.tradeDate ? -1 : 1));
  usableLeftOut.sort((a, b) => (a.tradeDate < b.tradeDate ? -1 : 1));
  if (usable.length === 0) return null;

  // Par per CUSIP: exact, then as a number for the average.
  const held = new Map<string, { face: Decimal; coupon: Decimal }>();
  const maturityOf = new Map<string, string>();
  const heldOut = new Map<string, { face: Decimal; kind: "bills" | "frns" }>();
  const maturityOutOf = new Map<string, string>();
  const weeks: SomaCouponWeek[] = [];
  let next = 0;
  let nextOut = 0;
  for (
    let ms = Date.parse(SOMA_COUPON_FIRST_WEEK);
    ms <= Date.parse(upTo);
    ms += 7 * DAY_MS
  ) {
    const week = new Date(ms).toISOString().slice(0, 10);
    if (badFrom !== null && week >= badFrom) break;
    for (; next < usable.length && usable[next].tradeDate <= week; next++) {
      const { cusip, maturity, coupon, par } = usable[next];
      const sum = held.get(cusip);
      // One CUSIP is one security: its coupon and maturity never change.
      if (sum) sum.face = sum.face.plus(par);
      else held.set(cusip, { face: par, coupon });
      maturityOf.set(cusip, maturity);
    }
    for (
      ;
      nextOut < usableLeftOut.length &&
      usableLeftOut[nextOut].tradeDate <= week;
      nextOut++
    ) {
      const { cusip, maturity, kind, par } = usableLeftOut[nextOut];
      const sum = heldOut.get(cusip);
      if (sum) sum.face = sum.face.plus(par);
      else heldOut.set(cusip, { face: par, kind });
      maturityOutOf.set(cusip, maturity);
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
    const leftOut = { bills: new Decimal(0), frns: new Decimal(0) };
    for (const [cusip, { face: par, kind }] of heldOut) {
      if ((maturityOutOf.get(cusip) as string) <= week) {
        heldOut.delete(cusip);
        maturityOutOf.delete(cusip);
        continue;
      }
      leftOut[kind] = leftOut[kind].plus(par);
    }
    if (face.lte(0)) continue;
    weeks.push({
      week,
      avgCouponPct: faceCoupon.dividedBy(face).toNumber(),
      face: face.toFixed(),
      leftOut: { bills: leftOut.bills.toFixed(), frns: leftOut.frns.toFixed() },
    });
  }
  return weeks.length ? { weeks, badFrom, leftOutBadFrom } : null;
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
 * forward. The government-debt line ends at its last published month on or
 * before `asOf`. Null when no date up to `asOf` has coupon-paying
 * Treasuries, or a row the weeks could not use is dated on or before it.
 */
export function somaCouponView(
  weeks: SomaCouponWeeks,
  asOf: string,
  effr: RatePoint[] | null,
  govDebt: RatePoint[] | null
): SomaCouponView | null {
  if (weeks.badFrom !== null && weeks.badFrom <= asOf) return null;
  const byWeek = new Map(weeks.weeks.map((w) => [w.week, w]));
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
  const fed: SomaCouponPoint[] = [];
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
  const latest = fed[fed.length - 1];
  const published = new Map((effr ?? []).map((p) => [p.date, p.pct]));
  const missing: string[] = [];
  if (effr === null) {
    missing.push(
      "Fed funds target not shown: the New York Fed's rates API could not be read."
    );
  }
  if (govDebt === null) {
    missing.push(
      "All US government debt not shown: the Treasury's Fiscal Data series could not be read."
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
    govDebt: (govDebt ?? []).filter(
      (p) => p.date >= "2019-01" && p.date <= asOf
    ),
    low: { date: low.date, pct: low.pct },
    risingMonths,
    faceNow: latest.face,
    leftOut:
      weeks.leftOutBadFrom !== null && weeks.leftOutBadFrom <= asOf
        ? null
        : (byWeek.get(latest.date)?.leftOut ?? null),
    missing,
  };
}
