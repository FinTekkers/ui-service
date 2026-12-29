/**
 * US-507: /free/treasury-book-yield's SOMA book yield, from the ledger's SOMA
 * trades by TRADE_DATE (one Transaction search; the search and its cache
 * live in free-soma-coupon.ts and soma-cache.ts, and the two public
 * series in rates-public.ts). It replaces US-505's average coupon, which
 * is removed, not kept beside this.
 *
 * Each purchase of a bill, note or bond gives one yield at the price paid
 * on the trade date: notes and bonds a semi-annual street-convention
 * yield from the coupon and maturity, bills the Treasury investment
 * (bond-equivalent) rate from the price per 100. A purchase stored at
 * exactly 100 has no known price: it stays in the face held, so sales
 * stay pro rata, but out of the average. TIPS, floating-rate notes and
 * mortgage securities are out of scope; the first two are summed as face
 * left out of the line.
 *
 * Lots are taken per security CUSIP in trade-date order. A sale shrinks
 * every held lot of that CUSIP by the same share; a maturity date on or
 * before the week drops the CUSIP. Each purchase's yield is worked out
 * once, then trades and Wednesdays are walked together in date order:
 * about 25k trades are never rescanned per week.
 * At each H.4.1 Wednesday from 2019-01-02 the face-weighted average over
 * the priced face is read off, with the share of face covered. The page
 * gets one point per month: each month's last Wednesday before the
 * page's month, then the page's week itself. Only percentages, faces and
 * counts leave this module, plus US-509's latest holdings per CUSIP,
 * which the server load turns into projection points and never sends
 * to the client.
 *
 * Nothing is filled in: a row the maths cannot use blanks the weeks from
 * its trade date on (a bad row in 2026 can't blank a 2019 week), and a
 * left-out row the face can't use blanks only the left-out figure.
 */
import Decimal from "decimal.js";
import type {
  RatePoint,
  SomaBookYieldPoint,
  SomaBookYieldView,
} from "$lib/free/soma";
import type { ProjectionHolding } from "./bookYieldProjection";

/** The first week the chart covers: January 2019's first Wednesday.
 * Trades before it still count towards it. */
export const SOMA_BOOK_YIELD_FIRST_WEEK = "2019-01-02";

/** The Treasury types the SOMA line averages. Defined once, here: a type
 * missing from this set is silently left out of the average. */
export const SOMA_BOOK_YIELD_PRODUCT_TYPES = new Set([
  "TBILL",
  "TREASURY_NOTE",
  "TREASURY_BOND",
]);

/** Types with face but no place in the line, to their left-out face key:
 * summed per CUSIP and aged out at maturity like in-scope rows, but never
 * averaged in. Defined once, here. */
export const SOMA_LEFT_OUT_PRODUCT_TYPES = new Map<string, "tips" | "frns">([
  ["TIPS", "tips"],
  ["TREASURY_FRN", "frns"],
]);

/** The transaction types the sweep understands, as the loader names them.
 * The loader searches BUY and SELL only, so those are the only types
 * the sweep sees; the maturity date on the security drops matured
 * holdings. Anything else blanks the weeks from its date, never
 * skipped silently. */
const SOMA_TRADE_BUY = "BUY";
const SOMA_TRADE_SELL = "SELL";

/** A stored price of exactly 100 has no known price (about 1.2% of
 * today's face): left out of the average, never counted at a yield. */
const UNKNOWN_PRICE = new Decimal(100);

const DAY_MS = 24 * 60 * 60 * 1000;

/** One trade of the book-yield search, as the loader read it. */
export interface SomaTradeRow {
  /** ISO date. */
  tradeDate: string | null;
  /** The transaction type's name: BUY or SELL. */
  transactionType: string | null;
  /** The product type's name; null when the row's security could not be
   * read, so the row cannot be put in scope. */
  productType: string | null;
  /** The security's CUSIP; null when its security has none. */
  cusip: string | null;
  /** ISO date, from the security. */
  maturityDate: string | null;
  /** US-509: the original issue date, ISO, from the security; null when
   * the row's security could not be read, so the projection cannot use
   * it. */
  issueDate: string | null;
  /** The coupon in percent, as the ledger sends it; null when missing or
   * when the type (bills) has none. */
  couponPct: string | null;
  /** The price paid per 100, as the ledger sends it; null when missing. */
  price: string | null;
  /** Dollars of face, unsigned: the loader takes the absolute value. */
  quantity: string | null;
}

/** One H.4.1 Wednesday's SOMA bills, notes and bonds. */
export interface SomaBookYieldWeek {
  /** ISO date, a Wednesday. */
  week: string;
  /** Face-weighted book yield, %, at full precision; null when no priced
   * face is held. */
  avgYieldPct: number | null;
  /** Dollars of face held, exact. */
  face: string;
  /** The priced share of the face held, %; null when no face is held. */
  coveredPct: number | null;
  /** Dollars of face left out of the line that week, exact, by type. */
  leftOut: { tips: string; frns: string };
}

/** Every week's book yield, the trade date of the earliest row that could
 * not be used ("" when one had no trade date): no week on or after it has
 * a value; and the same for the earliest unusable TIPS or floating-rate
 * row, which blanks only the left-out figure. US-509: and the latest
 * week's bills, notes and bonds per CUSIP, for the yield projection. */
export interface SomaBookYieldWeeks {
  weeks: SomaBookYieldWeek[];
  badFrom: string | null;
  leftOutBadFrom: string | null;
  /** US-509: each held CUSIP's priced face, face-weighted lot yield and
   * dates at the last week; null when a held CUSIP has no issue date,
   * when `badFrom` is set, or when no priced face is held. TIPS,
   * floating-rate notes and purchases with no known price are left out. */
  latestHoldings: ProjectionHolding[] | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;

function isLeapYear(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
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

/** Whole days from `a` to `b` (ISO dates). */
function daysBetweenISO(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
}

/** An ISO date shifted by `days` days. */
function addDaysISO(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** US-513: the bill terms, in days, a Treasury auction bill can have. */
export const BILL_TERMS_DAYS = [28, 42, 56, 91, 119, 182, 364] as const;

/**
 * US-513: the settlement date for a TBILL bought on `trade` and maturing
 * on `maturity` (both ISO). The Fed's bill purchases are stored on the
 * Wednesday of the weekly snapshot, but their price is the auction's,
 * which settled up to six days earlier. Pass 1 takes the smallest shift
 * back, 0 to 6 days, that leaves exactly a standard term to maturity;
 * pass 2 takes the smallest shift that leaves a standard term give or
 * take a day, for holidays. With neither in reach the trade date is kept.
 * Never throws: an unreadable date keeps the trade date, and the caller
 * prices it as before.
 */
export function billSettlementDate(trade: string, maturity: string): string {
  if (
    !Number.isFinite(Date.parse(trade)) ||
    !Number.isFinite(Date.parse(maturity))
  ) {
    return trade;
  }
  const terms = new Set<number>(BILL_TERMS_DAYS);
  const nearTerm = (days: number): boolean => {
    for (const term of BILL_TERMS_DAYS) {
      if (Math.abs(days - term) <= 1) return true;
    }
    return false;
  };
  const candidates: string[] = [];
  for (let shift = 0; shift <= 6; shift++) {
    candidates.push(addDaysISO(trade, -shift));
  }
  for (const candidate of candidates) {
    if (terms.has(daysBetweenISO(candidate, maturity))) return candidate;
  }
  for (const candidate of candidates) {
    if (nearTerm(daysBetweenISO(candidate, maturity))) return candidate;
  }
  return trade;
}

/**
 * A bill's day-count basis: 366 when a 29 February falls within the 12
 * months after `settle` (exclusive of the trade date, inclusive of the
 * date a year on), else 365. The Treasury's rule runs from the issue
 * date, but a SOMA bill settles on its auction settlement date
 * (billSettlementDate), so this rule runs from the settlement date
 * instead.
 */
function billBasis(settle: string): number {
  const end = addMonthsISO(settle, 12);
  const fromYear = Number(settle.slice(0, 4));
  const toYear = Number(end.slice(0, 4));
  for (let year = fromYear; year <= toYear; year++) {
    if (!isLeapYear(year)) continue;
    const feb29 = `${year}-02-29`;
    if (feb29 > settle && feb29 <= end) return 366;
  }
  return 365;
}

/**
 * A bill's bond-equivalent (investment) yield, %, at a price per 100 (not
 * a discount rate), settling on `settle` and maturing on `maturity`. Up
 * to 182 days the simple formula holds: (100 - P)/P x B/d. Beyond it
 * the Treasury quadratic a*i^2 + b*i + c = 0, with a = d/(2B) - 0.25,
 * b = d/B and c = (P - 100)/P; when a is 0 (a 183-day bill with B =
 * 366), i = -c/b. B is billBasis(settle). Throws when the yield cannot
 * be worked out.
 */
export function billInvestmentYield(
  price: Decimal,
  settle: string,
  maturity: string
): number {
  const days = daysBetweenISO(settle, maturity);
  const clean = price.toNumber();
  if (!(days > 0)) {
    throw new Error(`bill maturing on or before settlement: ${settle}`);
  }
  if (!(clean > 0)) {
    throw new Error(`bill with no positive price: ${price.toString()}`);
  }
  const basis = billBasis(settle);
  if (days <= 182) {
    return ((100 - clean) / clean) * (basis / days) * 100;
  }
  const a = days / (2 * basis) - 0.25;
  const b = days / basis;
  const c = (clean - 100) / clean;
  if (a === 0) {
    return (-c / b) * 100;
  }
  const discriminant = b * b - 4 * a * c;
  if (!(discriminant >= 0)) {
    throw new Error(`bill yield has no solution at ${price.toString()}`);
  }
  return ((-b + Math.sqrt(discriminant)) / (2 * a)) * 100;
}

/**
 * A note or bond's semi-annual street-convention yield, %, at a clean
 * price per 100, settling on the trade date. Coupon dates are counted
 * back from maturity; accrued interest is actual/actual on the current
 * period, added to the clean price; in the final period simple interest
 * holds, so the yield is exact. Otherwise the yield is solved by
 * bisection to 1e-10. Throws when the yield cannot be worked out.
 */
export function streetYield(
  cleanPrice: Decimal,
  couponPct: Decimal,
  settle: string,
  maturity: string
): number {
  if (!(settle < maturity)) {
    throw new Error(`note or bond maturing on or before settlement: ${settle}`);
  }
  const clean = cleanPrice.toNumber();
  const coupon = couponPct.toNumber();
  if (!(clean > 0)) {
    throw new Error(
      `note or bond with no positive price: ${cleanPrice.toString()}`
    );
  }
  if (!Number.isFinite(coupon) || coupon < 0) {
    throw new Error(
      `note or bond with no usable coupon: ${couponPct.toString()}`
    );
  }
  // Each coupon date is counted from the maturity, not from the
  // previous date, so month ends are kept (31 Aug, 28 Feb, 31 Aug).
  const dates: string[] = [];
  let previous = maturity;
  for (let k = 0; k < 240; k++) {
    const date = addMonthsISO(maturity, -6 * k);
    if (date <= settle) {
      previous = date;
      break;
    }
    dates.push(date);
  }
  const next = dates[dates.length - 1];
  const periods = dates.length;
  const periodDays = daysBetweenISO(previous, next);
  const remaining = daysBetweenISO(settle, next) / periodDays;
  const halfCoupon = coupon / 2;
  const dirty = clean + halfCoupon * (1 - remaining);
  if (periods === 1) {
    return ((2 * ((100 + halfCoupon) / dirty - 1)) / remaining) * 100;
  }
  const presentValue = (yieldDecimal: number): number => {
    const discount = 1 / (1 + yieldDecimal / 2);
    let value = 0;
    let factor = Math.pow(discount, remaining);
    for (let k = 0; k < periods; k++) {
      value += (k === periods - 1 ? 100 + halfCoupon : halfCoupon) * factor;
      factor *= discount;
    }
    return value;
  };
  // The value falls as the yield rises. Below -2 the discount turns
  // negative, so the bracket starts just above it; the top doubles until
  // the value drops under the dirty price.
  let low = -1.9999;
  let high = 1;
  for (let i = 0; i < 100 && presentValue(high) >= dirty; i++) {
    high *= 2;
    if (i === 99) throw new Error("note or bond yield is out of range");
  }
  for (let i = 0; i < 200 && high - low > 1e-10; i++) {
    const mid = (low + high) / 2;
    if (presentValue(mid) >= dirty) low = mid;
    else high = mid;
  }
  return ((low + high) / 2) * 100;
}

/**
 * One purchase's yield to maturity, %: the bill investment rate for a
 * TBILL, the street yield for a note or bond. A bill settles on its
 * auction settlement date (billSettlementDate); a note or bond settles
 * on the trade date. Null when the price is stored at exactly 100,
 * which has no known price. Throws when a purchase with any other price
 * cannot be priced (no trade date, no maturity, no note/bond coupon, no
 * positive price, or settlement on or after maturity): the caller blanks
 * the weeks from its date, and nothing is filled in.
 */
export function purchaseYield(row: SomaTradeRow): number | null {
  if (row.price === null) {
    throw new Error("purchase without a price");
  }
  const price = new Decimal(row.price);
  if (price.equals(UNKNOWN_PRICE)) return null;
  if (!row.tradeDate || !row.maturityDate) {
    throw new Error("purchase without a trade date or maturity");
  }
  if (row.productType === "TBILL") {
    return billInvestmentYield(
      price,
      billSettlementDate(row.tradeDate, row.maturityDate),
      row.maturityDate
    );
  }
  if (row.couponPct === null) {
    throw new Error("note or bond purchase without a coupon");
  }
  return streetYield(
    price,
    new Decimal(row.couponPct),
    row.tradeDate,
    row.maturityDate
  );
}

type InScopeEvent =
  | {
      kind: "BUY";
      tradeDate: string;
      cusip: string;
      maturity: string;
      issueDate: string | null;
      face: Decimal;
      yieldPct: number | null;
    }
  | { kind: "SELL"; tradeDate: string; cusip: string; face: Decimal };

type LeftOutEvent = {
  kind: "FLOW";
  tradeDate: string;
  cusip: string;
  maturity: string;
  leftOut: "tips" | "frns";
  face: Decimal;
};

interface Lot {
  face: Decimal;
  yieldPct: number | null;
}

/**
 * The SOMA bills, notes and bonds' face-weighted book yield at every
 * Wednesday from SOMA_BOOK_YIELD_FIRST_WEEK to `upTo`, and the TIPS' and
 * floating-rate notes' face left out. Each purchase's yield is worked
 * out once, in trade-date order; a sale scales every held lot of its
 * CUSIP by the same share; a maturity on or before the week drops the
 * CUSIP. Zero-quantity rows are skipped, whatever they lack. An
 * in-scope row with no trade
 * date, quantity, CUSIP or maturity, with an unknown transaction type,
 * or a purchase whose yield cannot be worked out (no price, no
 * note/bond coupon, or no solution) is never filled in: the weeks from
 * its trade date on are left out. A TIPS or floating-rate row with no
 * trade date, quantity, CUSIP or maturity, or an unknown type, blanks
 * only the left-out figure from its trade date on. A row with no
 * product type cannot be put in scope at all, so it blanks the weeks.
 * Null when no week holds priced face.
 */
export function somaBookYieldWeeks(
  rows: SomaTradeRow[],
  upTo: string
): SomaBookYieldWeeks | null {
  let badFrom: string | null = null;
  let leftOutBadFrom: string | null = null;
  const dropped = new Map<string, number>();
  const usable: InScopeEvent[] = [];
  const usableLeftOut: LeftOutEvent[] = [];

  const markBad = (row: SomaTradeRow) => {
    console.log("SOMA trade row unusable for the SOMA book yield", row);
    const from = row.tradeDate ?? "";
    if (badFrom === null || from < badFrom) badFrom = from;
  };
  const markLeftOutBad = (row: SomaTradeRow) => {
    console.log(
      "SOMA trade row unusable for the book yield line's left-out face",
      row
    );
    const from = row.tradeDate ?? "";
    if (leftOutBadFrom === null || from < leftOutBadFrom) {
      leftOutBadFrom = from;
    }
  };

  for (const row of rows) {
    let face: Decimal | null = null;
    try {
      if (row.quantity !== null) {
        face = new Decimal(row.quantity).abs();
        if (face.isZero()) continue;
      }
    } catch {
      face = null;
    }
    if (row.productType === null) {
      markBad(row);
      continue;
    }
    const leftOutKind = SOMA_LEFT_OUT_PRODUCT_TYPES.get(row.productType);
    if (leftOutKind) {
      if (
        !row.tradeDate ||
        !row.cusip ||
        !row.maturityDate ||
        face === null ||
        (row.transactionType !== SOMA_TRADE_BUY &&
          row.transactionType !== SOMA_TRADE_SELL)
      ) {
        markLeftOutBad(row);
        continue;
      }
      if (row.tradeDate > upTo) continue;
      usableLeftOut.push({
        kind: "FLOW",
        tradeDate: row.tradeDate,
        cusip: row.cusip,
        maturity: row.maturityDate,
        leftOut: leftOutKind,
        face: row.transactionType === SOMA_TRADE_SELL ? face.negated() : face,
      });
      continue;
    }
    if (!SOMA_BOOK_YIELD_PRODUCT_TYPES.has(row.productType)) {
      dropped.set(row.productType, (dropped.get(row.productType) ?? 0) + 1);
      continue;
    }
    if (
      !row.tradeDate ||
      !row.cusip ||
      !row.maturityDate ||
      face === null ||
      (row.transactionType !== SOMA_TRADE_BUY &&
        row.transactionType !== SOMA_TRADE_SELL)
    ) {
      markBad(row);
      continue;
    }
    if (row.tradeDate > upTo) continue;
    if (row.transactionType === SOMA_TRADE_SELL) {
      usable.push({
        kind: "SELL",
        tradeDate: row.tradeDate,
        cusip: row.cusip,
        face,
      });
      continue;
    }
    try {
      usable.push({
        kind: "BUY",
        tradeDate: row.tradeDate,
        cusip: row.cusip,
        maturity: row.maturityDate,
        issueDate: row.issueDate,
        face,
        yieldPct: purchaseYield(row),
      });
    } catch {
      markBad(row);
    }
  }
  if (dropped.size > 0) {
    console.log(
      "SOMA book-yield rows outside the bill, note and bond scope dropped",
      Object.fromEntries(dropped)
    );
  }
  usable.sort((a, b) =>
    a.tradeDate < b.tradeDate ? -1 : a.tradeDate > b.tradeDate ? 1 : 0
  );
  usableLeftOut.sort((a, b) =>
    a.tradeDate < b.tradeDate ? -1 : a.tradeDate > b.tradeDate ? 1 : 0
  );

  const held = new Map<
    string,
    { lots: Lot[]; maturity: string; issueDate: string | null }
  >();
  const heldOut = new Map<
    string,
    { face: Decimal; kind: "tips" | "frns"; maturity: string }
  >();
  const weeks: SomaBookYieldWeek[] = [];
  let next = 0;
  let nextOut = 0;
  let ignoredSales = 0;
  for (
    let ms = Date.parse(SOMA_BOOK_YIELD_FIRST_WEEK);
    ms <= Date.parse(upTo);
    ms += 7 * DAY_MS
  ) {
    const week = new Date(ms).toISOString().slice(0, 10);
    // badFrom is only assigned inside markBad, so this flow still sees
    // null: the assertion keeps the comparison from narrowing to never.
    if (badFrom !== null && week >= (badFrom as string)) break;
    for (; next < usable.length && usable[next].tradeDate <= week; next++) {
      const event = usable[next];
      if (event.kind === "BUY") {
        const entry = held.get(event.cusip);
        // One CUSIP is one security: its maturity and original issue
        // date never change.
        if (entry)
          entry.lots.push({ face: event.face, yieldPct: event.yieldPct });
        else
          held.set(event.cusip, {
            lots: [{ face: event.face, yieldPct: event.yieldPct }],
            maturity: event.maturity,
            issueDate: event.issueDate,
          });
      } else {
        const entry = held.get(event.cusip);
        const heldFace = entry
          ? entry.lots.reduce((sum, lot) => sum.plus(lot.face), new Decimal(0))
          : new Decimal(0);
        if (heldFace.lte(0)) {
          // A sale with nothing held: nothing to shrink, so it is
          // ignored, never spread over other securities.
          ignoredSales++;
          continue;
        }
        const keep = Decimal.max(
          0,
          new Decimal(1).minus(event.face.dividedBy(heldFace))
        );
        for (const lot of entry!.lots) lot.face = lot.face.times(keep);
      }
    }
    for (
      ;
      nextOut < usableLeftOut.length &&
      usableLeftOut[nextOut].tradeDate <= week;
      nextOut++
    ) {
      const event = usableLeftOut[nextOut];
      const entry = heldOut.get(event.cusip);
      if (entry) entry.face = entry.face.plus(event.face);
      else
        heldOut.set(event.cusip, {
          face: event.face,
          kind: event.leftOut,
          maturity: event.maturity,
        });
    }
    let face = new Decimal(0);
    let pricedFace = new Decimal(0);
    let faceYield = new Decimal(0);
    for (const [cusip, entry] of held) {
      if (entry.maturity <= week) {
        // Matured: out of this week and every later one.
        held.delete(cusip);
        continue;
      }
      for (const lot of entry.lots) {
        face = face.plus(lot.face);
        if (lot.yieldPct !== null) {
          pricedFace = pricedFace.plus(lot.face);
          faceYield = faceYield.plus(lot.face.times(lot.yieldPct));
        }
      }
    }
    const leftOut = { tips: new Decimal(0), frns: new Decimal(0) };
    for (const [cusip, entry] of heldOut) {
      if (entry.maturity <= week) {
        heldOut.delete(cusip);
        continue;
      }
      leftOut[entry.kind] = leftOut[entry.kind].plus(entry.face);
    }
    weeks.push({
      week,
      avgYieldPct: pricedFace.gt(0)
        ? faceYield.dividedBy(pricedFace).toNumber()
        : null,
      face: face.toFixed(),
      coveredPct: face.gt(0)
        ? pricedFace.dividedBy(face).times(100).toNumber()
        : null,
      leftOut: { tips: leftOut.tips.toFixed(), frns: leftOut.frns.toFixed() },
    });
  }
  if (ignoredSales > 0) {
    console.log(
      `SOMA book yield ignored ${ignoredSales} sale(s) with nothing held`
    );
  }
  if (!weeks.some((w) => w.avgYieldPct !== null)) return null;
  return { weeks, badFrom, leftOutBadFrom, latestHoldings: holdingsOf() };

  /** US-509: the CUSIPs still held, with priced face only: matured ones
   * left `held` above. Null when a held CUSIP has no issue date, when
   * `badFrom` is set, or when no priced face is held. */
  function holdingsOf(): ProjectionHolding[] | null {
    if (badFrom !== null) return null;
    const out: ProjectionHolding[] = [];
    for (const [cusip, entry] of held) {
      let face = new Decimal(0);
      let faceYield = new Decimal(0);
      for (const lot of entry.lots) {
        if (lot.yieldPct === null) continue;
        face = face.plus(lot.face);
        faceYield = faceYield.plus(lot.face.times(lot.yieldPct));
      }
      if (!face.gt(0)) continue;
      if (!entry.issueDate) return null;
      out.push({
        cusip,
        face: face.toNumber(),
        yieldPct: faceYield.dividedBy(face).toNumber(),
        issueDate: entry.issueDate,
        maturityDate: entry.maturity,
      });
    }
    out.sort((a, b) => (a.cusip < b.cusip ? -1 : a.cusip > b.cusip ? 1 : 0));
    return out.length ? out : null;
  }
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
 * unrounded yields. A date with no week, or a week with no priced face,
 * is left out, never carried forward. The marketable line ends at its
 * last published month on or before `asOf`. Null when no date up to
 * `asOf` has priced face, or a row the weeks could not use is dated on
 * or before it.
 */
export function somaBookYieldView(
  weeks: SomaBookYieldWeeks,
  asOf: string,
  effr: RatePoint[] | null,
  marketable: RatePoint[] | null
): SomaBookYieldView | null {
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
  const fed: SomaBookYieldPoint[] = [];
  const raw: number[] = [];
  for (const date of dates) {
    const week = byWeek.get(date);
    if (!week || week.avgYieldPct === null || week.coveredPct === null) {
      continue;
    }
    fed.push({
      date,
      pct: round2(week.avgYieldPct),
      face: week.face,
      coveredPct: round1(week.coveredPct),
    });
    raw.push(week.avgYieldPct);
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
  // Rounded once, here, so the tile, the sentence and the chart always
  // read the same: a published 3.355 is 3.36 everywhere, never 3.35 in
  // one place (toFixed) and 3.36 in another (round).
  const marketableLine = (marketable ?? [])
    .filter((p) => p.date >= "2019-01" && p.date <= asOf)
    .map((p) => ({ date: p.date, pct: round2(p.pct) }));
  const missing: string[] = [];
  if (effr === null) {
    missing.push(
      "Fed funds target not shown: the New York Fed's rates API could not be read."
    );
  }
  if (marketable === null) {
    missing.push(
      "Treasury marketable debt not shown: the Treasury's Fiscal Data series could not be read."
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
    marketable: marketableLine,
    marketableNow: marketableLine[marketableLine.length - 1] ?? null,
    low: { date: low.date, pct: low.pct },
    risingMonths,
    faceNow: latest.face,
    coveredPctNow: latest.coveredPct,
    leftOut:
      weeks.leftOutBadFrom !== null && weeks.leftOutBadFrom <= asOf
        ? null
        : byWeek.get(latest.date)?.leftOut ?? null,
    missing,
  };
}
