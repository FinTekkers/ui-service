/**
 * US-404: PROFIT_LOSS_PERCENT is a 0-1 ratio (0.05 = 5.00%), so it renders
 * through formatRatioPercent. formatPercent keeps its percent-point meaning
 * for its other callers (the yield columns).
 */
import { describe, expect, test } from "vitest";
import { formatPercent, formatRatioPercent } from "$lib/formatUtils";

describe("formatRatioPercent", () => {
  test.each([
    [0.05, "5.00%"],
    ["0.05", "5.00%"],
    ["0.0176", "1.76%"],
    ["-0.125", "-12.50%"],
    ["0", "0.00%"],
  ])("%s shows as %s", (value, shown) => {
    expect(formatRatioPercent(value)).toBe(shown);
  });
});

describe("formatPercent is unchanged", () => {
  test.each([
    [5, "5.00%"],
    ["4.25", "4.25%"],
    ["-42.125", "-42.13%"],
  ])("%s shows as %s", (value, shown) => {
    expect(formatPercent(value)).toBe(shown);
  });
});
