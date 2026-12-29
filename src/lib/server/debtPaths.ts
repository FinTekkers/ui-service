/**
 * US-513: the three published debt paths the interest card draws beside
 * 3% a year: debt held by the public at 30 September, $ billions, copied
 * as published. Only the debt growth comes from a source, never its
 * interest rates; the House plan is a budget proposal, not a forecast.
 * A table in the repo, never a request: when a source republishes, edit
 * this file. A line stops at its source's last September and is never
 * extended.
 */
import type { DebtPathKey } from "$lib/free/soma";

export type { DebtPathKey } from "$lib/free/soma";

/** One published debt path: 30 September levels, firstYear onwards. */
export interface DebtPath {
  key: DebtPathKey;
  name: string;
  /** The publication month, "YYYY-MM". */
  published: string;
  url: string;
  /** The fiscal year of debt[0]: 2026, so debt[i] is 30 Sep of 2026+i. */
  firstYear: number;
  /** Debt held by the public at 30 September, $ billions. */
  debt: readonly number[];
}

export const DEBT_PATHS: readonly DebtPath[] = [
  {
    key: "cbo",
    name: "CBO",
    published: "2026-02",
    url: "https://www.cbo.gov/publication/61882",
    firstYear: 2026,
    debt: [
      32095.2, 34004.5, 36092.7, 38102.8, 40279.6, 42528.3, 44922.5, 47644.2,
      50393.9, 53103.2, 56152.4, 59354.7, 62747.7, 66323.4, 70082.9, 74042.1,
      78245.9, 82674.1, 87351.6, 92281.5, 97476.2, 102956.9, 108726.8, 114814.0,
      121215.2, 127969.0, 135104.5, 142589.9, 150478.5, 158789.5, 167530.2,
    ],
  },
  {
    key: "pwbm",
    name: "Penn Wharton Budget Model",
    published: "2026-12",
    url: "https://budgetmodel.wharton.upenn.edu/p/2026-12-01-the-budget-demographic-and-economic-outlook-2026-2056-november-2026/",
    firstYear: 2026,
    debt: [
      32245.4, 34414.6, 36753.4, 39350.2, 42089.2, 44964.1, 48039.3, 51345.5,
      54876.5, 58620.5, 62591.5, 66755.1, 71146.3, 75765.6, 80598.8, 85671.5,
      90944.9, 96457.8, 102223.9, 108232.9, 114486.0, 121004.9, 127809.9,
      134936.2, 142399.5, 150196.8, 158370.6, 166937.9, 175877.7, 185291.1,
      195196.2,
    ],
  },
  {
    key: "house",
    name: "House Budget Committee plan",
    published: "2026-07",
    url: "https://docs.house.gov/meetings/BU/BU00/20260716/119471/HMKP-119-BU00-20260716-SD002.pdf",
    firstYear: 2026,
    debt: [
      32245.4, 33935.5, 35822.1, 37506.7, 39222.2, 40815.1, 42396.4, 44125.1,
      45697.0, 47008.9, 48476.3,
    ],
  },
];

/** The last month every path shares: the comparison table's month. */
export const DEBT_TABLE_MONTH = "2036-09";

/**
 * The monthly growth rates for the months after `start` ("YYYY-MM") up
 * to the path's last September, in order. Month YYYY-MM sits in fiscal
 * year YYYY+1 from October, else YYYY, and grows at (this Sep / last
 * Sep)^(1/12) - 1 within its year: from a start of 2026-11 the first
 * entry is December 2026, at the FY2027 rate. Null when a month would
 * need a year the table lacks, or there is no month to project, so
 * nothing is filled in or extended.
 */
export function monthlyGrowthPath(
  path: DebtPath,
  start: string
): number[] | null {
  const lastYear = path.firstYear + path.debt.length - 1;
  const lastMonth = `${lastYear}-09`;
  if (start >= lastMonth) return null;
  const out: number[] = [];
  let year = Number(start.slice(0, 4));
  let month = Number(start.slice(5, 7));
  if (!Number.isInteger(year) || !Number.isInteger(month)) return null;
  for (;;) {
    month++;
    if (month > 12) {
      month = 1;
      year++;
    }
    const ym = `${year}-${String(month).padStart(2, "0")}`;
    if (ym > lastMonth) break;
    const fy = month >= 10 ? year + 1 : year;
    const i = fy - path.firstYear;
    if (i < 1 || i >= path.debt.length) return null;
    const ratio = path.debt[i] / path.debt[i - 1];
    if (!(ratio > 0)) return null;
    out.push(Math.pow(ratio, 1 / 12) - 1);
  }
  return out.length ? out : null;
}
