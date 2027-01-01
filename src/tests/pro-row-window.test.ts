/**
 * US-524: the pro lists' 100-row window is pure slicing — the first 100
 * rows, then 100 more per click, in the same order, never fetching.
 */
import { describe, expect, test } from "vitest";
import {
  ROW_STEP,
  countText,
  showMore,
  windowRows,
} from "$lib/pro/rowWindow";

describe("US-524: rowWindow", () => {
  test("the step is 100 rows", () => {
    expect(ROW_STEP).toBe(100);
  });

  test("windowRows takes the first rows in order", () => {
    const rows = Array.from({ length: 250 }, (_, i) => `row-${i}`);
    expect(windowRows(rows, 100)).toHaveLength(100);
    expect(windowRows(rows, 100)[0]).toBe("row-0");
    expect(windowRows(rows, 100)[99]).toBe("row-99");
    expect(windowRows(rows, 200)[100]).toBe("row-100");
    expect(windowRows(rows, 200)[199]).toBe("row-199");
  });

  test("showMore adds 100 per click and stops at the total", () => {
    expect(showMore(100, 250)).toBe(200);
    expect(showMore(200, 250)).toBe(250);
    expect(showMore(250, 250)).toBe(250);
  });

  test("countText names one row and groups thousands", () => {
    expect(countText(0, "transaction", "transactions")).toBe("0 transactions");
    expect(countText(1, "transaction", "transactions")).toBe("1 transaction");
    expect(countText(250, "transaction", "transactions")).toBe(
      "250 transactions"
    );
    expect(countText(2431, "security", "securities")).toBe("2,431 securities");
  });
});
