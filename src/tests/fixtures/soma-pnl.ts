/**
 * US-444: /free/soma-pnl rows with stated numbers, in whole $ billions so
 * every expected figure in the tests is worked out by hand.
 *
 * Every year-end y (k = y - 2010) holds Notes and Bonds, and an FRN the
 * page leaves out:
 * - Notes: COUPON_INCOME (10 + 10k), MATURITY_PROFIT_LOSS (1 + k),
 *   REALIZED_PROFIT_LOSS (-2 + 2k), PROFIT_LOSS NOTE_PL[k],
 *   MARKET_VALUE 100, ACCRUED_INTEREST 1, face 95.
 * - Bonds: COUPON_INCOME (5 + 5k), MATURITY_PROFIT_LOSS 0,
 *   REALIZED_PROFIT_LOSS k, PROFIT_LOSS BOND_PL[k], MARKET_VALUE 50,
 *   ACCRUED_INTEREST 0.5, face 50.
 * - FRN: every part unset (FRN_NO_FIXING), face 7.
 * The latest week repeats 2025's rows with Notes' COUPON_INCOME 170.
 */
import {
  SOMA_PNL_MEASURE_NAMES,
  SOMA_PNL_YEAR_ENDS,
  type SomaPnlDateLoad,
  type SomaPnlMeasure,
  type SomaPnlPageData,
  type SomaPnlRow,
  type SomaPnlWarning,
} from "$lib/free/somaPnl";

export const B = 1e9;
export const LATEST_WEEK = "2026-12-16";

/** PROFIT_LOSS at each year-end 2010..2025, $ billions. */
export const NOTE_PL = [
  5, 8, 9, 2, 6, 7, 6, 5, 4, 9, 20, 10, -60, -50, -40, -20,
];
export const BOND_PL = [
  -3, 4, 5, -1, 3, 3, 2, 2, 1, 6, 15, 8, -90, -85, -90, -80,
];

type Measures = Partial<Record<SomaPnlMeasure, number | null>>;

/** A row; measures not given are 0, null ones are unset. */
export function row(
  productType: string,
  measures: Measures,
  warnings: SomaPnlWarning[] = []
): SomaPnlRow {
  const all = Object.fromEntries(
    SOMA_PNL_MEASURE_NAMES.map((name) => [name, 0])
  ) as Record<SomaPnlMeasure, number | null>;
  return { productType, measures: { ...all, ...measures }, warnings };
}

export function frn(): SomaPnlRow {
  return row(
    "TREASURY_FRN",
    {
      COUPON_INCOME: null,
      PROFIT_LOSS: null,
      MARKET_VALUE: null,
      ACCRUED_INTEREST: null,
      DIRECTED_QUANTITY: 7 * B,
    },
    [{ code: "FRN_NO_FIXING", measure: "COUPON_INCOME" }]
  );
}

export function yearRows(year: number): SomaPnlRow[] {
  const k = year - 2010;
  return [
    row("TREASURY_NOTE", {
      COUPON_INCOME: (10 + 10 * k) * B,
      MATURITY_PROFIT_LOSS: (1 + k) * B,
      REALIZED_PROFIT_LOSS: (-2 + 2 * k) * B,
      PROFIT_LOSS: NOTE_PL[k] * B,
      MARKET_VALUE: 100 * B,
      ACCRUED_INTEREST: 1 * B,
      DIRECTED_QUANTITY: 95 * B,
    }),
    row("TREASURY_BOND", {
      COUPON_INCOME: (5 + 5 * k) * B,
      MATURITY_PROFIT_LOSS: 0,
      REALIZED_PROFIT_LOSS: k * B,
      PROFIT_LOSS: BOND_PL[k] * B,
      MARKET_VALUE: 50 * B,
      ACCRUED_INTEREST: 0.5 * B,
      DIRECTED_QUANTITY: 50 * B,
    }),
    frn(),
    // A cash leg: not a Treasury, never summed.
    row("CURRENCY", {
      COUPON_INCOME: null,
      MARKET_VALUE: -999 * B,
      DIRECTED_QUANTITY: -999 * B,
    }),
  ];
}

export function latestRows(): SomaPnlRow[] {
  const rows = yearRows(2025);
  rows[0] = {
    ...rows[0],
    measures: { ...rows[0].measures, COUPON_INCOME: 170 * B },
  };
  return rows;
}

/** The page data: every date loaded, unless `edit` changes it. */
export function pageData(
  edit: (asOf: string, rows: SomaPnlRow[]) => SomaPnlDateLoad = (
    asOf,
    rows
  ) => ({
    asOf,
    ok: true,
    rows,
  })
): SomaPnlPageData {
  const dates = [
    ...SOMA_PNL_YEAR_ENDS.map((asOf) =>
      edit(asOf, yearRows(Number(asOf.slice(0, 4))))
    ),
    edit(LATEST_WEEK, latestRows()),
  ];
  return { latestWeek: LATEST_WEEK, dates };
}

/** `rows` with one measure of the first row of `type` changed. */
export function withMeasure(
  rows: SomaPnlRow[],
  type: string,
  measure: SomaPnlMeasure,
  value: number | null,
  warnings: SomaPnlWarning[] = []
): SomaPnlRow[] {
  return rows.map((r) =>
    r.productType === type
      ? {
          ...r,
          measures: { ...r.measures, [measure]: value },
          warnings: [...r.warnings, ...warnings],
        }
      : r
  );
}
