/**
 * US-500 metric 3: What the Fed's notes pay with one public series
 * missing. The card (SomaNotesRate.svelte) renders; the figure
 * (somaNotesSpec) is asserted as an object, per the Vitest Plotly gotcha:
 * Plotly itself never draws here.
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import { somaNotesSpec, spreadEndLabels } from "$lib/free/charts";
import {
  SOMA_NOTES_LINE_NAMES,
  SOMA_NOTES_NOTE,
  SOMA_NOTES_SOURCES,
  somaNotesUnavailable,
  type RatePoint,
  type Section,
  type SomaNotesView,
} from "$lib/free/soma";
import {
  somaNotesView,
  type SomaNotesWeeks,
} from "$lib/server/soma-notes";
import SomaNotesRate from "../components/free/soma/SomaNotesRate.svelte";

const AS_OF = "2026-12-23";
const AS_OF_LABEL = "Dec 23, 2026";

// Two month-ends and the page's week; November holds the most face.
const WEEKS: SomaNotesWeeks = {
  badFrom: null,
  weeks: [
    { week: "2026-10-28", avgCouponPct: 2.1, face: "1000000000000" },
    { week: "2026-11-25", avgCouponPct: 2.12, face: "1500000000000" },
    { week: "2026-12-23", avgCouponPct: 2.15, face: "1200000000000" },
  ],
};

const EFFR: RatePoint[] = [
  { date: "2026-11-25", pct: 4.25 },
  { date: "2026-12-22", pct: 4.25 },
  { date: "2026-12-23", pct: 4.25 },
];

const FISCAL: RatePoint[] = [
  { date: "2026-10-31", pct: 3.42 },
  { date: "2026-11-30", pct: 3.45 },
  { date: "2026-12-31", pct: 3.5 },
];

function viewOf(
  effr: RatePoint[] | null,
  fiscal: RatePoint[] | null,
  weeks: SomaNotesWeeks = WEEKS
): SomaNotesView {
  const view = somaNotesView(weeks, AS_OF, effr, fiscal);
  if (!view) throw new Error("expected a view");
  return view;
}

function sectionOf(view: SomaNotesView): Section<SomaNotesView> {
  return { ok: true, data: view };
}

function traceNames(view: SomaNotesView): unknown[] {
  return somaNotesSpec(view).data.map((t) => t.name);
}

function labelTexts(view: SomaNotesView, plotWidth?: number): string[] {
  return (
    somaNotesSpec(view, plotWidth).layout.annotations as { text: string }[]
  ).map((a) => a.text);
}

describe("SomaNotesRate with a series missing", () => {
  test("metric 3: with no EFFR the spec keeps the other two traces and the card names the missing source", () => {
    const view = viewOf(null, FISCAL);
    expect(view.effr).toEqual([]);
    expect(traceNames(view)).toEqual([
      SOMA_NOTES_LINE_NAMES.fiscal,
      SOMA_NOTES_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `3.45% · ${SOMA_NOTES_LINE_NAMES.fiscal}`,
      `2.15% · ${SOMA_NOTES_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaNotesRate, {
      props: { notes: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "Fed funds target not shown: the New York Fed's rates API could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("not shown: the Treasury");
    expect(screen.getByTestId("notes-plot")).toHaveAccessibleName(
      "What the Fed's notes pay, January 2019 to Dec 23, 2026: " +
        "the Fed's notes from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "All Treasury notes ends 3.45%"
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
      SOMA_NOTES_LINE_NAMES.effr,
      SOMA_NOTES_LINE_NAMES.fed,
    ]);
    expect(labelTexts(view)).toEqual([
      `4.25% · ${SOMA_NOTES_LINE_NAMES.effr}`,
      `2.15% · ${SOMA_NOTES_LINE_NAMES.fed}`,
      "Lowest 2.10%<br>Oct 28, 2026",
    ]);

    const { container, unmount } = render(SomaNotesRate, {
      props: { notes: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    expect(
      screen.getByText(
        "All Treasury notes not shown: the Treasury's Fiscal Data series could not be read."
      )
    ).toBeTruthy();
    expect(container.textContent).not.toContain("Fed funds target not shown");
    expect(screen.getByTestId("notes-plot")).toHaveAccessibleName(
      "What the Fed's notes pay, January 2019 to Dec 23, 2026: " +
        "the Fed's notes from 2.10% to 2.15%, lowest 2.10% on Oct 28, 2026; " +
        "Fed funds target, upper bound ends 4.25%"
    );
    unmount();
  });

  test("both series present: three traces, the headlines, the coupon note and the three sources", () => {
    const view = viewOf(EFFR, FISCAL);
    expect(view.missing).toEqual([]);
    expect(traceNames(view)).toEqual([
      SOMA_NOTES_LINE_NAMES.fiscal,
      SOMA_NOTES_LINE_NAMES.effr,
      SOMA_NOTES_LINE_NAMES.fed,
    ]);

    const { container, unmount } = render(SomaNotesRate, {
      props: { notes: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const section = within(container).getByRole("region", {
      name: "What the Fed's notes pay",
    });
    const figures = [...section.querySelectorAll(".figure")];
    expect(figures.map((f) => f.textContent)).toEqual(["2", "$1.20 trillion"]);
    const text = (section.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("months in a row the Fed's average has risen");
    expect(text).toContain(
      "of notes held now, down from $1.50 trillion in November 2026"
    );
    expect(text).toContain(SOMA_NOTES_NOTE);
    const links = within(section).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(
      SOMA_NOTES_SOURCES.map((s) => s.href)
    );
    expect(links.map((a) => a.textContent)).toEqual(
      SOMA_NOTES_SOURCES.map((s) => s.name)
    );
    expect(text).not.toContain("not shown");
    unmount();
  });

  test("when now is the peak the card says it holds the most", () => {
    const weeks: SomaNotesWeeks = {
      badFrom: null,
      weeks: WEEKS.weeks.map((w) =>
        w.week === AS_OF ? { ...w, face: "1600000000000" } : w
      ),
    };
    const view = viewOf(EFFR, FISCAL, weeks);
    expect(view.peakIsNow).toBe(true);
    const { container, unmount } = render(SomaNotesRate, {
      props: { notes: sectionOf(view), asOfLabel: AS_OF_LABEL },
    });
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("$1.60 trillion");
    expect(text).toContain("of notes held now, the most held");
    expect(text).not.toContain("down from");
    unmount();
  });

  test("loading, then unavailable with no chart", () => {
    const loading = render(SomaNotesRate, {
      props: { notes: null, asOfLabel: AS_OF_LABEL },
    });
    expect(loading.container.textContent).toContain(
      "Loading the Fed's notes rate for Dec 23, 2026…"
    );
    loading.unmount();

    const failed = render(SomaNotesRate, {
      props: {
        notes: { ok: false, message: somaNotesUnavailable(AS_OF_LABEL) },
        asOfLabel: AS_OF_LABEL,
      },
    });
    expect(failed.container.textContent).toContain(
      somaNotesUnavailable(AS_OF_LABEL)
    );
    expect(
      failed.container.querySelector("[data-testid=notes-plot]")
    ).toBeNull();
    failed.unmount();
  });
});

describe("somaNotesSpec labels", () => {
  test("on a narrow plot the end labels keep the value only", () => {
    expect(labelTexts(viewOf(EFFR, FISCAL), 375).slice(0, 3)).toEqual([
      "3.45%",
      "4.25%",
      "2.15%",
    ]);
  });

  test("with no room to its right the low-point label is left out", () => {
    // Averages fall to the page's week: the low is the latest point.
    const falling: SomaNotesWeeks = {
      badFrom: null,
      weeks: [
        { week: "2026-10-28", avgCouponPct: 2.15, face: "1000000000000" },
        { week: "2026-11-25", avgCouponPct: 2.12, face: "1500000000000" },
        { week: "2026-12-23", avgCouponPct: 2.1, face: "1200000000000" },
      ],
    };
    const view = viewOf(EFFR, FISCAL, falling);
    expect(view.low).toEqual({ date: "2026-12-23", pct: 2.1 });
    for (const plotWidth of [undefined, 375]) {
      const texts = labelTexts(view, plotWidth);
      expect(texts).toHaveLength(3);
      expect(texts.some((t) => t.startsWith("Lowest"))).toBe(false);
    }
  });

  test("the low-point label sits below-right of the point", () => {
    const view = viewOf(EFFR, FISCAL);
    const low = (
      somaNotesSpec(view).layout.annotations as {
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
    expect(low?.yanchor).toBe("top");
    expect(low?.ax).toBe(55);
    expect(low?.ay).toBe(20);
    const narrow = (
      somaNotesSpec(view, 375).layout.annotations as {
        text: string;
        ax?: number;
      }[]
    ).find((a) => a.text.startsWith("Lowest"));
    expect(narrow?.ax).toBe(10);
  });

  test("spreadEndLabels pushes close labels apart, keeps the order and the plot", () => {
    expect(spreadEndLabels([10, 12, 50], 18, 260)).toEqual([10, 28, 50]);
    expect(spreadEndLabels([50, 10], 18, 260)).toEqual([50, 10]);
    expect(spreadEndLabels([250, 255], 18, 260)).toEqual([242, 260]);
  });
});
