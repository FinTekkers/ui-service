/**
 * US-443 metrics 1-4: the Fed's published P&L figures ($lib/free/fedPublishedPnl)
 * are complete, cite a Fed document, hold the audited anchors, cover every
 * year, add up where the statement prints an unrealised figure, and mark
 * what a statement does not print as NOT_REPORTED, never 0. The figures
 * themselves are checked against the PDFs by hand (metric 5, in the PR).
 */
import { describe, expect, test } from "vitest";
import {
  FED_FIGURES,
  FED_SOURCES,
  FED_UNITS,
  NOT_REPORTED,
  fedFigure,
  parsePublished,
  toMillions,
  type FedMeasure,
  type FedUnit,
} from "$lib/free/fedPublishedPnl";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const FED_HOST = /^https:\/\/www\.(federalreserve\.gov|newyorkfed\.org)\//;
// Published text: whole millions with thousands commas, or billions to one
// decimal as the NY Fed prints them; a loss in parentheses. No minus sign,
// no "bn", no bare unformatted number.
const PUBLISHED_FORMAT: Record<FedUnit, RegExp> = {
  USD_millions: /^\(?\d{1,3}(,\d{3})*\)?$/,
  USD_billions: /^\(?\d{1,3}(,\d{3})*\.\d\)?$/,
};

const years = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

function must(measure: FedMeasure, asOf: string) {
  const f = fedFigure(measure, asOf);
  if (!f) throw new Error(`no ${measure} figure for ${asOf}`);
  return f;
}

const sourceById = new Map(FED_SOURCES.map((s) => [s.id, s]));

describe("metric 1: every figure is complete and cited", () => {
  test.each(FED_FIGURES.map((f) => [f.id, f] as const))("%s", (_, f) => {
    expect(f.value).not.toBe("");
    expect(FED_UNITS).toContain(f.unit);
    expect(f.asOf).toMatch(ISO_DATE);
    expect(f.table.trim()).not.toBe("");
    expect(f.line.trim()).not.toBe("");
    expect(Number.isInteger(f.page) && f.page > 0).toBe(true);
    expect(["amortised_cost", "fair_value"]).toContain(f.basis);
    expect(sourceById.has(f.sourceId), f.sourceId).toBe(true);
    expect(sourceById.get(f.sourceId)?.url).toMatch(FED_HOST);
  });

  test("toMillions refuses a billions figure rather than convert it", () => {
    expect(() => toMillions("(147.7)", "USD_billions")).toThrow(/USD_billions/);
    for (const f of FED_FIGURES.filter((f) => f.unit === "USD_billions")) {
      expect(() => toMillions(f.value, f.unit)).toThrow();
    }
  });
});

describe("metric 2: audited realised gains", () => {
  test("2011 is 2,258 and 2012 is 13,255, in $ millions", () => {
    const y2011 = must("treasury_realised_gain", "2011-12-31");
    const y2012 = must("treasury_realised_gain", "2012-12-31");
    expect([y2011.value, y2011.unit]).toEqual(["2,258", "USD_millions"]);
    expect([y2012.value, y2012.unit]).toEqual(["13,255", "USD_millions"]);
  });

  test("ids are unique and no measure has two figures on one date", () => {
    const ids = FED_FIGURES.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    const keys = FED_FIGURES.map((f) => `${f.measure}|${f.asOf}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("metric 3: every year is covered and adds up", () => {
  test("interest income for each year 2011-2025", () => {
    for (const y of years(2011, 2025)) {
      expect(
        parsePublished(must("treasury_interest_income", `${y}-12-31`).value)
      ).not.toBeNull();
    }
  });

  test("cost, fair value and unrealised for each year-end 2010-2025", () => {
    for (const y of years(2010, 2025)) {
      for (const m of [
        "treasury_amortised_cost",
        "treasury_fair_value",
        "treasury_unrealised_gain",
      ] as const) {
        must(m, `${y}-12-31`);
      }
    }
  });

  test("fair value minus cost equals the printed unrealised, 2013-2025", () => {
    for (const y of years(2013, 2025)) {
      const asOf = `${y}-12-31`;
      const cost = toMillions(must("treasury_amortised_cost", asOf).value);
      const fair = toMillions(must("treasury_fair_value", asOf).value);
      const unrealised = toMillions(
        must("treasury_unrealised_gain", asOf).value
      );
      if (cost === null || fair === null || unrealised === null) {
        throw new Error(`${asOf}: a figure is NOT_REPORTED`);
      }
      for (const n of [cost, fair, unrealised]) {
        expect(Number.isFinite(n), `${asOf} ${n}`).toBe(true);
      }
      expect(fair - cost, asOf).toBe(unrealised);
    }
  });

  test("2010-2012 unrealised is NOT_REPORTED; their cost and fair value are numbers", () => {
    for (const y of years(2010, 2012)) {
      const asOf = `${y}-12-31`;
      expect(must("treasury_unrealised_gain", asOf).value).toBe(NOT_REPORTED);
      expect(
        Number.isFinite(toMillions(must("treasury_amortised_cost", asOf).value))
      ).toBe(true);
      expect(
        Number.isFinite(toMillions(must("treasury_fair_value", asOf).value))
      ).toBe(true);
    }
  });

  test("NOT_REPORTED appears only on realised gains and 2010-2012 unrealised", () => {
    const notReported = FED_FIGURES.filter((f) => f.value === NOT_REPORTED);
    for (const f of notReported) {
      const allowed =
        f.measure === "treasury_realised_gain" ||
        (f.measure === "treasury_unrealised_gain" &&
          ["2010-12-31", "2011-12-31", "2012-12-31"].includes(f.asOf));
      expect(allowed, f.id).toBe(true);
    }
  });

  test("a realised-gain entry for every year 2011-2025, never 0, dash or empty", () => {
    for (const y of years(2011, 2025)) {
      const { value } = must("treasury_realised_gain", `${y}-12-31`);
      expect(["", "-", "–", "—"]).not.toContain(value.trim());
      const n = parsePublished(value);
      if (value !== NOT_REPORTED) expect(n === 0, `${y} ${value}`).toBe(false);
    }
  });

  test("2025 has the NY Fed funding cost and SOMA net income, in billions as printed", () => {
    const cost = must("funding_cost", "2025-12-31");
    const income = must("soma_net_income", "2025-12-31");
    expect([cost.value, cost.unit, cost.sourceId]).toEqual([
      "(147.7)",
      "USD_billions",
      "nyfed-soma-2025",
    ]);
    expect([income.value, income.unit, income.sourceId]).toEqual([
      "(10.8)",
      "USD_billions",
      "nyfed-soma-2025",
    ]);
  });

  test("toMillions reads published text and rejects anything else", () => {
    expect(toMillions("(672,842)")).toBe(-672842);
    expect(toMillions("106,560")).toBe(106560);
    expect(toMillions(NOT_REPORTED)).toBeNull();
    for (const bad of [
      "1,2a",
      "",
      "-5",
      "(5",
      "5)",
      "1,23",
      "12,3456",
      "abc",
    ]) {
      expect(() => toMillions(bad), bad).toThrow();
    }
  });

  test("year-end 2012 cites the 2012 statement, and year-end 2010 the 2011 one", () => {
    for (const m of [
      "treasury_amortised_cost",
      "treasury_fair_value",
      "treasury_unrealised_gain",
    ] as const) {
      expect(must(m, "2012-12-31").sourceId).toBe("board-2012");
      expect(must(m, "2010-12-31").sourceId).toBe("board-2011");
    }
  });
});

describe("metric 4: one MBS figure, labelled as the Fed's", () => {
  test("exactly one MBS figure, and it alone carries the published flag", () => {
    const mbs = FED_FIGURES.filter((f) => f.measure === "mbs");
    expect(mbs).toHaveLength(1);
    const flagged = FED_FIGURES.filter((f) => f.fedPublishedFigure === true);
    expect(flagged).toEqual(mbs);
    expect(mbs[0].label).toContain("Fed published");
  });
});

describe("metric 5 anchors and the copy-exactly guardrail", () => {
  test("2022 and 2025 unrealised, 2025 interest, in $ millions", () => {
    expect(must("treasury_unrealised_gain", "2022-12-31").value).toBe(
      "(672,842)"
    );
    expect(must("treasury_unrealised_gain", "2025-12-31").value).toBe(
      "(535,261)"
    );
    const interest = must("treasury_interest_income", "2025-12-31");
    expect([interest.value, interest.unit]).toEqual([
      "106,560",
      "USD_millions",
    ]);
  });

  test("every value is in its table's published format", () => {
    for (const f of FED_FIGURES) {
      if (f.value === NOT_REPORTED) continue;
      expect(f.value, f.id).toMatch(PUBLISHED_FORMAT[f.unit]);
      expect(Number.isFinite(parsePublished(f.value)), f.id).toBe(true);
    }
  });
});
