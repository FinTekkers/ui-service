/**
 * US-505 metric 3: the SOMA average coupon with one public series
 * missing. The card (SomaCouponRate.svelte) renders; the figure
 * (somaCouponSpec) is asserted as an object, per the Vitest Plotly gotcha:
 * Plotly itself never draws here.
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import {
  lowLabelPlacement,
  somaCouponSpec,
  spreadEndLabels,
} from "$lib/free/charts";
import {
  SOMA_COUPON_LINE_NAMES,
  SOMA_COUPON_NOTE,
  SOMA_COUPON_SCOPE,
  SOMA_COUPON_SOURCES,
  somaCouponUnavailable,
  type RatePoint,
  type Section,
  type SomaCouponView,
} from "$lib/free/soma";
import { somaCouponView, type SomaCouponWeeks } from "$lib/server/soma-coupon";
import SomaCouponRate from "../components/free/soma/SomaCouponRate.svelte";

const AS_OF = "2026-12-23";
const AS_OF_LABEL = "Dec 23, 2026";

// Two month-ends and the page's week, with $150.0B of bills and $25.0B of
// floating-rate notes left out.
const WEEKS: SomaCouponWeeks = {
  badFrom: null,
  leftOutBadFrom: null,
  weeks: [
    {
      week: "2026-10-28",
      avgCouponPct: 2.1,
      face: "1000000000000",
      leftOut: { bills: "150000000000", frns: "25000000000" },
    },
    {
      week: "2026-11-25",
      avgCouponPct: 2.12,
      face: "1500000000000",
      leftOut: { bills: "150000000000", frns: "25000000000" },
    },
    {
      week: "2026-12-23",
      avgCouponPct: 2.15,
      face: "1200000000000",
      leftOut: { bills: "150000000000", frns: "25000000000" },
    },
  ],
};

const EFFR: RatePoint[] = [
  { date: "2026-11-25", pct: 4.25 },
  { date: "2026-12-22", pct: 4.25 },
  { date: "2026-12-23", pct: 4.25 },
];

const GOVDEBT: RatePoint[] = [
  { date: "2026-10-31", pct: 3.42 },
  { date: "2026-11-30", pct: 3.45 },
  { date: "2026-12-31", pct: 3.5 },
];

function viewOf(
  effr: RatePoint[] | null,
  govDebt: RatePoint[] | null,
  weeks: SomaCouponWeeks = WEEKS
): SomaCouponView {
  const view = somaCouponView(weeks, AS_OF, effr, govDebt);
  if (!view) throw new Error("expected a view");
  return view;
}

function sectionOf(view: SomaCouponView): Section<SomaCouponView> {
  return { ok: true, data: view };
}

function traceNames(view: SomaCouponView): unknown[] {
  return somaCouponSpec(view).data.map((t) => t.name);
}

function labelTexts(view: SomaCouponView, plotWidth?: number): string[] {
  return (
    somaCouponSpec(view, plotWidth).layout.annotations as { text: string }[]
  ).map((a) => a.text);
}

describe("SomaCouponRate with a series missing", () => {
  test("metric 3: with no EFFR the spec keeps the other two traces and the card names the missing source", () => {
    const view = viewOf(null, GOVDEBT);
    expect(view.effr).toEqual([]);
    expect(traceNames(view)).toEqual([
      SOMA_COUPON_LINE_NAMES.govDebt,
      SOMA_COUPON_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `3.45% · ${SOMA_COUPON_LINE_NAMES.govDebt}`,
      `2.15% · ${SOMA_COUPON_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaCouponRate, {
      props: { coupon: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "Fed funds target not shown: the New York Fed's rates API could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("not shown: the Treasury");
    expect(screen.getByTestId("coupon-plot")).toHaveAccessibleName(
      "What the Fed's Treasury debt pays, January 2019 to Dec 23, 2026: " +
        "SOMA Treasury debt from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "All US government debt ends 3.45%"
    );
    unmount();
  });

  test("metric 3: with no Fiscal Data the spec keeps the other two traces and the card names the missing source", () => {
    const view = viewOf(EFFR, null);
    expect(view.effr).toEqual([
      { date: "2026-11-25", pct: 4.25 },
      { date: "2026-12-23", pct: 4.25 },
    ]);
    expect(traceNames(view)).toEqual([
      SOMA_COUPON_LINE_NAMES.effr,
      SOMA_COUPON_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `4.25% · ${SOMA_COUPON_LINE_NAMES.effr}`,
      `2.15% · ${SOMA_COUPON_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaCouponRate, {
      props: { coupon: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "All US government debt not shown: the Treasury's Fiscal Data series could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("Fed funds target not shown");
    expect(screen.getByTestId("coupon-plot")).toHaveAccessibleName(
      "What the Fed's Treasury debt pays, January 2019 to Dec 23, 2026: " +
        "SOMA Treasury debt from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "Fed funds target, upper bound ends 4.25%"
    );
    unmount();
  });

  test("both series present: three traces, the four headlines, the left-out text, the coupon note and the three sources", () => {
    const view = viewOf(EFFR, GOVDEBT);
    expect(view.missing).toEqual([]);
    expect(traceNames(view)).toEqual([
      SOMA_COUPON_LINE_NAMES.govDebt,
      SOMA_COUPON_LINE_NAMES.effr,
      SOMA_COUPON_LINE_NAMES.fed,
    ]);

    const { container, unmount } = render(SomaCouponRate, {
      props: { coupon: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const section = within(container).getByRole("region", {
      name: "What the Fed's Treasury debt pays",
    });
    const figures = [...section.querySelectorAll(".figure")];
    expect(figures.map((f) => f.textContent)).toEqual([
      "2.15%",
      "2",
      "2.10%",
      "$1.20 trillion",
    ]);
    const text = (section.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("average coupon on SOMA Treasury debt");
    expect(text).toContain("months in a row the average has risen");
    expect(text).toContain("lowest month, October 2026");
    expect(text).toContain("of SOMA Treasury debt counted");
    expect(text).toContain(
      "Bills ($150.0 billion) and floating-rate notes ($25.0 billion) " +
        "are left out of the SOMA line: the SOMA report gives no coupon for them."
    );
    expect(text).toContain(SOMA_COUPON_SCOPE);
    expect(text).toContain(SOMA_COUPON_NOTE);
    expect(text).toContain("Where each line comes from:");
    const items = within(section).getByRole("list").querySelectorAll("li");
    expect(items).toHaveLength(SOMA_COUPON_SOURCES.length);
    const links = within(section).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      SOMA_COUPON_SOURCES.map((s) => s.href)
    );
    expect(links.map((a) => a.textContent)).toEqual(
      SOMA_COUPON_SOURCES.map((s) => s.line)
    );
    for (const source of SOMA_COUPON_SOURCES) {
      expect(text).toContain(`${source.line}: ${source.text}.`);
    }
    // No stray space before the entries' full stops.
    expect(text).not.toContain(" .");
    expect(text).not.toContain("not shown");
    unmount();
  });

  test("guardrail (R6): with no left-out figure the card still names bills and FRNs, with no dollar figure and no $0", () => {
    const view = viewOf(EFFR, GOVDEBT, {
      ...WEEKS,
      leftOutBadFrom: "2026-12-01",
    });
    expect(view.leftOut).toBeNull();
    const { container, unmount } = render(SomaCouponRate, {
      props: { coupon: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const leftOut = screen.getByText(/left out of the SOMA line/);
    expect(leftOut.textContent).toBe(
      "Bills and floating-rate notes are left out of the SOMA line: " +
        "the SOMA report gives no coupon for them."
    );
    expect(leftOut.textContent).not.toContain("$");
    expect(container.textContent).not.toContain("$0");
    unmount();
  });

  test("loading, then unavailable with no chart", () => {
    const loading = render(SomaCouponRate, {
      props: { coupon: null, asOfLabel: AS_OF_LABEL },
    });
    expect(loading.container.textContent).toContain(
      "Loading the SOMA average coupon for Dec 23, 2026…"
    );
    loading.unmount();

    const failed = render(SomaCouponRate, {
      props: {
        coupon: { ok: false, message: somaCouponUnavailable(AS_OF_LABEL) },
        asOfLabel: AS_OF_LABEL,
      },
    });
    expect(failed.container.textContent).toContain(
      somaCouponUnavailable(AS_OF_LABEL)
    );
    expect(
      failed.container.querySelector("[data-testid=coupon-plot]")
    ).toBeNull();
    failed.unmount();
  });
});

describe("somaCouponSpec labels", () => {
  test("on a narrow plot the end labels keep the value only", () => {
    expect(labelTexts(viewOf(EFFR, GOVDEBT), 375).slice(0, 3)).toEqual([
      "3.45%",
      "4.25%",
      "2.15%",
    ]);
  });

  test("with the low at the latest point the label goes to its left", () => {
    // Averages fall to the page's week: the low is the latest point.
    const falling: SomaCouponWeeks = {
      badFrom: null,
      leftOutBadFrom: null,
      weeks: [
        {
          week: "2026-10-28",
          avgCouponPct: 2.15,
          face: "1000000000000",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2026-11-25",
          avgCouponPct: 2.12,
          face: "1500000000000",
          leftOut: { bills: "0", frns: "0" },
        },
        {
          week: "2026-12-23",
          avgCouponPct: 2.1,
          face: "1200000000000",
          leftOut: { bills: "0", frns: "0" },
        },
      ],
    };
    const view = viewOf(EFFR, GOVDEBT, falling);
    expect(view.low).toEqual({ date: "2026-12-23", pct: 2.1 });
    for (const plotWidth of [undefined, 375]) {
      const low = (
        somaCouponSpec(view, plotWidth).layout.annotations as {
          text: string;
          ax?: number;
        }[]
      ).find((a) => a.text.startsWith("Lowest"));
      expect(low?.text).toBe("Lowest 2.10%<br>Dec 23, 2026");
      expect(low?.ax ?? 0).toBeLessThan(0);
    }
  });

  test("on a plot too narrow for any corner the low-point label is left out", () => {
    const view = viewOf(EFFR, GOVDEBT);
    const texts = labelTexts(view, 100);
    expect(texts).toHaveLength(3);
    expect(texts.some((t) => t.startsWith("Lowest"))).toBe(false);
    // The low is still in the headline.
    expect(view.low).toEqual({ date: "2026-10-28", pct: 2.1 });
  });

  test("the low-point label sits where it clears the lines", () => {
    const view = viewOf(EFFR, GOVDEBT);
    const low = (
      somaCouponSpec(view).layout.annotations as {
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

  // The real March 2022 values — the SOMA low of 1.93%, government
  // debt at 1.61%, and the funds target stepping from 0.25% to 0.50% —
  // in a chart spanning the lines' real ranges, as the page draws it.
  // Points every half year keep every segment local, as the page's
  // monthly points do.
  const FACE = "1000000000000";
  const MARCH_2022: SomaCouponView = {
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
    ).map(([date, pct]) => ({ date, pct, face: FACE })),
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
    govDebt: (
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
    low: { date: "2022-03-30", pct: 1.93 },
    risingMonths: 1,
    faceNow: FACE,
    leftOut: { bills: "0", frns: "0" },
    missing: [],
  };

  test("metric 4 (R13): with the real March 2022 values a corner clears all three lines, off the crossed first position, at 800 and 375 px", () => {
    for (const plotWidth of [800, 375]) {
      const placed = lowLabelPlacement(
        MARCH_2022,
        plotWidth,
        260,
        somaCouponSpec(MARCH_2022).layout.yaxis.range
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
