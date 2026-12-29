/**
 * US-509: the two new cards (SomaYieldProjection.svelte and
 * SomaInterestCost.svelte) render their figures, and the figures
 * (somaProjectionSpec, treasuryInterestSpec, gdpNeededSpec) are asserted
 * as objects, per the Vitest Plotly gotcha: Plotly itself never draws
 * here. The drawn traces are covered in the browser
 * (tests/e2e/free-soma-notes.spec.ts).
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import {
  debtPathLabel,
  gdpKey,
  gdpNeededSpec,
  interestMainKey,
  somaProjectionSpec,
  treasuryInterestSpec,
  SOMA_DEBT_PATH_STYLES,
  SOMA_GDP_SUB,
  SOMA_GDP_TITLE,
  SOMA_INTEREST_GDP_COLOR,
  SOMA_INTEREST_LINE_NAMES,
  SOMA_INTEREST_MAIN_SUB,
  SOMA_INTEREST_MAIN_TITLE,
  SOMA_INTEREST_NEEDED_COLOR,
  SOMA_INTEREST_PROJECTED_COLOR,
  SOMA_PROJECTION_GROUP_NAMES,
  SOMA_PROJECTION_KEY,
  SOMA_PROJECTION_LINE_NAMES,
} from "$lib/free/charts";
import {
  SOMA_INTEREST_ASSUMPTIONS,
  SOMA_INTEREST_REGION,
  SOMA_PROJECTION_ASSUMPTIONS,
  SOMA_PROJECTION_REGION,
  TREASURY_INTEREST_NOTES,
  TREASURY_INTEREST_NO_GDP,
  TREASURY_INTEREST_NO_INFLATION,
  somaProjectionUnavailable,
  treasuryInterestUnavailable,
  type BookYieldProjectionView,
  type DebtPathView,
  type InterestCostView,
  type ProjectionLineView,
} from "$lib/free/soma";
import { DEBT_PATHS } from "$lib/server/debtPaths";
import SomaInterestCost from "../components/free/soma/SomaInterestCost.svelte";
import SomaYieldProjection from "../components/free/soma/SomaYieldProjection.svelte";

function lineOf(over: Partial<ProjectionLineView> = {}): ProjectionLineView {
  return {
    start: "2026-11-30",
    points: [
      { date: "2026-11-30", pct: 3.5 },
      { date: "2026-12-30", pct: 3.6 },
    ],
    terminalPct: 5.09,
    halfwayYears: 4.2,
    within025Years: 18.2,
    in10YearsPct: 4.36,
    ...over,
  };
}

function projectionOf(
  fed: ProjectionLineView = lineOf(),
  treasury: ProjectionLineView = lineOf({
    start: "2026-11-30",
    terminalPct: 4.95,
    halfwayYears: 2.8,
    within025Years: 12.7,
    in10YearsPct: 4.68,
  })
): BookYieldProjectionView {
  return {
    fed,
    treasury,
    dates: { fedWeek: "2026-12-23", mspd: "2026-11-30", curve: "2026-12-28" },
  };
}

function pathOf(
  key: DebtPathView["key"],
  over: Partial<DebtPathView> = {}
): DebtPathView {
  const names: Record<
    string,
    { name: string; published: string | null; url: string | null }
  > = {
    "3pct": { name: "3% a year", published: null, url: null },
    cbo: {
      name: "CBO",
      published: "2026-02",
      url: "https://www.cbo.gov/publication/61882",
    },
    pwbm: {
      name: "Penn Wharton",
      published: "2026-12",
      url: "https://budgetmodel.wharton.upenn.edu/p/2026-12-01-the-budget-demographic-and-economic-outlook-2026-2056-november-2026/",
    },
    house: {
      name: "House plan",
      published: "2026-07",
      url: "https://docs.house.gov/meetings/BU/BU00/20260716/119471/HMKP-119-BU00-20260716-SD002.pdf",
    },
  };
  return {
    key,
    ...names[key],
    projection: [
      { month: "2026-11", dollars: 1.074e12 },
      { month: "2036-09", dollars: 2e12 },
    ],
    needed: [
      { years: 1, pct: 10.7 },
      { years: 9, pct: 3.4 },
    ],
    at: { month: "2036-09", debtGrowthPct: 5.8, dollars: 2e12, neededPct: 4.5 },
    ...over,
  };
}

function interestOf(over: Partial<InterestCostView> = {}): InterestCostView {
  return {
    history: [
      { month: "2026-10", dollars: 1.06e12 },
      { month: "2026-11", dollars: 1.074e12 },
    ],
    projection: [
      { month: "2026-11", dollars: 1.074e12 },
      { month: "2026-12", dollars: 1.08e12 },
    ],
    nowDollars: 1.074e12,
    in10YearsDollars: 1.862e12,
    needed: [
      { years: 1, pct: 10.7 },
      { years: 5, pct: 5.4 },
      { years: 10, pct: 3.4 },
      { years: 30, pct: 1.9 },
    ],
    inflation: { date: "2026-12-28", pct: 2.17 },
    gdp: { date: "2026-07-01", pct: 2.3 },
    dates: {
      face: "2026-11",
      avgRate: "2026-11-30",
      curve: "2026-12-28",
      mspd: "2026-11-30",
      inflation: "2026-12-28",
      gdp: "2026-07-01",
    },
    missing: [],
    paths: [pathOf("3pct"), pathOf("cbo"), pathOf("pwbm"), pathOf("house")],
    ...over,
  };
}

describe("somaProjectionSpec", () => {
  test("two lines in 30-year order with a dotted terminal level each", () => {
    const spec = somaProjectionSpec(projectionOf());
    expect(spec.data.map((t) => t.name)).toEqual([
      SOMA_PROJECTION_LINE_NAMES.treasury,
      SOMA_PROJECTION_LINE_NAMES.treasuryLevel,
      SOMA_PROJECTION_LINE_NAMES.fed,
      SOMA_PROJECTION_LINE_NAMES.fedLevel,
    ]);
    const byName = new Map(spec.data.map((t) => [t.name, t]));
    for (const name of [
      SOMA_PROJECTION_LINE_NAMES.treasury,
      SOMA_PROJECTION_LINE_NAMES.fed,
    ]) {
      expect(byName.get(name)?.x).toHaveLength(2);
    }
    for (const name of [
      SOMA_PROJECTION_LINE_NAMES.treasuryLevel,
      SOMA_PROJECTION_LINE_NAMES.fedLevel,
    ]) {
      const level = byName.get(name);
      expect(level?.x).toHaveLength(2);
      expect((level?.line as { dash: string }).dash, `${name} is dotted`).toBe(
        "dot"
      );
    }
    expect(spec.data[1].y).toEqual([4.95, 4.95]);
    expect(spec.data[3].y).toEqual([5.09, 5.09]);
  });

  test("each terminal level hovers under its own name, not its line's", () => {
    const spec = somaProjectionSpec(projectionOf());
    const hover = new Map(spec.data.map((t) => [t.name, t.hovertemplate]));
    expect(hover.get(SOMA_PROJECTION_LINE_NAMES.treasuryLevel)).toBe(
      `${SOMA_PROJECTION_LINE_NAMES.treasuryLevel}: %{y:.2f}%<extra></extra>`
    );
    expect(hover.get(SOMA_PROJECTION_LINE_NAMES.fedLevel)).toBe(
      `${SOMA_PROJECTION_LINE_NAMES.fedLevel}: %{y:.2f}%<extra></extra>`
    );
    expect(hover.get(SOMA_PROJECTION_LINE_NAMES.treasury)).toBe(
      `${SOMA_PROJECTION_LINE_NAMES.treasury}: %{y:.2f}%<extra></extra>`
    );
    expect(hover.get(SOMA_PROJECTION_LINE_NAMES.fed)).toBe(
      `${SOMA_PROJECTION_LINE_NAMES.fed}: %{y:.2f}%<extra></extra>`
    );
  });

  test("the new date charts have no range buttons", () => {
    expect(
      (
        somaProjectionSpec(projectionOf()).layout.xaxis as {
          rangeselector?: unknown;
        }
      ).rangeselector
    ).toBeUndefined();
    expect(
      (
        treasuryInterestSpec(interestOf()).layout.xaxis as {
          rangeselector?: unknown;
        }
      ).rangeselector
    ).toBeUndefined();
    expect(
      (gdpNeededSpec(interestOf()).layout.xaxis as { rangeselector?: unknown })
        .rangeselector
    ).toBeUndefined();
  });
});

describe("treasuryInterestSpec and gdpNeededSpec", () => {
  test("the history is solid and the projection dashed, meeting at the latest month", () => {
    const spec = treasuryInterestSpec(interestOf());
    expect(spec.data.map((t) => t.name)).toEqual([
      SOMA_INTEREST_LINE_NAMES.history,
      SOMA_INTEREST_LINE_NAMES.projected,
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
    expect((spec.data[0].line as { dash?: string }).dash).toBeUndefined();
    expect((spec.data[1].line as { dash: string }).dash).toBe("dash");
    const x0 = spec.data[0].x as string[];
    const x1 = spec.data[1].x as string[];
    const y0 = spec.data[0].y as number[];
    const y1 = spec.data[1].y as number[];
    expect(x1[0]).toBe(x0[x0.length - 1]);
    expect(y1[0]).toBe(y0[y0.length - 1]);
  });

  test("US-513: each published path adds a trace in its own style, on both charts", () => {
    const view = interestOf();
    const main = treasuryInterestSpec(view);
    const small = gdpNeededSpec(view);
    for (const key of ["cbo", "pwbm", "house"] as const) {
      const path = view.paths.find((p) => p.key === key) as DebtPathView;
      const name = debtPathLabel(path);
      const style = SOMA_DEBT_PATH_STYLES[key];
      for (const spec of [main, small]) {
        const trace = spec.data.find((t) => t.name === name);
        expect(trace, `${name} traces on both charts`).toBeTruthy();
        expect(trace?.line).toMatchObject({
          color: style.color,
          dash: style.dash,
        });
      }
    }
    expect(main.data.map((t) => t.name).slice(2)).toEqual([
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
    expect(small.data.map((t) => t.name)).toEqual([
      SOMA_INTEREST_LINE_NAMES.needed,
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
      SOMA_INTEREST_LINE_NAMES.gdp,
    ]);
  });

  test("US-513: every trace's colour-and-dash pair is unique, and every trace has a matching key entry", () => {
    const view = interestOf();
    for (const [spec, key] of [
      [treasuryInterestSpec(view), interestMainKey(view)],
      [gdpNeededSpec(view), gdpKey(view)],
    ] as const) {
      const pairs = spec.data.map((t) => {
        const line = t.line as { color: string; dash?: string };
        return `${line.color} ${line.dash ?? "solid"}`;
      });
      expect(new Set(pairs).size, "unique styles").toBe(pairs.length);
      for (const trace of spec.data) {
        const line = trace.line as { color: string; dash?: string };
        const entry = key.find(
          (e) => e.color === line.color && e.dash === (line.dash ?? "solid")
        );
        expect(entry, `${trace.name} has a key entry`).toBeTruthy();
      }
    }
    // No published path reuses the navy 3% line or the blue GDP lines.
    for (const key of ["cbo", "pwbm", "house"] as const) {
      const style = SOMA_DEBT_PATH_STYLES[key];
      expect(style.color).not.toBe(SOMA_INTEREST_PROJECTED_COLOR);
      expect(style.color).not.toBe(SOMA_INTEREST_NEEDED_COLOR);
      expect(style.color).not.toBe(SOMA_INTEREST_GDP_COLOR);
    }
  });

  test("the small chart has one line and one dotted level", () => {
    const spec = gdpNeededSpec(interestOf({ paths: [pathOf("3pct")] }));
    expect(spec.data.map((t) => t.name)).toEqual([
      SOMA_INTEREST_LINE_NAMES.needed,
      SOMA_INTEREST_LINE_NAMES.gdp,
    ]);
    expect((spec.data[1].line as { dash: string }).dash).toBe("dot");
    expect(spec.data[1].y).toEqual([2.3, 2.3]);
  });

  test("without real GDP the level is left out", () => {
    const spec = gdpNeededSpec(interestOf({ gdp: null }));
    expect(spec.data.map((t) => t.name)).toEqual([
      SOMA_INTEREST_LINE_NAMES.needed,
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
  });
});

describe("SomaYieldProjection", () => {
  test("the six figures, the assumptions and the data dates", () => {
    const { container, unmount } = render(SomaYieldProjection, {
      props: { projection: { ok: true, data: projectionOf() } },
    });
    try {
      const section = screen.getByRole("region", {
        name: SOMA_PROJECTION_REGION,
      });
      expect(section).toBeTruthy();
      const figures = [...container.querySelectorAll(".headline .figure")].map(
        (el) => el.textContent
      );
      expect(figures).toEqual([
        "5.09%",
        "4.2 years",
        "18.2 years",
        "4.95%",
        "2.8 years",
        "12.7 years",
      ]);
      for (const assumption of SOMA_PROJECTION_ASSUMPTIONS) {
        expect(container.textContent).toContain(assumption);
      }
      expect(container.textContent).toContain("Dec 23, 2026");
      expect(container.textContent).toContain("Nov 30, 2026");
      expect(container.textContent).toContain("Dec 28, 2026");
    } finally {
      unmount();
    }
  });

  test("the figures sit under Fed and Treasury debt groups, with the chart's key", () => {
    const { container, unmount } = render(SomaYieldProjection, {
      props: { projection: { ok: true, data: projectionOf() } },
    });
    try {
      const groups = [...container.querySelectorAll(".fig-group h3")].map(
        (el) => el.textContent
      );
      expect(groups).toEqual([
        SOMA_PROJECTION_GROUP_NAMES.fed,
        SOMA_PROJECTION_GROUP_NAMES.treasury,
      ]);
      const key = [
        ...screen.getByTestId("projection-key").querySelectorAll("li"),
      ].map((el) => (el.textContent ?? "").trim());
      expect(key).toEqual(SOMA_PROJECTION_KEY.map((entry) => entry.name));
    } finally {
      unmount();
    }
  });

  test("US-511: the assumptions sit under their own level 3 heading", () => {
    const { container, unmount } = render(SomaYieldProjection, {
      props: { projection: { ok: true, data: projectionOf() } },
    });
    try {
      const section = within(container).getByRole("region", {
        name: SOMA_PROJECTION_REGION,
      });
      const scoped = within(section);
      const heading = scoped.getByRole("heading", {
        level: 3,
        name: "Assumptions",
      });
      const list = scoped.getByRole("list", { name: "Assumptions" });
      expect(list.getAttribute("aria-labelledby")).toBe(heading.id);
      expect(heading.id).toBe("projection-assumptions-title");
      expect(
        [...list.querySelectorAll("li")].map((el) => el.textContent)
      ).toEqual([...SOMA_PROJECTION_ASSUMPTIONS]);
    } finally {
      unmount();
    }
  });

  test.each([
    {
      name: "rising",
      start: 2.93,
      terminal: 5.09,
      halfway: "for the Fed to reach 4.01%, halfway from 2.93% today",
      within: "for the Fed to reach 4.84%, within 0.25 points of the end",
      treasuryWithin:
        "for Treasury debt to reach 4.84%, within 0.25 points of the end",
    },
    {
      name: "falling",
      start: 5.2,
      terminal: 4.1,
      halfway: "for the Fed to reach 4.65%, halfway from 5.20% today",
      within: "for the Fed to reach 4.35%, within 0.25 points of the end",
      treasuryWithin:
        "for Treasury debt to reach 4.35%, within 0.25 points of the end",
    },
  ])(
    "US-511: the $name line's figures name their halfway and within-0.25 yields",
    ({ start, terminal, halfway, within: withinLabel, treasuryWithin }) => {
      const line = lineOf({
        points: [
          { date: "2026-11-30", pct: start },
          { date: "2026-12-30", pct: start },
        ],
        terminalPct: terminal,
      });
      const { container, unmount } = render(SomaYieldProjection, {
        props: { projection: { ok: true, data: projectionOf(line, line) } },
      });
      try {
        const labels = [...container.querySelectorAll(".headline p")].map(
          (el) => el.textContent
        );
        expect(labels).toContain(halfway);
        expect(labels).toContain(withinLabel);
        expect(labels).toContain(treasuryWithin);
      } finally {
        unmount();
      }
    }
  );

  test("US-511: past the horizon the figures read 'more than 30 years' and still name their yields", () => {
    const line = lineOf({
      points: [
        { date: "2026-11-30", pct: 2.93 },
        { date: "2026-12-30", pct: 2.93 },
      ],
      terminalPct: 5.09,
      halfwayYears: null,
      within025Years: null,
    });
    const { container, unmount } = render(SomaYieldProjection, {
      props: { projection: { ok: true, data: projectionOf(line) } },
    });
    try {
      const headlines = [...container.querySelectorAll(".fig-group")].map(
        (group) => group.textContent
      );
      expect(headlines[0]).toContain("more than 30 years");
      const labels = [...container.querySelectorAll(".headline p")].map(
        (el) => el.textContent
      );
      expect(labels).toContain(
        "for the Fed to reach 4.01%, halfway from 2.93% today"
      );
      expect(labels).toContain(
        "for the Fed to reach 4.84%, within 0.25 points of the end"
      );
    } finally {
      unmount();
    }
  });

  test("US-511: a line starting within 0.25 points keeps today's within wording", () => {
    const line = lineOf({
      points: [
        { date: "2026-11-30", pct: 4.0 },
        { date: "2026-12-30", pct: 4.0 },
      ],
      terminalPct: 4.1,
    });
    const { container, unmount } = render(SomaYieldProjection, {
      props: { projection: { ok: true, data: projectionOf(line, line) } },
    });
    try {
      const labels = [...container.querySelectorAll(".headline p")].map(
        (el) => el.textContent
      );
      expect(labels).toContain(
        "for the Fed to reach 4.05%, halfway from 4.00% today"
      );
      expect(labels).toContain("for the Fed to get within 0.25 points");
      expect(labels).toContain("for Treasury debt to get within 0.25 points");
    } finally {
      unmount();
    }
  });

  test("a time past the horizon shows 'more than 30 years'", () => {
    const { container, unmount } = render(SomaYieldProjection, {
      props: {
        projection: {
          ok: true,
          data: projectionOf(
            lineOf({ halfwayYears: null, within025Years: null })
          ),
        },
      },
    });
    try {
      const figures = [...container.querySelectorAll(".headline .figure")].map(
        (el) => el.textContent
      );
      expect(figures.slice(1, 3)).toEqual([
        "more than 30 years",
        "more than 30 years",
      ]);
    } finally {
      unmount();
    }
  });

  test("loading and error states", () => {
    const loading = render(SomaYieldProjection, {
      props: { projection: null },
    });
    try {
      expect(loading.container.textContent).toContain(
        "Loading where both yields end up…"
      );
    } finally {
      loading.unmount();
    }
    const failed = render(SomaYieldProjection, {
      props: {
        projection: { ok: false, message: somaProjectionUnavailable() },
      },
    });
    try {
      expect(failed.container.textContent).toContain(
        somaProjectionUnavailable()
      );
      expect(
        failed.container.querySelectorAll(".headline .figure")
      ).toHaveLength(0);
    } finally {
      failed.unmount();
    }
  });
});

describe("SomaInterestCost", () => {
  test("the figures, the notes, the inflation line and the data dates", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: { interest: { ok: true, data: interestOf() } },
    });
    try {
      expect(
        screen.getByRole("region", { name: SOMA_INTEREST_REGION })
      ).toBeTruthy();
      const figures = [...container.querySelectorAll(".headline .figure")].map(
        (el) => el.textContent
      );
      expect(figures).toEqual([
        "$1.07 trillion",
        "$1.86 trillion",
        "5.4%",
        "3.4%",
        "1.9%",
        "2.3%",
      ]);
      expect(container.textContent).toContain(TREASURY_INTEREST_NOTES.budget);
      expect(container.textContent).toContain(TREASURY_INTEREST_NOTES.rate);
      expect(container.textContent).toContain(TREASURY_INTEREST_NOTES.leftOut);
      for (const assumption of SOMA_INTEREST_ASSUMPTIONS) {
        expect(container.textContent).toContain(assumption);
      }
      expect(container.textContent).toContain(SOMA_INTEREST_MAIN_TITLE);
      expect(container.textContent).toContain(SOMA_INTEREST_MAIN_SUB);
      expect(container.textContent).toContain(SOMA_GDP_TITLE);
      expect(container.textContent).toContain(SOMA_GDP_SUB);
      const mainKey = [
        ...screen.getByTestId("interest-key").querySelectorAll("li"),
      ].map((el) => (el.textContent ?? "").trim());
      expect(mainKey).toEqual([
        "Last 20 years",
        "Next 30 years, debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ]);
      const gdpKeyEntries = [
        ...screen.getByTestId("gdp-key").querySelectorAll("li"),
      ].map((el) => (el.textContent ?? "").trim());
      expect(gdpKeyEntries).toEqual([
        "Debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
        "Last four quarters",
      ]);
      expect(container.textContent?.replace(/\s+/g, " ")).toContain(
        "Expected inflation is 2.17% a year (FRED T10YIE, Dec 28, 2026)"
      );
      expect(container.textContent).toContain("November 2026");
      expect(container.textContent).toContain("Q3 2026");
      expect(screen.getByTestId("interest-plot")).toBeTruthy();
      expect(screen.getByTestId("gdp-plot")).toBeTruthy();
    } finally {
      unmount();
    }
  });

  test("US-511: the assumptions sit under their own level 3 heading", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: { interest: { ok: true, data: interestOf() } },
    });
    try {
      const section = within(container).getByRole("region", {
        name: SOMA_INTEREST_REGION,
      });
      const scoped = within(section);
      const heading = scoped.getByRole("heading", {
        level: 3,
        name: "Assumptions",
      });
      const list = scoped.getByRole("list", { name: "Assumptions" });
      expect(list.getAttribute("aria-labelledby")).toBe(heading.id);
      expect(heading.id).toBe("interest-assumptions-title");
      expect(
        [...list.querySelectorAll("li")].map((el) => el.textContent)
      ).toEqual([...SOMA_INTEREST_ASSUMPTIONS]);
    } finally {
      unmount();
    }
  });

  test.each([
    {
      name: "with inflation and GDP",
      over: {},
      line: "Debt face and average rate for November 2026; par yields for Dec 28, 2026; expected inflation for Dec 28, 2026; real GDP for Q3 2026.",
    },
    {
      name: "without inflation",
      over: { inflation: null, needed: null },
      line: "Debt face and average rate for November 2026; par yields for Dec 28, 2026; real GDP for Q3 2026.",
    },
    {
      name: "without GDP",
      over: { gdp: null },
      line: "Debt face and average rate for November 2026; par yields for Dec 28, 2026; expected inflation for Dec 28, 2026.",
    },
  ])(
    "US-511: the data dates line $name has no space before a semicolon",
    ({ over, line }) => {
      const { container, unmount } = render(SomaInterestCost, {
        props: { interest: { ok: true, data: interestOf(over) } },
      });
      try {
        const caption = [...container.querySelectorAll(".caption")].find((el) =>
          (el.textContent ?? "").startsWith("Debt face")
        );
        expect(caption?.textContent).toBe(line);
        expect(caption?.textContent).not.toMatch(/ ;/);
      } finally {
        unmount();
      }
    }
  );

  test("without the inflation figure the growth chart and its figures are left out, with a sentence", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: {
        interest: {
          ok: true,
          data: interestOf({
            needed: null,
            inflation: null,
            missing: [TREASURY_INTEREST_NO_INFLATION],
          }),
        },
      },
    });
    try {
      expect(screen.getByTestId("interest-plot")).toBeTruthy();
      expect(container.querySelector("[data-testid=gdp-plot]")).toBeNull();
      const figures = [...container.querySelectorAll(".headline .figure")].map(
        (el) => el.textContent
      );
      expect(figures).toEqual(["$1.07 trillion", "$1.86 trillion", "2.3%"]);
      expect(container.textContent).toContain(TREASURY_INTEREST_NO_INFLATION);
      expect(container.textContent).not.toContain("Expected inflation is");
    } finally {
      unmount();
    }
  });

  test("without real GDP the small chart's key leaves out the level too", () => {
    const { unmount } = render(SomaInterestCost, {
      props: {
        interest: {
          ok: true,
          data: interestOf({ gdp: null, missing: [TREASURY_INTEREST_NO_GDP] }),
        },
      },
    });
    try {
      const entries = [
        ...screen.getByTestId("gdp-key").querySelectorAll("li"),
      ].map((el) => (el.textContent ?? "").trim());
      expect(entries).toEqual([
        "Debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ]);
    } finally {
      unmount();
    }
  });

  test("US-513: the table has one row per path, linking the three source documents", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: { interest: { ok: true, data: interestOf() } },
    });
    try {
      const table = screen.getByTestId("debt-paths-table");
      const rows = table.querySelectorAll("tbody tr");
      expect(rows).toHaveLength(4);
      expect(rows[0].textContent).toContain("3% a year");
      expect(rows[0].querySelector("a")).toBeNull();
      const links = within(table).getAllByRole("link");
      expect(links).toHaveLength(3);
      // Against the server table, not the fixture: a changed URL fails here.
      for (const link of links) {
        const href = link.getAttribute("href");
        expect(DEBT_PATHS.map((p) => p.url)).toContain(href);
        expect(link.getAttribute("target")).toBe("_blank");
        expect(link.getAttribute("rel")).toBe("noopener");
      }
      expect(links.map((l) => l.textContent)).toEqual([
        "CBO",
        "Penn Wharton",
        "House plan",
      ]);
      expect(container.textContent).toContain("Feb 2026");
      expect(container.textContent).toContain("Dec 2026");
      expect(container.textContent).toContain("Jul 2026");
      // The September 2036 cells, as formatted.
      expect(rows[1].textContent?.replace(/\s+/g, " ")).toContain("5.8%");
      expect(rows[1].textContent?.replace(/\s+/g, " ")).toContain(
        "$2.00 trillion"
      );
      expect(rows[1].textContent?.replace(/\s+/g, " ")).toContain("4.5%");
    } finally {
      unmount();
    }
  });

  test("US-513: the projected headline labels say they use 3%; the now and observed GDP labels do not", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: { interest: { ok: true, data: interestOf() } },
    });
    try {
      const labels = [...container.querySelectorAll(".headline p")].map(
        (el) => el.textContent ?? ""
      );
      expect(labels).toHaveLength(6);
      expect(labels[0]).toContain("a year's interest now");
      expect(labels[0]).not.toContain("3%");
      for (const label of labels.slice(1, 5)) {
        expect(label).toContain("3%");
      }
      expect(labels[5]).toBe("real GDP growth over the last four quarters");
    } finally {
      unmount();
    }
  });

  test("US-513: the key names four projected lines on each chart", () => {
    const view = interestOf();
    expect(interestMainKey(view).map((e) => e.name)).toEqual([
      "Last 20 years",
      "Next 30 years, debt up 3% a year",
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
    expect(gdpKey(view).map((e) => e.name)).toEqual([
      "Debt up 3% a year",
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
      "Last four quarters",
    ]);
    const hover = new Map(
      gdpNeededSpec(view).data.map((t) => [t.name, t.hovertemplate])
    );
    expect(hover.get(SOMA_INTEREST_LINE_NAMES.needed)).toContain(
      "Debt up 3% a year"
    );
    for (const name of [
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]) {
      expect(hover.get(name)).toContain(name);
    }
  });

  test("without real GDP only the level and its figure are left out, with a sentence", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: {
        interest: {
          ok: true,
          data: interestOf({ gdp: null, missing: [TREASURY_INTEREST_NO_GDP] }),
        },
      },
    });
    try {
      expect(screen.getByTestId("interest-plot")).toBeTruthy();
      expect(screen.getByTestId("gdp-plot")).toBeTruthy();
      const figures = [...container.querySelectorAll(".headline .figure")].map(
        (el) => el.textContent
      );
      expect(figures).toEqual([
        "$1.07 trillion",
        "$1.86 trillion",
        "5.4%",
        "3.4%",
        "1.9%",
      ]);
      expect(container.textContent).toContain(TREASURY_INTEREST_NO_GDP);
    } finally {
      unmount();
    }
  });

  test("loading and error states", () => {
    const loading = render(SomaInterestCost, {
      props: { interest: null },
    });
    try {
      expect(loading.container.textContent).toContain(
        "Loading the interest cost…"
      );
    } finally {
      loading.unmount();
    }
    const failed = render(SomaInterestCost, {
      props: {
        interest: { ok: false, message: treasuryInterestUnavailable() },
      },
    });
    try {
      expect(failed.container.textContent).toContain(
        treasuryInterestUnavailable()
      );
      expect(
        failed.container.querySelectorAll(".headline .figure")
      ).toHaveLength(0);
    } finally {
      failed.unmount();
    }
  });
});
