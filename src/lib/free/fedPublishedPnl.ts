// US-443: the Fed's own published P&L figures for its Treasury holdings, for
// /free/soma-pnl to reconcile against. The main source is the Board's
// audited "Federal Reserve Banks Combined Financial Statements" for 2011 to
// 2025; the 2025 funding cost and SOMA net income come from the NY Fed's
// 2025 open market operations report.
//
// Every value is the text printed in the cited document, digit for digit,
// commas and parentheses included: nothing here is computed, rounded,
// converted or adjusted. Figures were read from the PDFs by the owner on
// 22 Dec 2026 (issue #443, "Reference figures"). The file is static: no
// import, no fetch.

export type FedBasis = "amortised_cost" | "fair_value";

/** The unit a table prints in. A billions figure stays in billions: it is
 * never converted to millions. */
export type FedUnit = "USD_millions" | "USD_billions";
export const FED_UNITS: readonly FedUnit[] = ["USD_millions", "USD_billions"];

/** A figure the cited document does not print (a missing line or column).
 * Never "0" and never a computed value. */
export const NOT_REPORTED = "not_reported" as const;

export type FedMeasure =
  | "treasury_interest_income"
  | "treasury_realised_gain"
  | "treasury_amortised_cost"
  | "treasury_fair_value"
  | "treasury_unrealised_gain"
  | "mbs"
  | "funding_cost"
  | "soma_net_income";

export interface FedSource {
  /** "board-2025", "nyfed-soma-2025". */
  id: string;
  publisher: "Board of Governors" | "Federal Reserve Bank of New York";
  title: string;
  /** https, on federalreserve.gov or newyorkfed.org. */
  url: string;
  /** ISO date of the document: the independent auditors' report date for a
   * Board statement. The NY Fed report gives a month only. */
  published: string;
}

export interface FedFigure {
  /** "<measure>-<asOf>". */
  id: string;
  measure: FedMeasure;
  /** A FedSource id. */
  sourceId: string;
  /** The statement or note table the figure sits in. */
  table: string;
  /** The row the figure sits on. */
  line: string;
  /** PDF page number (the viewer's page, not the printed folio), for the
   * metric-5 check against the document. */
  page: number;
  /** The published text, e.g. "(672,842)", or NOT_REPORTED. */
  value: string;
  unit: FedUnit;
  /** ISO date: the year-end, or the last day of the year an income line
   * covers. */
  asOf: string;
  basis: FedBasis;
  label: string;
  /** Set on the one MBS figure only. */
  fedPublishedFigure?: true;
}

const BOARD_PUBLISHED: Record<number, string> = {
  2011: "2012-03-20",
  2012: "2013-03-14",
  2013: "2014-03-14",
  2014: "2015-03-11",
  2015: "2016-03-08",
  2016: "2017-03-08",
  2017: "2018-03-08",
  2018: "2019-03-08",
  2019: "2020-03-06",
  2020: "2021-03-17",
  2021: "2022-03-10",
  2022: "2023-03-14",
  2023: "2024-03-18",
  2024: "2025-03-12",
  2025: "2026-03-12",
};

/** 2011-2014 statements live under monetarypolicy/files/BST...; 2015 on
 * under aboutthefed/files/. */
function boardUrl(year: number): string {
  return year <= 2014
    ? `https://www.federalreserve.gov/monetarypolicy/files/BSTcombinedfinstmt${year}.pdf`
    : `https://www.federalreserve.gov/aboutthefed/files/combinedfinstmt${year}.pdf`;
}

const boardId = (year: number) => `board-${year}`;

export const FED_SOURCES: readonly FedSource[] = [
  ...Object.entries(BOARD_PUBLISHED).map(([y, published]) => ({
    id: boardId(Number(y)),
    publisher: "Board of Governors" as const,
    title: `Federal Reserve Banks Combined Financial Statements ${y}`,
    url: boardUrl(Number(y)),
    published,
  })),
  {
    id: "nyfed-soma-2025",
    publisher: "Federal Reserve Bank of New York",
    title: "Open Market Operations during 2025",
    url: "https://www.newyorkfed.org/medialibrary/media/markets/omo/omo2025-pdf.pdf",
    published: "2026-04",
  },
];

const INCOME_TABLE = "Combined Statements of Income and Comprehensive Income";
const HOLDINGS_TABLE =
  "Notes: SOMA securities holdings, amortized cost and fair value";
const TOTAL_TREASURY = "Total Treasury securities";

// Year-end Treasury holdings, $ millions, each from that year's own
// statement. Year-end 2010 is the 2011 statement's comparative column (no
// 2010 statement is in scope). Year-end 2012 is the 2012 statement: the 2013
// statement's text for 2012 fair values is garbled; 2012 prints cost on
// PDF page 30 and fair value on page 34. The 2010-2012 statements print no
// unrealised column. Columns: year-end, statement, amortised cost, fair
// value, unrealised, cost page, fair value page.
const YEAR_ENDS: readonly [
  number,
  number,
  string,
  string,
  string,
  number,
  number
][] = [
  [2010, 2011, "1,066,952", "1,112,882", NOT_REPORTED, 30, 30],
  [2011, 2011, "1,750,277", "1,916,546", NOT_REPORTED, 30, 30],
  [2012, 2012, "1,809,188", "1,974,315", NOT_REPORTED, 30, 34],
  [2013, 2013, "2,359,434", "2,341,336", "(18,098)", 31, 31],
  [2014, 2014, "2,596,241", "2,736,293", "140,052", 29, 29],
  [2015, 2015, "2,580,676", "2,675,909", "95,233", 30, 30],
  [2016, 2016, "2,567,422", "2,640,706", "73,284", 29, 29],
  [2017, 2017, "2,545,733", "2,633,008", "87,275", 29, 29],
  [2018, 2018, "2,302,462", "2,337,994", "35,532", 29, 29],
  [2019, 2019, "2,401,604", "2,540,730", "139,126", 29, 29],
  [2020, 2020, "4,955,871", "5,254,556", "298,685", 35, 35],
  [2021, 2021, "5,917,426", "6,052,055", "134,629", 36, 36],
  [2022, 2022, "5,729,247", "5,056,405", "(672,842)", 41, 41],
  [2023, 2023, "4,988,327", "4,403,083", "(585,244)", 40, 40],
  [2024, 2024, "4,473,035", "3,819,872", "(653,163)", 39, 39],
  [2025, 2025, "4,390,203", "3,854,942", "(535,261)", 39, 39],
];

// Income-statement lines for Treasuries, $ millions, from that year's
// statement. The gain or loss is the line "Treasury securities gains
// (losses), net"; NOT_REPORTED where that year's statement prints no such
// line. 2023 is (32) from the income statement; the 2023 rollforward table
// prints (31) from rounding. Columns: year, interest income, gain or loss
// on sales, page.
const INCOME: readonly [number, string, string, number][] = [
  [2011, "42,257", "2,258", 7],
  [2012, "46,416", "13,255", 8],
  [2013, "51,591", NOT_REPORTED, 7],
  [2014, "63,011", NOT_REPORTED, 7],
  [2015, "63,317", NOT_REPORTED, 6],
  [2016, "63,845", "(15)", 6],
  [2017, "64,267", "28", 6],
  [2018, "62,807", "5", 6],
  [2019, "58,532", NOT_REPORTED, 6],
  [2020, "67,539", "2", 6],
  [2021, "92,610", NOT_REPORTED, 6],
  [2022, "115,872", "(5)", 7],
  [2023, "106,479", "(32)", 7],
  [2024, "100,518", "(37)", 7],
  [2025, "106,560", "(42)", 7],
];

type FigureSpec = Omit<FedFigure, "id" | "unit"> & { unit?: FedUnit };

function figure(spec: FigureSpec): FedFigure {
  return {
    id: `${spec.measure}-${spec.asOf}`,
    unit: "USD_millions",
    ...spec,
  };
}

export const FED_FIGURES: readonly FedFigure[] = [
  ...INCOME.flatMap(([year, interest, gain, page]) => [
    figure({
      measure: "treasury_interest_income",
      sourceId: boardId(year),
      table: INCOME_TABLE,
      line: "Interest income: Treasury securities",
      page,
      value: interest,
      asOf: `${year}-12-31`,
      basis: "amortised_cost",
      label: `Treasury interest income, ${year}`,
    }),
    figure({
      measure: "treasury_realised_gain",
      sourceId: boardId(year),
      table: INCOME_TABLE,
      line: "Treasury securities gains (losses), net",
      page,
      value: gain,
      asOf: `${year}-12-31`,
      basis: "amortised_cost",
      label: `Realised gain (loss) on Treasury sales, ${year}`,
    }),
  ]),
  ...YEAR_ENDS.flatMap(
    ([yearEnd, statement, cost, fair, unrealised, costPage, fairPage]) => [
      figure({
        measure: "treasury_amortised_cost",
        sourceId: boardId(statement),
        table: HOLDINGS_TABLE,
        line: `${TOTAL_TREASURY}: amortized cost`,
        page: costPage,
        value: cost,
        asOf: `${yearEnd}-12-31`,
        basis: "amortised_cost",
        label: `Treasury amortised cost, 31 Dec ${yearEnd}`,
      }),
      figure({
        measure: "treasury_fair_value",
        sourceId: boardId(statement),
        table: HOLDINGS_TABLE,
        line: `${TOTAL_TREASURY}: fair value`,
        page: fairPage,
        value: fair,
        asOf: `${yearEnd}-12-31`,
        basis: "fair_value",
        label: `Treasury fair value, 31 Dec ${yearEnd}`,
      }),
      // 2010-2012: the page of the table that has no unrealised column.
      figure({
        measure: "treasury_unrealised_gain",
        sourceId: boardId(statement),
        table: HOLDINGS_TABLE,
        line: `${TOTAL_TREASURY}: unrealized gain (loss)`,
        page: fairPage,
        value: unrealised,
        asOf: `${yearEnd}-12-31`,
        basis: "fair_value",
        label: `Treasury unrealised gain (loss), 31 Dec ${yearEnd}`,
      }),
    ]
  ),
  // The one MBS figure: the Fed's own unrealised loss on its agency MBS at
  // fair value, not a figure /free/soma derives.
  figure({
    measure: "mbs",
    sourceId: boardId(2025),
    table: HOLDINGS_TABLE,
    line: "Total federal agency and GSE MBS: unrealized gain (loss)",
    page: 39,
    value: "(309,067)",
    asOf: "2025-12-31",
    basis: "fair_value",
    label:
      "Total federal agency and GSE MBS, unrealized gain (loss), 31 Dec 2025 (Fed published figure)",
    fedPublishedFigure: true,
  }),
  // NY Fed, $ billions as printed. Funding cost (interest expense on
  // reserves and reverse repos assumed to fund SOMA) and net income are
  // accrual figures on the portfolio's amortised cost, not marked to fair
  // value, hence amortised_cost.
  figure({
    measure: "funding_cost",
    sourceId: "nyfed-soma-2025",
    table: "SOMA net income",
    line: "Assumed funding cost",
    page: 35,
    value: "(147.7)",
    unit: "USD_billions",
    asOf: "2025-12-31",
    basis: "amortised_cost",
    label: "SOMA assumed funding cost, 2025",
  }),
  figure({
    measure: "soma_net_income",
    sourceId: "nyfed-soma-2025",
    table: "SOMA net income",
    line: "SOMA net income",
    page: 35,
    value: "(10.8)",
    unit: "USD_billions",
    asOf: "2025-12-31",
    basis: "amortised_cost",
    label: "SOMA net income, 2025",
  }),
];

const PUBLISHED_NUMBER = /^(\()?(\d{1,3}(?:,\d{3})*(?:\.\d+)?)(\))?$/;

/** Published text as a number: commas dropped, "(x)" read as -x. No
 * rounding, no scaling. NOT_REPORTED gives null; anything else that is not
 * a published number throws. */
export function parsePublished(value: string): number | null {
  if (value === NOT_REPORTED) return null;
  const m = PUBLISHED_NUMBER.exec(value);
  if (!m || Boolean(m[1]) !== Boolean(m[3])) {
    throw new Error(`Not a published figure: "${value}"`);
  }
  const n = Number(m[2].replace(/,/g, ""));
  return m[1] ? -n : n;
}

/** A $ millions figure as a number of millions. Throws on any other unit:
 * a billions figure is never converted. */
export function toMillions(
  value: string,
  unit: FedUnit = "USD_millions"
): number | null {
  if (unit !== "USD_millions") {
    throw new Error(`Figure is in ${unit}, not USD_millions`);
  }
  return parsePublished(value);
}

/** The figure for a measure on a date, e.g. ("treasury_fair_value",
 * "2022-12-31"). */
export function fedFigure(
  measure: FedMeasure,
  asOf: string
): FedFigure | undefined {
  return FED_FIGURES.find((f) => f.measure === measure && f.asOf === asOf);
}
