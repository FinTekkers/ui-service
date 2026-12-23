// US-444: /free/soma-pnl, did the Fed's Treasury portfolio make or lose
// money. Pure: the server load (src/lib/server/free-soma-pnl.ts) reads one
// ledger position search per date into SomaPnlRows, and everything on the
// page is built here from those rows.
//
// The four parts are running totals the ledger keeps (COUPON_INCOME,
// MATURITY_PROFIT_LOSS, REALIZED_PROFIT_LOSS, PROFIT_LOSS). This module only
// adds and subtracts them: a date's part is the sum over its rows, a
// period's part is its end date's less its start date's, and the result is
// the sum of the four parts. An unset measure stays null, never 0, and any
// sum it would be part of is "Not available yet". Nothing here works out a
// cost, a price or a P&L of its own. Dividing by 1e9 is only for showing $
// billions.
import {
  FED_SOURCES,
  fedFigure,
  parsePublished,
  toMillions,
  type FedFigure,
  type FedMeasure,
} from "./fedPublishedPnl";
import { weekLabel } from "./soma";

export const SOMA_PNL_FIRST_YEAR = 2011;
export const SOMA_PNL_LAST_YEAR = 2025;

/** 31 December 2010 to 2025: each year's start and end. */
export const SOMA_PNL_YEAR_ENDS: readonly string[] = Array.from(
  { length: SOMA_PNL_LAST_YEAR - SOMA_PNL_FIRST_YEAR + 2 },
  (_, i) => `${SOMA_PNL_FIRST_YEAR - 1 + i}-12-31`
);

/** The measures each date's search asks for, as MeasureProto names. */
export const SOMA_PNL_MEASURE_NAMES = [
  "COUPON_INCOME",
  "MATURITY_PROFIT_LOSS",
  "REALIZED_PROFIT_LOSS",
  "PROFIT_LOSS",
  "MARKET_VALUE",
  "ACCRUED_INTEREST",
  "DIRECTED_QUANTITY",
] as const;
export type SomaPnlMeasure = (typeof SOMA_PNL_MEASURE_NAMES)[number];

/** A position warning: an ErrorCode name, and the MeasureProto name it is
 * about ("" for the whole position). */
export interface SomaPnlWarning {
  code: string;
  measure: string;
}

/** One position row of a date's search, grouped by product type. */
export interface SomaPnlRow {
  /** A ProductTypeProto name, e.g. "TREASURY_NOTE". */
  productType: string;
  /** Dollars (DIRECTED_QUANTITY: face). null: the ledger left it unset. */
  measures: Record<SomaPnlMeasure, number | null>;
  warnings: SomaPnlWarning[];
}

export type SomaPnlDateLoad =
  | { asOf: string; ok: true; rows: SomaPnlRow[] }
  | { asOf: string; ok: false };

export interface SomaPnlPageData {
  /** The latest H.4.1 week, ISO. */
  latestWeek: string;
  /** The 16 year-ends, then the latest week. */
  dates: SomaPnlDateLoad[];
}

export type SomaPnlPartKey = "interest" | "maturity" | "sold" | "marketChange";

export interface SomaPnlPart {
  key: SomaPnlPartKey;
  label: string;
  measure: SomaPnlMeasure;
  about: string;
  color: string;
}

export const SOMA_PNL_PARTS: readonly SomaPnlPart[] = [
  {
    key: "interest",
    label: "Interest",
    measure: "COUPON_INCOME",
    about: "Coupons paid while the Fed held each security",
    color: "#5b8def",
  },
  {
    key: "maturity",
    label: "At maturity",
    measure: "MATURITY_PROFIT_LOSS",
    about:
      "Face value received, less what was paid. The Fed counts this within interest.",
    color: "#b9d0fa",
  },
  {
    key: "sold",
    label: "Sold",
    measure: "REALIZED_PROFIT_LOSS",
    about: "Sale price, less what was paid",
    color: "#e8a33d",
  },
  {
    key: "marketChange",
    label: "Change in market value",
    measure: "PROFIT_LOSS",
    about:
      "On securities still held at the end, with interest built up since the last coupon",
    color: "#1b3a7a",
  },
];

export const NOT_AVAILABLE = "Not available yet";
export const DID_NOT_LOAD = "Didn't load";
export const FED_NOT_REPORTED = "Not reported";

/** The Treasury types summed, with their names on the page. Floating-rate
 * notes are left out (FRN_TYPE); any other type is not a Treasury. */
export const SOMA_PNL_TYPES: readonly { type: string; label: string }[] = [
  { type: "TBILL", label: "Bills" },
  { type: "TREASURY_NOTE", label: "Notes" },
  { type: "TREASURY_BOND", label: "Bonds" },
  { type: "TIPS", label: "TIPS" },
];
export const FRN_TYPE = "TREASURY_FRN";

/** Why a part is missing on one date: the warning codes and the par of the
 * rows that left it unset. */
export interface SomaPnlMissing {
  asOf: string;
  codes: string[];
  parLeftOut: number;
}

export type SomaPnlAmount =
  | { ok: true; value: number }
  | { ok: false; missing: SomaPnlMissing[] };

export interface SomaPnlTypeRow {
  type: string;
  label: string;
  par: number | null;
  profitLoss: number | null;
}

export interface SomaPnlDateView {
  asOf: string;
  parts: Record<SomaPnlPartKey, SomaPnlAmount>;
  /** MARKET_VALUE less ACCRUED_INTEREST: the Fed's fair value is clean. */
  marketValue: SomaPnlAmount;
  types: SomaPnlTypeRow[];
  /** Face of the floating-rate notes left out. */
  frnPar: number;
}

/** The code for a date whose search returned no Treasury at all. */
export const NO_HOLDINGS = "NO_HOLDINGS";

const isTreasury = (row: SomaPnlRow) =>
  SOMA_PNL_TYPES.some((t) => t.type === row.productType);

/** A stale price still gives a value, so it never explains a missing one. */
const NOT_A_REASON = new Set(["STALE_PRICE"]);

/** The warning codes about `measures`, or about the whole row. */
function codesFor(row: SomaPnlRow, measures: SomaPnlMeasure[]): string[] {
  const codes: string[] = [];
  for (const w of row.warnings) {
    if (NOT_A_REASON.has(w.code)) continue;
    const about =
      w.measure === "" || (measures as string[]).includes(w.measure);
    if (about && !codes.includes(w.code)) codes.push(w.code);
  }
  return codes;
}

/** `sign` * each measure, summed over `rows`; unavailable if any row left
 * one unset. */
function sumOf(
  asOf: string,
  rows: SomaPnlRow[],
  terms: [SomaPnlMeasure, 1 | -1][]
): SomaPnlAmount {
  let value = 0;
  const missing: SomaPnlMissing = { asOf, codes: [], parLeftOut: 0 };
  let short = false;
  for (const row of rows) {
    const unset = terms.filter(([m]) => row.measures[m] === null);
    if (unset.length) {
      short = true;
      for (const code of codesFor(
        row,
        unset.map(([m]) => m)
      )) {
        if (!missing.codes.includes(code)) missing.codes.push(code);
      }
      missing.parLeftOut += row.measures.DIRECTED_QUANTITY ?? 0;
      continue;
    }
    for (const [m, sign] of terms) value += sign * (row.measures[m] as number);
  }
  return short ? { ok: false, missing: [missing] } : { ok: true, value };
}

function noHoldings(asOf: string): SomaPnlAmount {
  return {
    ok: false,
    missing: [{ asOf, codes: [NO_HOLDINGS], parLeftOut: 0 }],
  };
}

/** One date's sums, over its Treasury rows other than FRNs. */
export function somaPnlDateView(
  asOf: string,
  rows: SomaPnlRow[]
): SomaPnlDateView {
  const kept = rows.filter(isTreasury);
  const frnPar = rows
    .filter((r) => r.productType === FRN_TYPE)
    .reduce((sum, r) => sum + (r.measures.DIRECTED_QUANTITY ?? 0), 0);
  const parts = {} as Record<SomaPnlPartKey, SomaPnlAmount>;
  for (const part of SOMA_PNL_PARTS) {
    parts[part.key] = kept.length
      ? sumOf(asOf, kept, [[part.measure, 1]])
      : noHoldings(asOf);
  }
  const marketValue = kept.length
    ? sumOf(asOf, kept, [
        ["MARKET_VALUE", 1],
        ["ACCRUED_INTEREST", -1],
      ])
    : noHoldings(asOf);
  const types = SOMA_PNL_TYPES.flatMap(({ type, label }) => {
    const of = kept.filter((r) => r.productType === type);
    if (!of.length) return [];
    const total = (m: SomaPnlMeasure) =>
      of.some((r) => r.measures[m] === null)
        ? null
        : of.reduce((sum, r) => sum + (r.measures[m] as number), 0);
    return [
      {
        type,
        label,
        par: total("DIRECTED_QUANTITY"),
        profitLoss: total("PROFIT_LOSS"),
      },
    ];
  });
  return { asOf, parts, marketValue, types, frnPar };
}

/** Each loaded date's view, by date. A date that failed has none. */
export function somaPnlDateViews(
  dates: SomaPnlDateLoad[]
): Map<string, SomaPnlDateView> {
  const views = new Map<string, SomaPnlDateView>();
  for (const d of dates) {
    if (d.ok) views.set(d.asOf, somaPnlDateView(d.asOf, d.rows));
  }
  return views;
}

/** `end` less `start`; unavailable if either is. */
export function amountChange(
  start: SomaPnlAmount,
  end: SomaPnlAmount
): SomaPnlAmount {
  if (start.ok && end.ok) return { ok: true, value: end.value - start.value };
  return {
    ok: false,
    missing: [
      ...(start.ok ? [] : start.missing),
      ...(end.ok ? [] : end.missing),
    ],
  };
}

export interface SomaPnlPeriod {
  /** "all", "ytd" or the year, e.g. "2022". */
  id: string;
  /** The picker's option text. */
  label: string;
  start: string;
  end: string;
}

const yearEnd = (year: number) => `${year}-12-31`;

/** The picker's periods: 2011 to 2025, the current year to date, then each
 * year from 2025 back to 2011. A period whose start or end date failed to
 * load is left out. */
export function somaPnlPeriods(data: SomaPnlPageData): SomaPnlPeriod[] {
  const loaded = new Set(data.dates.filter((d) => d.ok).map((d) => d.asOf));
  const all: SomaPnlPeriod[] = [
    {
      id: "all",
      label: `${SOMA_PNL_FIRST_YEAR} to ${SOMA_PNL_LAST_YEAR}`,
      start: yearEnd(SOMA_PNL_FIRST_YEAR - 1),
      end: yearEnd(SOMA_PNL_LAST_YEAR),
    },
    {
      id: "ytd",
      label: `${SOMA_PNL_LAST_YEAR + 1} to date`,
      start: yearEnd(SOMA_PNL_LAST_YEAR),
      end: data.latestWeek,
    },
  ];
  for (let year = SOMA_PNL_LAST_YEAR; year >= SOMA_PNL_FIRST_YEAR; year--) {
    all.push({
      id: String(year),
      label: String(year),
      start: yearEnd(year - 1),
      end: yearEnd(year),
    });
  }
  return all.filter((p) => loaded.has(p.start) && loaded.has(p.end));
}

export interface SomaPnlResult {
  parts: Record<SomaPnlPartKey, SomaPnlAmount>;
  /** The sum of the four parts; null if any is unavailable. */
  total: number | null;
}

/** A period's four parts, each end less start, and their sum. */
export function periodResult(
  start: SomaPnlDateView,
  end: SomaPnlDateView
): SomaPnlResult {
  const parts = {} as Record<SomaPnlPartKey, SomaPnlAmount>;
  let total: number | null = 0;
  for (const { key } of SOMA_PNL_PARTS) {
    const part = amountChange(start.parts[key], end.parts[key]);
    parts[key] = part;
    total = part.ok && total !== null ? total + part.value : null;
  }
  return { parts, total };
}

const MONTH_NAMES = [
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

/** "2026-12-16" → "16 December". */
function dayMonth(iso: string): string {
  const [, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTH_NAMES[m - 1]}`;
}

/** The period in a sentence: "from 2011 to 2025", "in 2022",
 * "in 2026, to 16 December". */
export function periodPhrase(period: SomaPnlPeriod): string {
  if (period.id === "all") {
    return `from ${SOMA_PNL_FIRST_YEAR} to ${SOMA_PNL_LAST_YEAR}`;
  }
  if (period.id === "ytd") {
    return `in ${period.end.slice(0, 4)}, to ${dayMonth(period.end)}`;
  }
  return `in ${period.id}`;
}

const MINUS = "−";

/** $ billions in words: "$1,106 billion", "$15.3 billion", "$0.04 billion";
 * a true 0 is "$0 billion". No sign. */
export function billionsText(dollars: number): string {
  const b = Math.abs(dollars) / 1e9;
  if (b === 0) return "$0 billion";
  const dp = b >= 10 ? 0 : b >= 1 ? 1 : 2;
  const text = b.toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
  return `$${text} billion`;
}

/** billionsText with "+" or "−". */
export function signedBillionsText(dollars: number): string {
  const sign = dollars > 0 ? "+" : dollars < 0 ? MINUS : "";
  return `${sign}${billionsText(dollars)}`;
}

/** A table figure: $ billions to 1 decimal place, "−" for a loss. */
export function tableBillions(dollars: number, dp = 1): string {
  const text = (Math.abs(dollars) / 1e9).toLocaleString("en-US", {
    minimumFractionDigits: dp,
    maximumFractionDigits: dp,
  });
  return dollars < 0 && text !== (0).toFixed(dp) ? `${MINUS}${text}` : text;
}

/** An amount as the page shows it: signed $ billions, or Not available yet. */
export function amountText(amount: SomaPnlAmount): string {
  return amount.ok ? signedBillionsText(amount.value) : NOT_AVAILABLE;
}

/** The top sentence: "It made $540 billion from 2011 to 2025.", or that
 * the result can't be stated yet when any part is unavailable. */
export function headline(period: SomaPnlPeriod, r: SomaPnlResult): string {
  const when = periodPhrase(period);
  if (r.total === null) {
    return `The result ${when} can't be stated yet.`;
  }
  if (r.total === 0) return `It broke even ${when}.`;
  const verb = r.total > 0 ? "made" : "lost";
  return `It ${verb} ${billionsText(r.total)} ${when}.`;
}

/** The sentences under the top one, one per part, from its amount. */
export function headlineDetail(r: SomaPnlResult): string {
  const out: string[] = [];
  const missing: string[] = [];
  const gainedOrLost = (v: number) => (v < 0 ? "lost" : "gained");
  for (const part of SOMA_PNL_PARTS) {
    const a = r.parts[part.key];
    if (!a.ok) {
      missing.push(part.label);
      continue;
    }
    const v = a.value;
    if (part.key === "interest") {
      out.push(
        v < 0
          ? `Interest came to ${MINUS}${billionsText(v)}.`
          : `It earned ${billionsText(v)} of interest.`
      );
    } else if (part.key === "maturity") {
      out.push(`It ${gainedOrLost(v)} ${billionsText(v)} at maturity.`);
    } else if (part.key === "sold") {
      out.push(`It ${gainedOrLost(v)} ${billionsText(v)} on sales.`);
    } else {
      out.push(
        v < 0
          ? `What it holds lost ${billionsText(
              v
            )} in market value, which it only loses in cash if it sells.`
          : `What it holds gained ${billionsText(v)} in market value.`
      );
    }
  }
  if (missing.length) {
    const names = missing.join(", ").replace(/, ([^,]*)$/, " and $1");
    out.push(
      `${names} ${missing.length > 1 ? "aren't" : "isn't"} available yet.`
    );
  }
  return out.join(" ");
}

/** A warning code in plain words. */
export function plainReason(code: string): string {
  switch (code) {
    case "LOT_INCOMPLETE":
      return "some purchases have no recorded price or date";
    case "SECURITY_TERMS_INCOMPLETE":
      return "some securities are missing terms, such as their coupon";
    case "FRN_NO_FIXING":
      return "a floating-rate note has no rate fixing for the date";
    case "TIPS_NO_CPI":
      return "some TIPS have no inflation index (CPI-U) for the date";
    case "NO_PRICE":
      return "some securities have no price on or before the date";
    case "ZERO_COST":
      return "some holdings have no recorded cost";
    case "UNSUPPORTED_IN_VIEW":
      return "the ledger doesn't work this figure out in this view";
    case NO_HOLDINGS:
      return "the ledger has no SOMA Treasury holdings on that date";
    default:
      return "the ledger returned no figure for some securities";
  }
}

/** One plain-words note for a part that is not available. */
export interface SomaPnlMissingNote {
  label: string;
  dateLabel: string;
  /** "$312 billion" */
  par: string;
  reasons: string[];
  codes: string[];
}

/** A note for each date that leaves an unavailable part short. */
export function missingNotes(
  label: string,
  amount: SomaPnlAmount
): SomaPnlMissingNote[] {
  if (amount.ok) return [];
  return amount.missing.map((m) => ({
    label,
    dateLabel: weekLabel(m.asOf),
    par: billionsText(m.parLeftOut),
    reasons: (m.codes.length ? m.codes : [""]).map(plainReason),
    codes: m.codes,
  }));
}

/** One year of the year-by-year chart. */
export interface SomaPnlYearBar {
  year: number;
  /** Both of its year-ends loaded. */
  loaded: boolean;
  parts: Record<SomaPnlPartKey, number | null>;
  result: number | null;
}

/** 2011 to 2025, each year's four parts and result. */
export function yearBars(
  views: Map<string, SomaPnlDateView>
): SomaPnlYearBar[] {
  const bars: SomaPnlYearBar[] = [];
  for (let year = SOMA_PNL_FIRST_YEAR; year <= SOMA_PNL_LAST_YEAR; year++) {
    const start = views.get(yearEnd(year - 1));
    const end = views.get(yearEnd(year));
    const parts = {} as Record<SomaPnlPartKey, number | null>;
    if (!start || !end) {
      for (const { key } of SOMA_PNL_PARTS) parts[key] = null;
      bars.push({ year, loaded: false, parts, result: null });
      continue;
    }
    const r = periodResult(start, end);
    for (const { key } of SOMA_PNL_PARTS) {
      const a = r.parts[key];
      parts[key] = a.ok ? a.value : null;
    }
    bars.push({ year, loaded: true, parts, result: r.total });
  }
  return bars;
}

/** The year-by-year chart's sentence, from the bars. */
export function yearSentence(bars: SomaPnlYearBar[]): string {
  const out: string[] = [];
  if (
    bars.length &&
    bars.every((b) => b.parts.interest !== null && b.parts.interest > 0)
  ) {
    out.push("Interest comes in every year.");
  }
  let biggest: SomaPnlYearBar | null = null;
  for (const b of bars) {
    const v = b.parts.marketChange;
    if (v === null) continue;
    if (!biggest || Math.abs(v) > Math.abs(biggest.parts.marketChange ?? 0)) {
      biggest = b;
    }
  }
  if (!biggest) {
    out.push("The change in market value isn't available for any year yet.");
  } else {
    const v = biggest.parts.marketChange as number;
    out.push(
      `The change in market value moved most in ${biggest.year}, when it ${
        v < 0 ? "wiped out" : "added"
      } ${billionsText(v)}.`
    );
  }
  return out.join(" ");
}

export interface SomaPnlYearEndGain {
  year: number;
  /** PROFIT_LOSS at 31 December: market value less what was paid. */
  profitLoss: number | null;
}

/** Market value against cost at each year-end, 2010 to 2025. */
export function marketVsCost(
  views: Map<string, SomaPnlDateView>
): SomaPnlYearEndGain[] {
  return SOMA_PNL_YEAR_ENDS.map((asOf) => {
    const pl = views.get(asOf)?.parts.marketChange;
    return {
      year: Number(asOf.slice(0, 4)),
      profitLoss: pl?.ok ? pl.value : null,
    };
  });
}

function worthPhrase(v: number): string {
  if (v === 0) return "worth exactly what they cost";
  return `worth ${billionsText(v)} ${v < 0 ? "less" : "more"} than they cost`;
}

/** Market value against cost's sentence: the latest year-end, and five
 * years before it. */
export function marketVsCostSentence(points: SomaPnlYearEndGain[]): string {
  const latest = [...points].reverse().find((p) => p.profitLoss !== null);
  if (!latest) return "Market value against cost isn't available yet.";
  const out = [
    `The Fed ended ${latest.year} with Treasuries ${worthPhrase(
      latest.profitLoss as number
    )}.`,
  ];
  const before = points.find((p) => p.year === latest.year - 5);
  if (before && before.profitLoss !== null) {
    out.push(
      `Five years earlier they were ${worthPhrase(before.profitLoss).replace(
        / than they cost$/,
        ""
      )}.`
    );
  }
  return out.join(" ");
}

export const FRN_LEFT_OUT =
  "Floating-rate notes are left out for now: the ledger can't value them yet.";

export interface SomaPnlSplit {
  rows: SomaPnlTypeRow[];
  /** Sum of the rows' par; null if any is unset. */
  par: number | null;
  /** Sum of the rows' PROFIT_LOSS; null if any is unset. */
  profitLoss: number | null;
  sentence: string;
  frnNote: string;
}

/** The split by type for the latest week. */
export function splitByType(latest: SomaPnlDateView): SomaPnlSplit {
  const rows = latest.types;
  const sum = (pick: (r: SomaPnlTypeRow) => number | null) =>
    rows.some((r) => pick(r) === null)
      ? null
      : rows.reduce((s, r) => s + (pick(r) as number), 0);
  const par = sum((r) => r.par);
  const profitLoss = sum((r) => r.profitLoss);
  let sentence = "The gain or loss by type isn't available yet.";
  if (rows.length && par !== null && profitLoss !== null) {
    const loss = profitLoss < 0;
    // The type with the biggest share of the loss (or the gain).
    const top = rows.reduce((a, b) =>
      (loss ? b.profitLoss! < a.profitLoss! : b.profitLoss! > a.profitLoss!)
        ? b
        : a
    );
    sentence = `${top.label} are ${billionsText(
      top.par as number
    )} of the ${billionsText(par)} face value the Fed holds, and ${billionsText(
      top.profitLoss as number
    )} of the ${billionsText(profitLoss)} ${loss ? "loss" : "gain"}.`;
  }
  const frnNote = `${FRN_LEFT_OUT} The Fed held ${billionsText(
    latest.frnPar
  )} of them at face value on ${weekLabel(latest.asOf)}.`;
  return { rows, par, profitLoss, sentence, frnNote };
}

/** Ours, the Fed's and ours less the Fed's, in dollars. */
export interface SomaPnlCompareCell {
  ours: SomaPnlAmount | null;
  fed: number | null;
  gap: number | null;
}

export interface SomaPnlComparisonRow {
  year: number;
  /** Both year-ends loaded. */
  loaded: boolean;
  result: SomaPnlCompareCell;
  marketValue: SomaPnlCompareCell;
  sales: SomaPnlCompareCell;
  /** The Fed prints no sales line this year: its result leaves sales out. */
  fedSalesNotReported: boolean;
  /** The Fed prints no unrealised gain at one of the year-ends: its result
   * uses fair value less amortised cost there. */
  fedUnrealisedFromCost: boolean;
}

type FedLookup = (measure: FedMeasure, asOf: string) => FedFigure | undefined;

/** A $ millions figure in dollars; null if not reported or not filed. */
function fedDollars(
  fed: FedLookup,
  measure: FedMeasure,
  asOf: string
): number | null {
  const f = fed(measure, asOf);
  if (!f) return null;
  const millions = toMillions(f.value, f.unit);
  return millions === null ? null : millions * 1e6;
}

/** The Fed's unrealised gain at a year-end: as printed, else fair value
 * less amortised cost (2010 to 2012 print no unrealised column). */
function fedUnrealised(
  fed: FedLookup,
  asOf: string
): { value: number | null; fromCost: boolean } {
  const printed = fedDollars(fed, "treasury_unrealised_gain", asOf);
  if (printed !== null) return { value: printed, fromCost: false };
  const fair = fedDollars(fed, "treasury_fair_value", asOf);
  const cost = fedDollars(fed, "treasury_amortised_cost", asOf);
  return {
    value: fair === null || cost === null ? null : fair - cost,
    fromCost: true,
  };
}

function cell(ours: SomaPnlAmount | null, fed: number | null) {
  const gap = ours && ours.ok && fed !== null ? ours.value - fed : null;
  return { ours, fed, gap };
}

/**
 * Our figures beside the Fed's published ones, 2025 back to 2011: the
 * result for the year, the year-end market value without accrued interest,
 * and the gain or loss on sales. `ours` is null when a year-end didn't
 * load. The Fed's result is its interest income, plus its sales line when
 * printed, plus the change in its unrealised gain.
 */
export function comparisonRows(
  views: Map<string, SomaPnlDateView>,
  fed: FedLookup = fedFigure
): SomaPnlComparisonRow[] {
  const rows: SomaPnlComparisonRow[] = [];
  for (let year = SOMA_PNL_LAST_YEAR; year >= SOMA_PNL_FIRST_YEAR; year--) {
    const startIso = yearEnd(year - 1);
    const endIso = yearEnd(year);
    const start = views.get(startIso);
    const end = views.get(endIso);
    const r = start && end ? periodResult(start, end) : null;
    const ourResult: SomaPnlAmount | null = r
      ? r.total === null
        ? {
            ok: false,
            missing: SOMA_PNL_PARTS.flatMap(({ key }) => {
              const a = r.parts[key];
              return a.ok ? [] : a.missing;
            }),
          }
        : { ok: true, value: r.total }
      : null;

    const interest = fedDollars(fed, "treasury_interest_income", endIso);
    const sales = fedDollars(fed, "treasury_realised_gain", endIso);
    const u0 = fedUnrealised(fed, startIso);
    const u1 = fedUnrealised(fed, endIso);
    let fedResult: number | null = null;
    if (interest !== null && u0.value !== null && u1.value !== null) {
      fedResult = interest + u1.value - u0.value;
      if (sales !== null) fedResult += sales;
    }

    rows.push({
      year,
      loaded: Boolean(start && end),
      result: cell(ourResult, fedResult),
      marketValue: cell(
        end ? end.marketValue : null,
        fedDollars(fed, "treasury_fair_value", endIso)
      ),
      sales: cell(r ? r.parts.sold : null, sales),
      fedSalesNotReported: sales === null,
      fedUnrealisedFromCost: u0.fromCost || u1.fromCost,
    });
  }
  return rows;
}

/** "2011, 2012 and 2014". */
export function yearList(years: number[]): string {
  const sorted = [...years].sort((a, b) => a - b).map(String);
  return sorted.length > 1
    ? `${sorted.slice(0, -1).join(", ")} and ${sorted[sorted.length - 1]}`
    : sorted.join("");
}

/** One grouped note under the comparison table. */
export interface SomaPnlCompareNote {
  text: string;
  codes: string[];
  /** A source to read, shown after the text. */
  link?: { label: string; href: string };
}

/** US-457: our recalculation of the 2011 and 2012 gains on sales on the
 * Fed's cost method (average cost by issue, premiums and discounts written
 * down, TIPS inflation counted as interest; its 2012 combined statements,
 * accounting policies), in dollars. Worked out offline from the same sales:
 * fixed text, not computed here. */
export const FED_METHOD_SALES: Readonly<Record<2011 | 2012, number>> = {
  2011: 2.13e9,
  2012: 13.84e9,
};

const FED_METHOD_LINK = {
  label: "Fed combined statements, 2012: accounting policies",
  href: FED_SOURCES.find((s) => s.id === "board-2012")!.url,
};

/** Why our 2011 and 2012 gains on sales are above the Fed's: the cost
 * method. Only when both years' figures are ours and above the Fed's. */
function costMethodNote(
  rows: SomaPnlComparisonRow[]
): SomaPnlCompareNote | null {
  const ours: Partial<Record<2011 | 2012, number>> = {};
  for (const year of [2011, 2012] as const) {
    const sales = rows.find((r) => r.year === year)?.sales;
    if (!sales?.ours?.ok || sales.fed === null) return null;
    if (sales.ours.value <= sales.fed) return null;
    ours[year] = sales.ours.value;
  }
  const t = (v: number) => tableBillions(v, 2);
  return {
    text: `Our gains on sales for 2011 and 2012 are above the Fed's because we use a different cost method. We count what was paid for the oldest holding first. The Fed uses average cost for each issue, writes premiums and discounts down over time, and counts TIPS inflation as interest. Ours: ${t(
      ours[2011]!
    )} for 2011 and ${t(
      ours[2012]!
    )} for 2012. Our recalculation of the same sales on the Fed's method: ${t(
      FED_METHOD_SALES[2011]
    )} and ${t(FED_METHOD_SALES[2012])}. $ billions.`,
    codes: [],
    link: FED_METHOD_LINK,
  };
}

/** The comparison's notes, worked out from its rows: our unavailable
 * figures grouped by column and reason, the Fed's missing sales lines and
 * its year-ends without an unrealised column, and the FRNs left out of our
 * market value. */
export function comparisonNotes(
  rows: SomaPnlComparisonRow[],
  views: Map<string, SomaPnlDateView>
): SomaPnlCompareNote[] {
  const notes: SomaPnlCompareNote[] = [];
  const columns: [string, (r: SomaPnlComparisonRow) => SomaPnlCompareCell][] = [
    ["Our result for the year", (r) => r.result],
    ["Our year-end market value", (r) => r.marketValue],
    ["Our gain or loss on sales", (r) => r.sales],
  ];
  for (const [name, pick] of columns) {
    const byCode = new Map<string, number[]>();
    for (const row of rows) {
      const ours = pick(row).ours;
      if (!ours || ours.ok) continue;
      const codes = [...new Set(ours.missing.flatMap((m) => m.codes))];
      for (const code of codes.length ? codes : [""]) {
        const years = byCode.get(code) ?? [];
        if (!years.includes(row.year)) years.push(row.year);
        byCode.set(code, years);
      }
    }
    for (const [code, years] of byCode) {
      notes.push({
        text: `${name} isn't available yet for ${yearList(
          years
        )}: ${plainReason(code)}.`,
        codes: code ? [code] : [],
      });
    }
  }
  const costMethod = costMethodNote(rows);
  if (costMethod) notes.push(costMethod);
  const failed = rows.filter((r) => !r.loaded).map((r) => r.year);
  if (failed.length) {
    notes.push({
      text: `${yearList(failed)}: a year-end didn't load, so our figures for ${
        failed.length > 1 ? "those years" : "that year"
      } are missing.`,
      codes: [],
    });
  }
  const noSales = rows.filter((r) => r.fedSalesNotReported).map((r) => r.year);
  if (noSales.length) {
    notes.push({
      text: `The Fed's statements for ${yearList(
        noSales
      )} print no line for gains or losses on Treasury sales, so its result for those years leaves sales out.`,
      codes: [],
    });
  }
  const fromCost = rows
    .filter((r) => r.fedUnrealisedFromCost)
    .map((r) => r.year);
  if (fromCost.length) {
    notes.push({
      text: `For ${yearList(
        fromCost
      )}, the Fed's statements print no unrealised gain at one of the year-ends, so its result uses fair value less amortised cost there.`,
      codes: [],
    });
  }
  const lastEnd = views.get(yearEnd(SOMA_PNL_LAST_YEAR));
  if (lastEnd && lastEnd.frnPar > 0) {
    notes.push({
      text: `Our market value leaves out floating-rate notes: ${billionsText(
        lastEnd.frnPar
      )} at face value at the end of ${SOMA_PNL_LAST_YEAR}. The Fed's includes them.`,
      codes: [],
    });
  }
  return notes;
}

/** A published figure in $ billions as printed, e.g. "(147.7)" → 147.7
 * billion dollars, signed. Throws on a missing figure: the page's notes
 * need it. */
function publishedDollars(measure: FedMeasure, asOf: string): number {
  const f = fedFigure(measure, asOf);
  const v = f ? parsePublished(f.value) : null;
  if (!f || v === null) throw new Error(`No Fed figure ${measure} ${asOf}`);
  return v * (f.unit === "USD_billions" ? 1e9 : 1e6);
}

export interface SomaPnlCountNote {
  title: string;
  body: string;
}

/** "What this does and doesn't count": paper versus cash loss, the Fed's
 * funding cost and its MBS, each Fed figure labelled as the Fed's. */
export function countNotes(): SomaPnlCountNote[] {
  const funding = publishedDollars("funding_cost", "2025-12-31");
  const net = publishedDollars("soma_net_income", "2025-12-31");
  const mbs = publishedDollars("mbs", "2025-12-31");
  return [
    {
      title: "A drop in market value isn't cash lost",
      body: "If the Fed holds a bond until it matures, it gets face value back. A fall in price only becomes a cash loss if it sells.",
    },
    {
      title: "The Fed's own interest bill is left out",
      body: `The Fed pays banks interest on the money that funds these holdings. We leave that funding cost out. In 2025 the New York Fed put it at ${billionsText(
        funding
      )}, which took the whole portfolio's net income to ${
        net < 0 ? "a loss" : "a gain"
      } of ${billionsText(
        net
      )}. Those are the New York Fed's figures, not ours.`,
    },
    {
      title: "Mortgage bonds are left out",
      body: `The Fed also holds agency mortgage-backed securities. It reported those as worth ${billionsText(
        mbs
      )} ${
        mbs < 0 ? "less" : "more"
      } than cost at the end of 2025. That is the Fed's figure, not ours.`,
    },
  ];
}

/** The comparison's source links. */
export const SOMA_PNL_SOURCES: readonly { label: string; href: string }[] = [
  {
    label: "Fed audited statements, 2025",
    href: FED_SOURCES.find((s) => s.id === "board-2025")!.url,
  },
  {
    label: "New York Fed annual report, 2025",
    href: FED_SOURCES.find((s) => s.id === "nyfed-soma-2025")!.url,
  },
];

/** What the page computes beyond the samples' positions. */
export const SOMA_PNL_CODE_NOTE =
  "The page adds up the four parts over Treasury types, leaving out floating-rate notes, and takes each period's start date from its end date. These samples stop at the raw positions.";
