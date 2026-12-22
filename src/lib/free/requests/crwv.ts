/**
 * US-424: the CRWV requests, in one place. /free/corporate-bond/crwv-2030's
 * loader (src/lib/server/free-corporate-bond.ts) builds its calls from these
 * values: the security search by ISIN, the main valuation, the DV01 run and
 * the yield sweep. The page's code samples (src/lib/free/samples/crwv.ts and
 * crwv.py) copy them as literals, and tests check the copies, so sample and
 * page can't drift.
 *
 * Plain data and one pure date helper, no imports: the Free data explorer
 * may import it (free-mock-guard.test.ts). Measures are MeasureProto names,
 * so the Python sample's MeasureProto.<NAME> can be checked against them.
 */

/** The CoreWeave 9.25% 2030 notes. */
export const CRWV_ISIN = "USU2069EAA83";
export const CRWV_IDENTIFIER_TYPE = "ISIN";

/** The calculator's price when the URL has none, labelled as an example. */
export const DEFAULT_CLEAN_PRICE = "81.375";

/** The price/yield sweep's grid: 60 to 110 in steps of 2.5. The visitor's
 * price is added (and marked) when it is not on the grid. */
export const SWEEP_PRICES: readonly string[] = [
  "60",
  "62.5",
  "65",
  "67.5",
  "70",
  "72.5",
  "75",
  "77.5",
  "80",
  "82.5",
  "85",
  "87.5",
  "90",
  "92.5",
  "95",
  "97.5",
  "100",
  "102.5",
  "105",
  "107.5",
  "110",
];

/** ACCRUED_INTEREST is in dollars for the position: on 100 face it reads
 * per 100, as the clean and dirty prices do. */
export const CALC_FACE = "100";
/** DV01's face: the tile reads "per $1M face". */
export const DV01_FACE = "1000000";

/** The calculator's measures and the cash flows, on CALC_FACE. */
export const CALC_MEASURE_NAMES = [
  "ACCRUED_INTEREST",
  "DIRTY_PRICE",
  "YIELD_TO_MATURITY",
  "MACAULAY_DURATION",
  "MODIFIED_DURATION",
  "CONVEXITY",
  "PRESENT_VALUE_CASHFLOWS",
] as const;

/** DV01, on DV01_FACE. */
export const DV01_MEASURE_NAMES = ["DV01"] as const;

/** One call per SWEEP_PRICES price, on CALC_FACE. */
export const SWEEP_MEASURE_NAMES = ["YIELD_TO_MATURITY"] as const;

export type CrwvMeasureName =
  | (typeof CALC_MEASURE_NAMES)[number]
  | (typeof DV01_MEASURE_NAMES)[number]
  | (typeof SWEEP_MEASURE_NAMES)[number];

/** valuation-service settles the trade date T+1 on its US_SIFMA calendar. */
export const CRWV_SETTLEMENT = {
  lagBusinessDays: 1,
  calendarId: "US_SIFMA",
} as const;

/** The bond market's time zone: the default trade date is today there. */
export const TRADE_DATE_TIME_ZONE = "America/New_York";

/** Today's date in New York, the bond market's, as YYYY-MM-DD. */
export function defaultTradeDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TRADE_DATE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
