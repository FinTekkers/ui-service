/**
 * US-423: the /free/tips requests, in one place. The page's loader
 * (src/lib/server/free-tips.ts) builds its calls from these values: the
 * security search by CUSIP, the TIPS's Price.Search, and the three
 * valuations. The page's code samples (src/lib/free/samples/tips.ts and
 * tips.py) copy them as literals, and tests check the copies, so sample and
 * page can't drift.
 *
 * The CPI-U values (series, months m-3 and m-2, the month windows, the
 * PRICE_HORIZON_MAX read and Treasury's fill for October 2025) are owned by
 * src/lib/cpi.ts, which the TIPS Pricer shares: these are copies, and
 * free-tips-requests-module.test.ts checks they equal cpi.ts's.
 *
 * Plain data and pure date helpers, no imports: the Free data explorer may
 * import it (free-mock-guard.test.ts). Measures are MeasureProto names, so
 * the Python sample's MeasureProto.<NAME> can be checked against them.
 */

/** TII 1⅞ 01/15/36. */
export const TIPS_CUSIP = "91282CPU9";
export const TIPS_IDENTIFIER_TYPE = "CUSIP";

/** Rows asked for on each TIPS Price.Search (price-service's cap). The
 * first read has no date_range: every stored price up to now. */
export const PRICE_SEARCH_LIMIT = 10_000;

/** The TIPS price read's as_of: now, rounded up to the whole second so a
 * price stamped within now's last second is included. */
export function priceSearchAsOf(now: Date): string {
  return new Date(Math.ceil(now.getTime() / 1000) * 1000).toISOString();
}

/** The CPI-U NSA series: a RATES security of type CPI_SERIES, matched on
 * its SERIES_ID. */
export const CPI_SERIES_ASSET_CLASS = "RATES";
export const CPI_SERIES_PRODUCT_TYPE = "CPI_SERIES";
export const CPI_SERIES_IDENTIFIER_TYPE = "SERIES_ID";
export const CPI_U_NSA_SERIES_ID = "CUUR0000SA0";

/** The reference CPI's months: m-3 and m-2 of the price date's month m. */
export const CPI_READING_LAGS = [3, 2] as const;

/** Months m-3 and m-2 of `settlementIso`'s month (YYYY-MM-DD). */
export function cpiReadingMonths(
  settlementIso: string
): { year: number; month: number }[] {
  const [year, month] = settlementIso.split("-").map(Number);
  return CPI_READING_LAGS.map((lag) => {
    const index = year * 12 + month - 1 - lag;
    return { year: Math.floor(index / 12), month: (index % 12) + 1 };
  });
}

/** One CPI-U month's Price.Search date_range: its 1st 00:00Z to the next
 * month's 1st 00:00Z. The end is inclusive, so a row stamped exactly then
 * belongs to the next month and is dropped. */
export function cpiMonthWindow(m: { year: number; month: number }): {
  start: string;
  end: string;
} {
  return {
    start: new Date(Date.UTC(m.year, m.month - 1, 1)).toISOString(),
    end: new Date(Date.UTC(m.year, m.month, 1)).toISOString(),
  };
}

/** CPI-U's 12-month change reads every month the series has. */
export const CPI_CHANGE_HORIZON = "PRICE_HORIZON_MAX";

/** Months BLS never published, with Treasury's TIPS index in their place:
 * only a year-ago month uses it. */
export const CPI_YEAR_AGO_FILLS: Readonly<Record<string, string>> = {
  "2025-10": "325.604",
};

/** Run 1: the page's figures, and the cashflows for the next coupon. */
export const MAIN_MEASURE_NAMES = [
  "REFERENCE_CPI",
  "INDEX_RATIO",
  "INFLATION_ADJUSTED_PRINCIPAL",
  "MARKET_VALUE",
  "YIELD_TO_MATURITY",
  "PRESENT_VALUE_CASHFLOWS",
] as const;

/** Run 2: accrued interest, in its own call so a failure leaves the rest. */
export const ACCRUAL_MEASURE_NAMES = ["ACCRUED_INTEREST"] as const;

/** Run 3: the cashflows projected at CPI-U's 12-month change, sent as
 * TipsInput.assumed_inflation_rate. */
export const PROJECTION_MEASURE_NAMES = ["PRESENT_VALUE_CASHFLOWS"] as const;

export type TipsMeasureName =
  | (typeof MAIN_MEASURE_NAMES)[number]
  | (typeof ACCRUAL_MEASURE_NAMES)[number]
  | (typeof PROJECTION_MEASURE_NAMES)[number];

/** The zone a valuation's date is read in: $lib/asOf's BUSINESS_ZONE,
 * copied (free-tips-requests-module.test.ts checks they are equal). */
export const VALUATION_ZONE = "America/New_York";

/** Each valuation is of the security's face (DIRECTED_QUANTITY), as of the
 * end of the price date in New York (US-488): ledger-models'
 * endOfDay(date, timeZone). Plain data, so this module stays import-free;
 * valuation-service reads the date in the request's zone (VS-271). */
export function valuationAsOf(priceDate: string): {
  date: string;
  timeZone: string;
} {
  return { date: priceDate, timeZone: VALUATION_ZONE };
}
