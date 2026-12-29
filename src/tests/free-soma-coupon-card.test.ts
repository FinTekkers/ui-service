/**
 * US-507 metric 3: the SOMA book yield with one public series missing,
 * and the gap sentence between the two headline rates. The card
 * (SomaCouponRate.svelte) renders; the figure (somaBookYieldSpec) is
 * asserted as an object, per the Vitest Plotly gotcha: Plotly itself
 * never draws here.
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import {
  lowLabelPlacement,
  somaBookYieldSpec,
  spreadEndLabels,
} from "$lib/free/charts";
import {
  SOMA_BOOK_YIELD_LINE_NAMES,
  SOMA_BOOK_YIELD_SOURCES,
  bookYieldGapText,
  monthLabel,
  somaBookYieldCovered,
  somaBookYieldLeftOut,
  somaBookYieldUnavailable,
  type RatePoint,
  type Section,
  type SomaBookYieldView,
} from "$lib/free/soma";
import {
  somaBookYieldView,
  type SomaBookYieldWeeks,
} from "$lib/server/soma-book-yield";
import SomaCouponRate from "../components/free/soma/SomaCouponRate.svelte";

const AS_OF = "2026-12-23";
const AS_OF_LABEL = "Dec 23, 2026";

// Two month-ends and the page's week, 95.5% covered at the latest, with
// $150.0B of TIPS and $25.0B of floating-rate notes left out.
const WEEKS: SomaBookYieldWeeks = {
  badFrom: null,
  leftOutBadFrom: null,
  latestHoldings: null,
  weeks: [
    {
      week: "2026-10-28",
      avgYieldPct: 2.1,
      face: "1000000000000",
      coveredPct: 100,
      leftOut: { tips: "150000000000", frns: "25000000000" },
    },
    {
      week: "2026-11-25",
      avgYieldPct: 2.12,
      face: "1500000000000",
      coveredPct: 98.5,
      leftOut: { tips: "150000000000", frns: "25000000000" },
    },
    {
      week: "2026-12-23",
      avgYieldPct: 2.15,
      face: "1200000000000",
      coveredPct: 95.5,
      leftOut: { tips: "150000000000", frns: "25000000000" },
    },
  ],
};

const EFFR: RatePoint[] = [
  { date: "2026-11-25", pct: 4.25 },
  { date: "2026-12-22", pct: 4.25 },
  { date: "2026-12-23", pct: 4.25 },
];

const MARKETABLE: RatePoint[] = [
  { date: "2026-10-31", pct: 3.42 },
  { date: "2026-11-30", pct: 3.45 },
  { date: "2026-12-31", pct: 3.5 },
];

function viewOf(
  effr: RatePoint[] | null,
  marketable: RatePoint[] | null,
  weeks: SomaBookYieldWeeks = WEEKS
): SomaBookYieldView {
  const view = somaBookYieldView(weeks, AS_OF, effr, marketable);
  if (!view) throw new Error("expected a view");
  return view;
}

function sectionOf(view: SomaBookYieldView): Section<SomaBookYieldView> {
  return { ok: true, data: view };
}

function traceNames(view: SomaBookYieldView): unknown[] {
  return somaBookYieldSpec(view).data.map((t) => t.name);
}

function labelTexts(view: SomaBookYieldView, plotWidth?: number): string[] {
  return (
    somaBookYieldSpec(view, plotWidth).layout.annotations as { text: string }[]
  ).map((a) => a.text);
}

const REGION = "The Fed's book yield and the Treasury's marketable rate";

describe("SomaCouponRate with a series missing", () => {
  test("metric 3: with no EFFR the spec keeps the other two traces and the card names the missing source", () => {
    const view = viewOf(null, MARKETABLE);
    expect(view.effr).toEqual([]);
    expect(traceNames(view)).toEqual([
      SOMA_BOOK_YIELD_LINE_NAMES.marketable,
      SOMA_BOOK_YIELD_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `3.45% · ${SOMA_BOOK_YIELD_LINE_NAMES.marketable}`,
      `2.15% · ${SOMA_BOOK_YIELD_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaCouponRate, {
      props: { bookYield: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "Fed funds target not shown: the New York Fed's rates API could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("not shown: the Treasury");
    expect(screen.getByTestId("coupon-plot")).toHaveAccessibleName(
      "The Fed's book yield and the Treasury's marketable rate, January 2019 to Dec 23, 2026: " +
        "Fed's book yield from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "Treasury marketable debt ends 3.45%"
    );
    unmount();
  });

  test("metric 3: with no Fiscal Data the spec keeps the other two traces and the card names the missing source", () => {
    const view = viewOf(EFFR, null);
    expect(view.marketableNow).toBeNull();
    expect(view.effr).toEqual([
      { date: "2026-11-25", pct: 4.25 },
      { date: "2026-12-23", pct: 4.25 },
    ]);
    expect(traceNames(view)).toEqual([
      SOMA_BOOK_YIELD_LINE_NAMES.effr,
      SOMA_BOOK_YIELD_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `4.25% · ${SOMA_BOOK_YIELD_LINE_NAMES.effr}`,
      `2.15% · ${SOMA_BOOK_YIELD_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaCouponRate, {
      props: { bookYield: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "Treasury marketable debt not shown: the Treasury's Fiscal Data series could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("Fed funds target not shown");
    // No government headline and no gap sentence without its month.
    expect(
      within(container)
        .getByRole("region", { name: REGION })
        .querySelectorAll(".headline .figure")
    ).toHaveLength(3);
    expect(container.textContent).not.toContain("points below");
    expect(container.textContent).not.toContain("points above");
    expect(screen.getByTestId("coupon-plot")).toHaveAccessibleName(
      "The Fed's book yield and the Treasury's marketable rate, January 2019 to Dec 23, 2026: " +
        "Fed's book yield from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "Fed funds target, upper bound ends 4.25%"
    );
    unmount();
  });

  test("both series present: three traces, the four headlines, the gap sentence, the covered share, the left-out text and the three sources", () => {
    const view = viewOf(EFFR, MARKETABLE);
    expect(view.missing).toEqual([]);
    expect(view.marketableNow).toEqual({ date: "2026-11-30", pct: 3.45 });
    expect(traceNames(view)).toEqual([
      SOMA_BOOK_YIELD_LINE_NAMES.marketable,
      SOMA_BOOK_YIELD_LINE_NAMES.effr,
      SOMA_BOOK_YIELD_LINE_NAMES.fed,
    ]);
    const hover = somaBookYieldSpec(view).data.map((t) => t.hovertemplate);
    expect(hover).toContain("Fed's book yield: %{y:.2f}%<extra></extra>");

    const { container, unmount } = render(SomaCouponRate, {
      props: { bookYield: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const section = within(container).getByRole("region", { name: REGION });
    const figures = [...section.querySelectorAll(".figure")];
    expect(figures.map((f) => f.textContent)).toEqual([
      "2.15%",
      "3.45%",
      "2.10%",
      "$1.20 trillion",
    ]);
    const text = (section.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("average book yield on SOMA bills, notes and bonds");
    expect(text).toContain("Treasury marketable debt, November 2026");
    expect(text).toContain("lowest month, October 2026");
    expect(text).toContain(
      "of SOMA bills, notes and bonds counted, 95.5% of face covered"
    );
    expect(text).toContain(
      "The Fed's book yield of 2.15% is 1.30 points below the Treasury's 3.45% for November 2026."
    );
    expect(text).toContain(somaBookYieldCovered(95.5));
    expect(text).toContain(
      "TIPS ($150.0 billion), floating-rate notes ($25.0 billion) " +
        "and mortgage securities are left out of both lines."
    );
    expect(text).toContain("Where each line comes from:");
    const items = within(section).getByRole("list").querySelectorAll("li");
    expect(items).toHaveLength(SOMA_BOOK_YIELD_SOURCES.length);
    const links = within(section).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      SOMA_BOOK_YIELD_SOURCES.map((s) => s.href)
    );
    expect(links.map((a) => a.textContent)).toEqual(
      SOMA_BOOK_YIELD_SOURCES.map((s) => s.line)
    );
    for (const source of SOMA_BOOK_YIELD_SOURCES) {
      expect(text).toContain(`${source.line}: ${source.text}.`);
    }
    // No stray space before the entries' full stops.
    expect(text).not.toContain(" .");
    expect(text).not.toContain("not shown");
    // No coupon wording for the Fed's line anywhere on the card.
    expect(text).not.toMatch(/coupon/i);
    expect(text).not.toContain("includes floating-rate notes");
    unmount();
  });

  test("a published 3.355 reads 3.36 in the tile, the sentence and the chart", () => {
    const view = viewOf(EFFR, [
      { date: "2026-10-31", pct: 3.355 },
      { date: "2026-11-30", pct: 3.355 },
    ]);
    // Rounded once in the view, so every place agrees.
    expect(view.marketable.map((p) => p.pct)).toEqual([3.36, 3.36]);
    expect(view.marketableNow).toEqual({ date: "2026-11-30", pct: 3.36 });

    const { container, unmount } = render(SomaCouponRate, {
      props: { bookYield: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const section = within(container).getByRole("region", { name: REGION });
    const figures = [...section.querySelectorAll(".figure")];
    expect(figures.map((f) => f.textContent)[1]).toBe("3.36%");
    const text = (section.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("the Treasury's 3.36% for November 2026.");
    expect(labelTexts(view)[0]).toBe(
      `3.36% · ${SOMA_BOOK_YIELD_LINE_NAMES.marketable}`
    );
    unmount();
  });

  test("guardrail: with no left-out figure the card still names TIPS, FRNs and mortgage securities, with no dollar figure and no $0", () => {
    const view = viewOf(EFFR, MARKETABLE, {
      ...WEEKS,
      leftOutBadFrom: "2026-12-01",
      latestHoldings: null,
    });
    expect(view.leftOut).toBeNull();
    const { container, unmount } = render(SomaCouponRate, {
      props: { bookYield: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const leftOut = screen.getByText(/left out of both lines/);
    expect(leftOut.textContent).toBe(
      "TIPS, floating-rate notes and mortgage securities are left out of both lines."
    );
    expect(leftOut.textContent).not.toContain("$");
    expect(somaBookYieldLeftOut(null)).toBe(leftOut.textContent);
    expect(container.textContent).not.toContain("$0");
    unmount();
  });

  test("loading, then unavailable with no chart", () => {
    const loading = render(SomaCouponRate, {
      props: { bookYield: null, asOfLabel: AS_OF_LABEL },
    });
    expect(loading.container.textContent).toContain(
      "Loading the SOMA book yield for Dec 23, 2026…"
    );
    loading.unmount();

    const failed = render(SomaCouponRate, {
      props: {
        bookYield: {
          ok: false,
          message: somaBookYieldUnavailable(AS_OF_LABEL),
        },
        asOfLabel: AS_OF_LABEL,
      },
    });
    expect(failed.container.textContent).toContain(
      somaBookYieldUnavailable(AS_OF_LABEL)
    );
    expect(failed.container.textContent).toContain(
      "Where each line comes from:"
    );
    expect(
      failed.container.querySelector("[data-testid=coupon-plot]")
    ).toBeNull();
    failed.unmount();
  });
});

describe("bookYieldGapText", () => {
  test("below, above and equal read correctly from the rounded figures", () => {
    expect(bookYieldGapText(2.15, 3.45, "November 2026")).toBe(
      "The Fed's book yield of 2.15% is 1.30 points below the Treasury's 3.45% for November 2026."
    );
    // The Fed's yield the higher one: the sentence turns around.
    expect(bookYieldGapText(3.9, 3.45, "November 2026")).toBe(
      "The Fed's book yield of 3.90% is 0.45 points above the Treasury's 3.45% for November 2026."
    );
    expect(bookYieldGapText(3, 3, "November 2026")).toBe(
      "The Fed's book yield of 3.00% is the same as the Treasury's 3.00% for November 2026."
    );
    // Equal when rounded but not raw: still the same, as the headlines show.
    expect(bookYieldGapText(2.924, 2.9244, "November 2026")).toBe(
      "The Fed's book yield of 2.92% is the same as the Treasury's 2.92% for November 2026."
    );
  });

  test("the gap is the rounded figures' difference", () => {
    expect(bookYieldGapText(2.149, 3.451, "November 2026")).toBe(
      "The Fed's book yield of 2.15% is 1.30 points below the Treasury's 3.45% for November 2026."
    );
    expect(monthLabel("2026-11-30")).toBe("November 2026");
  });
});

describe("somaBookYieldSpec labels", () => {
  test("on a narrow plot the end labels keep the value only", () => {
    expect(labelTexts(viewOf(EFFR, MARKETABLE), 375).slice(0, 3)).toEqual([
      "3.45%",
      "4.25%",
      "2.15%",
    ]);
  });

  test("with the low at the latest point the label goes to its left", () => {
    // Yields fall to the page's week: the low is the latest point.
    const falling: SomaBookYieldWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      latestHoldings: null,
      weeks: [
        {
          week: "2026-10-28",
          avgYieldPct: 2.15,
          face: "1000000000000",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2026-11-25",
          avgYieldPct: 2.12,
          face: "1500000000000",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
        {
          week: "2026-12-23",
          avgYieldPct: 2.1,
          face: "1200000000000",
          coveredPct: 100,
          leftOut: { tips: "0", frns: "0" },
        },
      ],
    };
    const view = viewOf(EFFR, MARKETABLE, falling);
    expect(view.low).toEqual({ date: "2026-12-23", pct: 2.1 });
    for (const plotWidth of [undefined, 375]) {
      const low = (
        somaBookYieldSpec(view, plotWidth).layout.annotations as {
          text: string;
          ax?: number;
        }[]
      ).find((a) => a.text.startsWith("Lowest"));
      expect(low?.text).toBe("Lowest 2.10%<br>Dec 23, 2026");
      expect(low?.ax ?? 0).toBeLessThan(0);
    }
  });

  test("on a plot too narrow for any corner the low-point label is left out", () => {
    const view = viewOf(EFFR, MARKETABLE);
    const texts = labelTexts(view, 100);
    expect(texts).toHaveLength(3);
    expect(texts.some((t) => t.startsWith("Lowest"))).toBe(false);
    // The low is still in the headline.
    expect(view.low).toEqual({ date: "2026-10-28", pct: 2.1 });
  });

  test("the low-point label sits where it clears the lines", () => {
    const view = viewOf(EFFR, MARKETABLE);
    const low = (
      somaBookYieldSpec(view).layout.annotations as {
        x: string;
        text: string;
        align?: string;
        xanchor?: string;
        yanchor?: string;
        ax?: number;
        ay?: number;
      }[]
    ).find((a) => a.text.startsWith("Lowest"));
    expect(low?.x).toBe("2026-10-28");
    expect(low?.text).toBe("Lowest 2.10%<br>Oct 28, 2026");
    expect(low?.align).toBe("left");
    expect(low?.xanchor).toBe("left");
    expect(low?.yanchor).toBe("bottom");
    expect(low?.ax).toBe(12);
    expect(low?.ay).toBe(-14);
  });

  // The March 2022 values as book yields — the SOMA low of 1.93%,
  // marketable debt at 1.61%, and the funds target stepping from 0.25%
  // to 0.50% — in a chart spanning the lines' real ranges, as the page
  // draws it. Points every half year keep every segment local, as the
  // page's monthly points do.
  const FACE = "1000000000000";
  const MARCH_2022: SomaBookYieldView = {
    fed: (
      [
        ["2019-01-30", 3.04],
        ["2019-07-31", 2.8],
        ["2020-01-29", 2.55],
        ["2020-07-29", 2.3],
        ["2021-01-27", 2.1],
        ["2021-07-28", 2.0],
        ["2022-01-26", 1.94],
        ["2022-02-23", 1.94],
        ["2022-03-30", 1.93],
        ["2022-04-27", 1.95],
        ["2022-07-27", 1.98],
        ["2023-01-25", 2.08],
        ["2024-01-31", 2.3],
        ["2025-01-29", 2.55],
        ["2026-01-28", 2.7],
        ["2026-12-23", 2.93],
      ] as const
    ).map(([date, pct]) => ({ date, pct, face: FACE, coveredPct: 98.8 })),
    effr: (
      [
        ["2019-01-30", 2.5],
        ["2019-07-31", 2.25],
        ["2020-01-29", 1.75],
        ["2020-07-29", 0.25],
        ["2021-01-27", 0.25],
        ["2021-07-28", 0.25],
        ["2022-01-26", 0.25],
        ["2022-02-23", 0.25],
        ["2022-03-30", 0.5],
        ["2022-04-27", 0.5],
        ["2022-07-27", 1.75],
        ["2023-01-25", 4.5],
        ["2024-01-31", 5.25],
        ["2025-01-29", 4.5],
        ["2026-01-28", 4.25],
        ["2026-12-23", 4.25],
      ] as const
    ).map(([date, pct]) => ({ date, pct })),
    marketable: (
      [
        ["2019-01-31", 2.57],
        ["2019-07-31", 2.4],
        ["2020-01-31", 2.2],
        ["2020-07-31", 1.9],
        ["2021-01-31", 1.6],
        ["2021-07-31", 1.5],
        ["2022-01-31", 1.56],
        ["2022-02-28", 1.58],
        ["2022-03-31", 1.61],
        ["2022-04-30", 1.66],
        ["2022-07-31", 1.8],
        ["2023-01-31", 2.5],
        ["2024-01-31", 3.1],
        ["2025-01-31", 3.3],
        ["2026-01-31", 3.5],
        ["2026-11-30", 3.63],
      ] as const
    ).map(([date, pct]) => ({ date, pct })),
    marketableNow: { date: "2026-11-30", pct: 3.63 },
    low: { date: "2022-03-30", pct: 1.93 },
    risingMonths: 1,
    faceNow: FACE,
    coveredPctNow: 98.8,
    leftOut: { tips: "0", frns: "0" },
    missing: [],
  };

  test("metric 4 (R13): with the March 2022 values a corner clears all three lines, off the crossed first position, at 800 and 375 px", () => {
    for (const plotWidth of [800, 375]) {
      const placed = lowLabelPlacement(
        MARCH_2022,
        plotWidth,
        260,
        somaBookYieldSpec(MARCH_2022).layout.yaxis.range
      );
      expect(placed, `at ${plotWidth} px`).not.toBeNull();
      // The check mattered: the first position tried (above-right) is
      // crossed, so the label sits elsewhere.
      expect([placed?.ax, placed?.ay], `at ${plotWidth} px`).not.toEqual([
        12, -14,
      ]);
      const texts = labelTexts(MARCH_2022, plotWidth);
      expect(texts).toContain("Lowest 1.93%<br>Mar 30, 2022");
    }
  });

  test("spreadEndLabels pushes close labels apart, keeps the order and the plot", () => {
    expect(spreadEndLabels([10, 12, 50], 18, 260)).toEqual([10, 28, 50]);
    expect(spreadEndLabels([50, 10], 18, 260)).toEqual([50, 10]);
    expect(spreadEndLabels([250, 255], 18, 260)).toEqual([242, 260]);
  });
});
