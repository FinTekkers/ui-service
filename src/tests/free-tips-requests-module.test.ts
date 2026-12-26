/**
 * US-423: src/lib/free/requests/tips.ts holds copies of the CPI-U rules
 * src/lib/cpi.ts owns (the TIPS Pricer shares cpi.ts, so it keeps them):
 * the series id, months m-3 and m-2, the month windows and Treasury's fill
 * for October 2025. Each copy must equal cpi.ts's, across year ends too.
 * The loader's own request values come from the module.
 */
import { describe, expect, test } from "vitest";
import {
  CPI_U_NSA_SERIES_ID as CPI_SERIES,
  TREASURY_TIPS_INDEX,
  monthWindow,
  readingMonthsFor,
} from "$lib/cpi";
import {
  ACCRUAL_MEASURE_NAMES,
  CPI_READING_LAGS,
  CPI_U_NSA_SERIES_ID,
  CPI_YEAR_AGO_FILLS,
  MAIN_MEASURE_NAMES,
  PROJECTION_MEASURE_NAMES,
  TIPS_CUSIP,
  cpiMonthWindow,
  cpiReadingMonths,
  priceSearchAsOf,
  VALUATION_ZONE,
  valuationAsOf,
} from "$lib/free/requests/tips";
import { BUSINESS_ZONE } from "$lib/asOf";
import {
  FREE_TIPS_ACCRUAL_MEASURES,
  FREE_TIPS_CUSIP,
  FREE_TIPS_MEASURES,
  FREE_TIPS_PROJECTION_MEASURES,
} from "$lib/server/free-tips";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";

const { MeasureProto } = measure_pkg;

/** Settlement dates whose m-3 or m-2 falls in the year before, and a
 * mid-year one. */
const DATES = ["2027-01-15", "2027-02-15", "2027-03-15", "2026-10-23"];

describe("the TIPS request module's CPI-U copies equal cpi.ts's", () => {
  test("series id and Treasury's fill", () => {
    expect(CPI_U_NSA_SERIES_ID).toBe(CPI_SERIES);
    expect(CPI_YEAR_AGO_FILLS).toEqual({ ...TREASURY_TIPS_INDEX });
  });

  test.each(DATES)("months m-3 and m-2 of %s", (date) => {
    expect(cpiReadingMonths(date)).toEqual(readingMonthsFor(date));
  });

  test("across the year end: December and January of the year before", () => {
    expect(cpiReadingMonths("2027-01-15")).toEqual([
      { year: 2026, month: 10 },
      { year: 2026, month: 11 },
    ]);
    expect(cpiReadingMonths("2027-02-15")).toEqual([
      { year: 2026, month: 11 },
      { year: 2026, month: 12 },
    ]);
    expect(cpiReadingMonths("2027-03-15")).toEqual([
      { year: 2026, month: 12 },
      { year: 2027, month: 1 },
    ]);
    expect(CPI_READING_LAGS).toEqual([3, 2]);
  });

  test.each(DATES)("month windows for %s", (date) => {
    for (const m of readingMonthsFor(date)) {
      const { start, end } = monthWindow(m);
      expect(cpiMonthWindow(m)).toEqual({
        start: new Date(start).toISOString(),
        end: new Date(end).toISOString(),
      });
    }
  });

  test("December's window ends at the next year's 1 January 00:00Z", () => {
    expect(cpiMonthWindow({ year: 2026, month: 12 })).toEqual({
      start: "2026-12-01T00:00:00.000Z",
      end: "2027-01-01T00:00:00.000Z",
    });
  });
});

describe("the loader's values come from the module", () => {
  test("CUSIP and each valuation's measures", () => {
    expect(FREE_TIPS_CUSIP).toBe(TIPS_CUSIP);
    const ids = (names: readonly (keyof typeof MeasureProto)[]) =>
      names.map((n) => MeasureProto[n]);
    expect(FREE_TIPS_MEASURES).toEqual(ids(MAIN_MEASURE_NAMES));
    expect(FREE_TIPS_ACCRUAL_MEASURES).toEqual(ids(ACCRUAL_MEASURE_NAMES));
    expect(FREE_TIPS_PROJECTION_MEASURES).toEqual(
      ids(PROJECTION_MEASURE_NAMES)
    );
  });

  test("the price read's as-of rounds up to the second; valuations are at the end of the day in New York", () => {
    expect(priceSearchAsOf(new Date("2026-10-28T15:00:00.001Z"))).toBe(
      "2026-10-28T15:00:01.000Z"
    );
    expect(priceSearchAsOf(new Date("2026-10-28T15:00:00.000Z"))).toBe(
      "2026-10-28T15:00:00.000Z"
    );
    expect(valuationAsOf("2026-10-23")).toEqual({
      date: "2026-10-23",
      timeZone: BUSINESS_ZONE,
    });
    expect(VALUATION_ZONE).toBe(BUSINESS_ZONE);
  });
});
