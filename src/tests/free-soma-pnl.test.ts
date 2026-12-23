/**
 * US-444: /free/soma-pnl's view module ($lib/free/somaPnl) with the stated
 * numbers of fixtures/soma-pnl.ts. Every expected figure is worked out by
 * hand from the fixture's header.
 *
 * - Metric 1: a period's result is its end date's four parts less its start
 *   date's (a negative start included), the top sentence says "made" or
 *   "lost" by its sign, and an unset part is "Not available yet", never 0,
 *   with no partial total. A true 0 is "$0 billion".
 * - The item: FRNs are left out and don't block the top sentence, their
 *   par is in the note; a failed date hides only the periods that use it.
 * - Metric 3 (fixture): the comparison has 15 rows, ours, the Fed's and the
 *   gap, "Not available yet" and "Not reported" for missing figures, and
 *   market value without accrued interest.
 * - Guardrail 1: the sentences' numbers are the fixture's sums.
 * - US-457 metric 1: the cost-method note gives ours and our recalculation
 *   on the Fed's method for 2011 and 2012, links the Fed's 2012 statements,
 *   and shows only when ours is available and above the Fed's both years.
 * - US-457 metric 2: a bills row of explicit zeros (as LS-323 sends) gives
 *   its years a number; the same row with those measures absent stays
 *   Not available yet.
 */
import { cleanup, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import SomaPnlCompare from "../components/free/soma/SomaPnlCompare.svelte";
import {
  FED_SOURCES,
  type FedFigure,
  type FedMeasure,
} from "$lib/free/fedPublishedPnl";
import {
  NOT_AVAILABLE,
  SOMA_PNL_PARTS,
  amountText,
  comparisonNotes,
  comparisonRows,
  headline,
  headlineDetail,
  marketVsCost,
  marketVsCostSentence,
  missingNotes,
  periodResult,
  somaPnlDateView,
  somaPnlDateViews,
  somaPnlPeriods,
  splitByType,
  tableBillions,
  yearBars,
  yearSentence,
  type SomaPnlPageData,
  type SomaPnlPeriod,
} from "$lib/free/somaPnl";
import {
  B,
  BOND_PL,
  LATEST_WEEK,
  NOTE_PL,
  pageData,
  row,
  withMeasure,
  yearRows,
} from "./fixtures/soma-pnl";

afterEach(() => cleanup());

function period(data: SomaPnlPageData, id: string): SomaPnlPeriod {
  const p = somaPnlPeriods(data).find((x) => x.id === id);
  if (!p) throw new Error(`no period ${id}`);
  return p;
}

function resultOf(data: SomaPnlPageData, id: string) {
  const views = somaPnlDateViews(data.dates);
  const p = period(data, id);
  return { p, r: periodResult(views.get(p.start)!, views.get(p.end)!) };
}

const valueOf = (r: ReturnType<typeof periodResult>, key: string) => {
  const a = r.parts[key as keyof typeof r.parts];
  return a.ok ? a.value : "missing";
};

describe("a period's result (metric 1)", () => {
  test("2011 to 2025 is 2025's parts less 2010's, a negative start included, and it made money", () => {
    const { p, r } = resultOf(pageData(), "all");
    // Interest 240 - 15; at maturity 16 - 1; sold 43 - (-2); market value
    // (-20 - 80) - (5 - 3).
    expect(valueOf(r, "interest")).toBe(225 * B);
    expect(valueOf(r, "maturity")).toBe(15 * B);
    expect(valueOf(r, "sold")).toBe(45 * B);
    expect(valueOf(r, "marketChange")).toBe(-102 * B);
    expect(r.total).toBe(183 * B);
    expect(headline(p, r)).toBe("It made $183 billion from 2011 to 2025.");
    expect(headlineDetail(r)).toBe(
      "It earned $225 billion of interest. It gained $15 billion at maturity. It gained $45 billion on sales. What it holds lost $102 billion in market value, which it only loses in cash if it sells."
    );
  });

  test("2022 lost money: 15 + 1 + 3 + ((-60 - 90) - (10 + 8))", () => {
    const { p, r } = resultOf(pageData(), "2022");
    expect(r.total).toBe(-149 * B);
    expect(headline(p, r)).toBe("It lost $149 billion in 2022.");
  });

  test("2026 to date runs from 31 Dec 2025 to the latest week", () => {
    const { p, r } = resultOf(pageData(), "ytd");
    expect([p.label, p.start, p.end]).toEqual([
      "2026 to date",
      "2025-12-31",
      LATEST_WEEK,
    ]);
    expect(r.total).toBe(10 * B);
    expect(headline(p, r)).toBe("It made $10 billion in 2026, to 16 December.");
  });

  test("the picker lists 2011 to 2025, 2026 to date, then 2025 back to 2011", () => {
    expect(somaPnlPeriods(pageData()).map((p) => p.label)).toEqual([
      "2011 to 2025",
      "2026 to date",
      ...Array.from({ length: 15 }, (_, i) => String(2025 - i)),
    ]);
  });

  test("a part exactly 0 shows $0 billion, not Not available yet", () => {
    const data = pageData((asOf, rows) => ({
      asOf,
      ok: true,
      rows:
        asOf === "2021-12-31" || asOf === "2022-12-31"
          ? withMeasure(rows, "TREASURY_NOTE", "MATURITY_PROFIT_LOSS", 0)
          : rows,
    }));
    const { p, r } = resultOf(data, "2022");
    expect(r.parts.maturity).toEqual({ ok: true, value: 0 });
    expect(amountText(r.parts.maturity)).toBe("$0 billion");
    expect(r.total).toBe(-150 * B);
    expect(headline(p, r)).toBe("It lost $150 billion in 2022.");
  });
});

describe("an unset part (metric 1)", () => {
  // Notes' COUPON_INCOME unset on 31 Dec 2021 only. A stale price still
  // gives values, so it is never given as the reason.
  const startOnly = pageData((asOf, rows) => ({
    asOf,
    ok: true,
    rows:
      asOf === "2021-12-31"
        ? withMeasure(rows, "TREASURY_NOTE", "COUPON_INCOME", null, [
            { code: "LOT_INCOMPLETE", measure: "COUPON_INCOME" },
            { code: "STALE_PRICE", measure: "" },
          ])
        : rows,
  }));

  test("unset at the start date only: Not available yet, never 0, and no total", () => {
    const { p, r } = resultOf(startOnly, "2022");
    expect(r.parts.interest.ok).toBe(false);
    expect(amountText(r.parts.interest)).toBe(NOT_AVAILABLE);
    expect(r.total).toBeNull();
    // The other parts still show.
    expect(valueOf(r, "sold")).toBe(3 * B);
    const sentence = headline(p, r);
    expect(sentence).toBe("The result in 2022 can't be stated yet.");
    expect(sentence).not.toMatch(/\$|made|lost/);
    expect(headlineDetail(r)).toContain("Interest isn't available yet.");
    expect(headlineDetail(r)).not.toContain("of interest");
  });

  test("the note says why in plain words, with the par left out and the warning name", () => {
    const { r } = resultOf(startOnly, "2022");
    expect(missingNotes("Interest", r.parts.interest)).toEqual([
      {
        label: "Interest",
        dateLabel: "Dec 31, 2021",
        par: "$95 billion",
        reasons: ["some purchases have no recorded price or date"],
        codes: ["LOT_INCOMPLETE"],
      },
    ]);
  });

  test("unset at the end date also blocks every period ending there", () => {
    const { p, r } = resultOf(startOnly, "2021");
    expect(r.total).toBeNull();
    expect(headline(p, r)).toBe("The result in 2021 can't be stated yet.");
    // 2011 to 2025 doesn't use 31 Dec 2021.
    expect(resultOf(startOnly, "all").r.total).toBe(183 * B);
  });

  test("a date with no Treasury rows is unavailable, not $0", () => {
    const view = somaPnlDateView("2010-12-31", []);
    for (const part of SOMA_PNL_PARTS) {
      expect(view.parts[part.key]).toEqual({
        ok: false,
        missing: [
          { asOf: "2010-12-31", codes: ["NO_HOLDINGS"], parLeftOut: 0 },
        ],
      });
    }
  });
});

describe("floating-rate notes", () => {
  test("are left out of every sum, don't block the top sentence, and their par is in the note", () => {
    const view = somaPnlDateView("2025-12-31", yearRows(2025));
    // Notes and Bonds only: the FRN and the cash leg are not summed.
    expect(view.marketValue).toEqual({ ok: true, value: 148.5 * B });
    expect(view.frnPar).toBe(7 * B);
    expect(resultOf(pageData(), "all").r.total).not.toBeNull();
    expect(splitByType(view).frnNote).toBe(
      "Floating-rate notes are left out for now: the ledger can't value them yet. The Fed held $7.0 billion of them at face value on Dec 31, 2025."
    );
  });
});

describe("a date that fails to load", () => {
  const failed = pageData((asOf, rows) =>
    asOf === "2014-12-31" ? { asOf, ok: false } : { asOf, ok: true, rows }
  );

  test("hides only the periods that use it", () => {
    const ids = somaPnlPeriods(failed).map((p) => p.id);
    expect(ids).not.toContain("2014");
    expect(ids).not.toContain("2015");
    expect(ids).toContain("all");
    expect(ids).toContain("2013");
    expect(ids).toContain("2016");
    expect(ids).toHaveLength(15);
  });

  test("its years' bars and comparison rows say they didn't load", () => {
    const views = somaPnlDateViews(failed.dates);
    const bars = yearBars(views);
    expect(bars.filter((b) => !b.loaded).map((b) => b.year)).toEqual([
      2014, 2015,
    ]);
    const rows = comparisonRows(views);
    expect(rows.filter((r) => !r.loaded).map((r) => r.year)).toEqual([
      2015, 2014,
    ]);
    expect(rows.find((r) => r.year === 2015)?.result.ours).toBeNull();
  });
});

describe("the sentences with numbers are worked out from the data (guardrail 1)", () => {
  test("year by year names the year market value moved most", () => {
    const views = somaPnlDateViews(pageData().dates);
    // 2022: (-60 - 90) - (10 + 8).
    expect(yearSentence(yearBars(views))).toBe(
      "Interest comes in every year. The change in market value moved most in 2022, when it wiped out $168 billion."
    );
    // Other data, other sentence: Notes +400 at the end of 2025.
    const changed = pageData((asOf, rows) => ({
      asOf,
      ok: true,
      rows:
        asOf === "2025-12-31"
          ? withMeasure(rows, "TREASURY_NOTE", "PROFIT_LOSS", 400 * B)
          : rows,
    }));
    expect(yearSentence(yearBars(somaPnlDateViews(changed.dates)))).toBe(
      "Interest comes in every year. The change in market value moved most in 2025, when it added $450 billion."
    );
  });

  test("market value against cost reads the latest year-end and five years before", () => {
    const points = marketVsCost(somaPnlDateViews(pageData().dates));
    expect(points.map((p) => p.profitLoss)).toEqual(
      NOTE_PL.map((n, k) => (n + BOND_PL[k]) * B)
    );
    expect(marketVsCostSentence(points)).toBe(
      "The Fed ended 2025 with Treasuries worth $100 billion less than they cost. Five years earlier they were worth $35 billion more."
    );
  });

  test("the split by type sums par and gain or loss over the types", () => {
    const split = splitByType(
      somaPnlDateViews(pageData().dates).get(LATEST_WEEK)!
    );
    expect(split.rows.map((r) => [r.label, r.par, r.profitLoss])).toEqual([
      ["Notes", 95 * B, -20 * B],
      ["Bonds", 50 * B, -80 * B],
    ]);
    expect(split.sentence).toBe(
      "Bonds are $50 billion of the $145 billion face value the Fed holds, and $80 billion of the $100 billion loss."
    );
  });
});

/** A Fed lookup with round figures, $ millions as printed: interest
 * 10,000 a year; sales 1,000 but not printed for 2013; unrealised 5,000
 * except 2010, which has only fair value and cost. */
function fakeFed(measure: FedMeasure, asOf: string): FedFigure | undefined {
  const value: Partial<Record<FedMeasure, string>> = {
    treasury_interest_income: "10,000",
    treasury_realised_gain: asOf === "2013-12-31" ? "not_reported" : "1,000",
    treasury_unrealised_gain: asOf === "2010-12-31" ? "not_reported" : "5,000",
    treasury_fair_value: asOf === "2010-12-31" ? "105,000" : "150,000",
    treasury_amortised_cost: "100,000",
  };
  const v = value[measure];
  return v === undefined
    ? undefined
    : ({ measure, asOf, value: v, unit: "USD_millions" } as FedFigure);
}

describe("our figures beside the Fed's (metric 3, fixture)", () => {
  const views = somaPnlDateViews(pageData().dates);
  const rows = comparisonRows(views, fakeFed);

  test("15 rows, 2025 back to 2011, each with ours, the Fed's and the gap", () => {
    expect(rows.map((r) => r.year)).toEqual(
      Array.from({ length: 15 }, (_, i) => 2025 - i)
    );
    const r2025 = rows[0];
    // Ours: 15 + 1 + 3 + ((-20 - 80) - (-40 - 90)); the Fed's: 10 + 1 +
    // 5 - 5.
    expect(r2025.result).toEqual({
      ours: { ok: true, value: 49 * B },
      fed: 11 * B,
      gap: 38 * B,
    });
    // Market value less accrued interest: (100 - 1) + (50 - 0.5).
    expect(r2025.marketValue).toEqual({
      ours: { ok: true, value: 148.5 * B },
      fed: 150 * B,
      gap: -1.5 * B,
    });
    expect(r2025.sales).toEqual({
      ours: { ok: true, value: 3 * B },
      fed: 1 * B,
      gap: 2 * B,
    });
  });

  test("a sales line the Fed doesn't print is null, never 0, and its result leaves sales out", () => {
    const r2013 = rows.find((r) => r.year === 2013)!;
    expect(r2013.sales.fed).toBeNull();
    expect(r2013.sales.gap).toBeNull();
    expect(r2013.fedSalesNotReported).toBe(true);
    expect(r2013.result.fed).toBe(10 * B);
  });

  test("2011 uses fair value less amortised cost where no unrealised gain is printed", () => {
    const r2011 = rows.find((r) => r.year === 2011)!;
    expect(r2011.fedUnrealisedFromCost).toBe(true);
    // 10 + 1 + 5 - (105 - 100).
    expect(r2011.result.fed).toBe(11 * B);
  });

  test("the table reads Not available yet for ours and Not reported for the Fed's", () => {
    const unset = pageData((asOf, r) => ({
      asOf,
      ok: true,
      rows:
        asOf === "2013-12-31"
          ? withMeasure(r, "TREASURY_NOTE", "MARKET_VALUE", null, [
              { code: "TIPS_NO_CPI", measure: "MARKET_VALUE" },
            ])
          : r,
    }));
    const v = somaPnlDateViews(unset.dates);
    const compare = comparisonRows(v, fakeFed);
    render(SomaPnlCompare, {
      props: { rows: compare, notes: comparisonNotes(compare, v) },
    });
    const table = document.querySelector("table")!;
    const row2013 = [...table.querySelectorAll("tbody tr")].find(
      (tr) => tr.querySelector("th")?.textContent === "2013"
    ) as HTMLElement;
    const cells = [...row2013.querySelectorAll("td")].map((td) =>
      td.textContent?.trim()
    );
    // Market value: ours unset, so no gap; sales: the Fed prints none.
    expect(cells.slice(3, 6)).toEqual([NOT_AVAILABLE, "150.0", "—"]);
    expect(cells.slice(6, 9)).toEqual(["3.00", "Not reported", "—"]);
    expect(cells).not.toContain("0.00");
    expect(
      within(document.body).getByText(
        /Our year-end market value isn't available yet for 2013: some TIPS have no inflation index/
      )
    ).toBeTruthy();
  });
});

/** Our realised gain at year-ends 2010 to 2012, $ billions, on Notes (Bonds
 * add k, so the sales are R2011 + 1 - R2010 and R2012 + 2 - R2011 - 1). */
function withSales(notes: Record<string, number | null>, warn = false) {
  return pageData((asOf, rows) => ({
    asOf,
    ok: true,
    rows:
      asOf in notes
        ? withMeasure(
            rows,
            "TREASURY_NOTE",
            "REALIZED_PROFIT_LOSS",
            notes[asOf] === null ? null : notes[asOf]! * B,
            warn && notes[asOf] === null
              ? [{ code: "LOT_INCOMPLETE", measure: "REALIZED_PROFIT_LOSS" }]
              : []
          )
        : rows,
  }));
}

/** 2011: 1.81 + 1 - 0 = 2.81; 2012: 16.26 + 2 - 2.81 = 15.45. */
const LIVE_SALES = {
  "2010-12-31": 0,
  "2011-12-31": 1.81,
  "2012-12-31": 16.26,
};

const BOARD_2012 = FED_SOURCES.find((s) => s.id === "board-2012")!.url;

function notesOf(data: SomaPnlPageData) {
  const views = somaPnlDateViews(data.dates);
  const rows = comparisonRows(views);
  return { rows, notes: comparisonNotes(rows, views) };
}

const costNote = (notes: ReturnType<typeof notesOf>["notes"]) =>
  notes.find((n) => n.text.includes("different cost method"));

describe("US-457: why our gains on sales differ (metric 1)", () => {
  test("the note gives ours and our recalculation on the Fed's method, with the 2012 link", () => {
    const note = costNote(notesOf(withSales(LIVE_SALES)).notes)!;
    expect(note).toBeTruthy();
    expect(note.text).toContain("Ours: 2.81 for 2011 and 15.45 for 2012.");
    expect(note.text).toContain(
      "Our recalculation of the same sales on the Fed's method: 2.13 and 13.84."
    );
    expect(note.text).toContain("average cost");
    expect(note.link).toEqual({
      label: "Fed combined statements, 2012: accounting policies",
      href: BOARD_2012,
    });
    expect(BOARD_2012).toBe(
      "https://www.federalreserve.gov/monetarypolicy/files/BSTcombinedfinstmt2012.pdf"
    );
  });

  test("it renders under Why they differ with its link; the table still reads 2.81 and 15.45", () => {
    const { rows, notes } = notesOf(withSales(LIVE_SALES));
    render(SomaPnlCompare, { props: { rows, notes } });
    const why = screen.getByRole("heading", { name: "Why they differ" })
      .parentElement as HTMLElement;
    const link = within(why).getByRole("link", {
      name: "Fed combined statements, 2012: accounting policies",
    });
    expect(link.getAttribute("href")).toBe(BOARD_2012);
    expect(why.textContent).toContain("2.13 and 13.84");
    expect(document.querySelector(".sources")!.textContent).not.toContain(
      "2.13"
    );
    const salesOf = (year: string) => {
      const tr = [...document.querySelectorAll("tbody tr")].find(
        (r) => r.querySelector("th")?.textContent === year
      )!;
      return tr.querySelectorAll("td")[6].textContent?.trim();
    };
    expect(salesOf("2011")).toBe("2.81");
    expect(salesOf("2012")).toBe("15.45");
  });

  test("no note when ours isn't above the Fed's in 2011 (2.00 against 2.26)", () => {
    const { rows, notes } = notesOf(
      withSales({ ...LIVE_SALES, "2011-12-31": 1, "2012-12-31": 15.45 + 1 })
    );
    expect(rows.find((r) => r.year === 2011)!.sales.ours).toEqual({
      ok: true,
      value: 2 * B,
    });
    expect(costNote(notes)).toBeUndefined();
  });

  test("no note when ours isn't above the Fed's in 2012 (13.00 against 13.26)", () => {
    const { rows, notes } = notesOf(
      withSales({ ...LIVE_SALES, "2012-12-31": 13.81 })
    );
    const sales = rows.find((r) => r.year === 2012)!.sales.ours;
    expect(sales?.ok && tableBillions(sales.value, 2)).toBe("13.00");
    expect(costNote(notes)).toBeUndefined();
  });

  test.each([
    ["2011", "2010-12-31"],
    ["2012", "2012-12-31"],
  ])(
    "no note when our %s sales aren't available; the unavailable note shows",
    (year, asOf) => {
      const { notes } = notesOf(
        withSales({ ...LIVE_SALES, [asOf]: null }, true)
      );
      expect(costNote(notes)).toBeUndefined();
      const unavailable = notes.find((n) =>
        n.text.startsWith("Our gain or loss on sales isn't available yet for")
      )!;
      expect(unavailable.text).toContain(year);
      expect(unavailable.codes).toEqual(["LOT_INCOMPLETE"]);
    }
  );
});

describe("US-457: a closed bills row from the ledger (metric 2)", () => {
  const BILLS_END = "2012-12-31";
  function withBills(value: 0 | null) {
    return pageData((asOf, rows) => ({
      asOf,
      ok: true,
      rows:
        asOf === BILLS_END
          ? [
              ...rows,
              row(
                "TBILL",
                {
                  DIRECTED_QUANTITY: 0,
                  MARKET_VALUE: value,
                  ACCRUED_INTEREST: value,
                  PROFIT_LOSS: value,
                },
                value === null
                  ? [{ code: "UNSUPPORTED_IN_VIEW", measure: "" }]
                  : []
              ),
            ]
          : rows,
    }));
  }
  const baseline = notesOf(pageData()).rows;
  const baseBars = yearBars(somaPnlDateViews(pageData().dates));

  test("explicit zeros give 2012 and 2013 a number in the table and the chart", () => {
    const data = withBills(0);
    const { rows } = notesOf(data);
    const bars = yearBars(somaPnlDateViews(data.dates));
    for (const year of [2012, 2013]) {
      const r = rows.find((x) => x.year === year)!;
      expect(r.result.ours?.ok).toBe(true);
      expect(bars.find((b) => b.year === year)!.result).not.toBeNull();
    }
    expect(rows.find((x) => x.year === 2012)!.marketValue.ours?.ok).toBe(true);
    // A row of zeros adds nothing: every year matches the fixture without it.
    expect(rows).toEqual(baseline);
    expect(bars).toEqual(baseBars);
  });

  test("the same row with those measures absent stays Not available yet", () => {
    const data = withBills(null);
    const { rows, notes } = notesOf(data);
    const bars = yearBars(somaPnlDateViews(data.dates));
    for (const year of [2012, 2013]) {
      expect(rows.find((x) => x.year === year)!.result.ours?.ok).toBe(false);
      expect(bars.find((b) => b.year === year)!.result).toBeNull();
    }
    expect(rows.find((x) => x.year === 2012)!.marketValue.ours?.ok).toBe(false);
    // The neighbours are unaffected.
    for (const year of [2011, 2014]) {
      expect(rows.find((x) => x.year === year)).toEqual(
        baseline.find((x) => x.year === year)
      );
      expect(bars.find((b) => b.year === year)).toEqual(
        baseBars.find((b) => b.year === year)
      );
    }
    const result = notes.find((n) =>
      n.text.startsWith("Our result for the year isn't available yet for")
    )!;
    expect(result.text).toContain("2012 and 2013");
    expect(result.codes).toEqual(["UNSUPPORTED_IN_VIEW"]);

    render(SomaPnlCompare, { props: { rows, notes } });
    const tr = [...document.querySelectorAll("tbody tr")].find(
      (r) => r.querySelector("th")?.textContent === "2012"
    )!;
    expect(tr.querySelectorAll("td")[0].textContent?.trim()).toBe(
      NOT_AVAILABLE
    );
  });
});
