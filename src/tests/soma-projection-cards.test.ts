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
  newMoneyAxes,
  newMoneyKey,
  newMoneySpec,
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
  NEW_MONEY_TABLE_MONTHS,
  SOMA_INTEREST_ASSUMPTIONS,
  SOMA_INTEREST_REGION,
  SOMA_NEW_MONEY_RIGHT_AXIS,
  SOMA_NEW_MONEY_SUB,
  SOMA_NEW_MONEY_TITLE,
  SOMA_PROJECTION_ASSUMPTIONS,
  SOMA_PROJECTION_REGION,
  TREASURY_INTEREST_NOTES,
  TREASURY_INTEREST_NO_GDP,
  TREASURY_INTEREST_NO_INFLATION,
  TREASURY_INTEREST_NO_M2,
  newMoneyAssumptions,
  newMoneyTableLead,
  somaProjectionUnavailable,
  treasuryInterestUnavailable,
  type BookYieldProjectionView,
  type DebtPathView,
  type InterestCostView,
  type NewMoneyPointView,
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
  const money: NewMoneyPointView[] = [
    { month: "2026-11", dollars: 0, m2Pct: 0 },
    { month: "2027-09", dollars: 0.1e12, m2Pct: 0.4 },
    { month: "2031-09", dollars: 0.2e12, m2Pct: 0.8 },
    { month: "2036-09", dollars: 0.3e12, m2Pct: 1.2 },
    { month: "2046-09", dollars: 0.4e12, m2Pct: 1.6 },
    { month: "2056-09", dollars: 0.5e12, m2Pct: 2.0 },
  ];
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
    at: {
      month: "2036-09",
      debtGrowthPct: 5.8,
      dollars: 2e12,
      neededPct: 4.5,
      m2Pct: 8.5,
    },
    newMoney: money,
    newMoneyAt: money.slice(1),
    ...over,
  };
}

/** The four paths with no new money, as the server leaves them when GDP
 * or inflation could not be read. */
function noMoneyPaths(): DebtPathView[] {
  return (["3pct", "cbo", "pwbm", "house"] as const).map((key) =>
    pathOf(key, { newMoney: null, newMoneyAt: null })
  );
}

/** The four paths with new-money dollars but no share of M2, as the
 * server leaves them when M2SL could not be read. */
function noM2Paths(): DebtPathView[] {
  return (["3pct", "cbo", "pwbm", "house"] as const).map((key) => {
    const path = pathOf(key);
    return {
      ...path,
      newMoney: path.newMoney?.map((p) => ({ ...p, m2Pct: null })) ?? null,
      newMoneyAt:
        path.newMoneyAt?.map((p) => (p ? { ...p, m2Pct: null } : null)) ?? null,
      at: path.at ? { ...path.at, m2Pct: null } : null,
    };
  });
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
    m2: { dollars: 23623.4e9, growth12mPct: 6.2 },
    dates: {
      face: "2026-11",
      avgRate: "2026-11-30",
      curve: "2026-12-28",
      mspd: "2026-11-30",
      inflation: "2026-12-28",
      gdp: "2026-07-01",
      m2: "2026-11-01",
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
      ).toEqual([
        ...SOMA_INTEREST_ASSUMPTIONS,
        ...newMoneyAssumptions(2.3, 2.17),
      ]);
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
            paths: noMoneyPaths(),
          }),
        },
      },
    });
    try {
      expect(screen.getByTestId("interest-plot")).toBeTruthy();
      expect(container.querySelector("[data-testid=gdp-plot]")).toBeNull();
      // US-515: the new-money chart and table go with the growth chart.
      expect(
        container.querySelector("[data-testid=new-money-plot]")
      ).toBeNull();
      expect(
        container.querySelector("[data-testid=new-money-table]")
      ).toBeNull();
      expect(container.textContent).not.toContain(SOMA_NEW_MONEY_TITLE);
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
          data: interestOf({
            gdp: null,
            missing: [TREASURY_INTEREST_NO_GDP],
            paths: noMoneyPaths(),
          }),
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
          data: interestOf({
            gdp: null,
            missing: [TREASURY_INTEREST_NO_GDP],
            paths: noMoneyPaths(),
          }),
        },
      },
    });
    try {
      expect(screen.getByTestId("interest-plot")).toBeTruthy();
      expect(screen.getByTestId("gdp-plot")).toBeTruthy();
      // US-515: the new-money chart and table are left out too, and the
      // assumptions list is the base list alone.
      expect(
        container.querySelector("[data-testid=new-money-plot]")
      ).toBeNull();
      expect(
        container.querySelector("[data-testid=new-money-table]")
      ).toBeNull();
      const list = screen.getByRole("list", { name: "Assumptions" });
      expect(
        [...list.querySelectorAll("li")].map((el) => el.textContent)
      ).toEqual([...SOMA_INTEREST_ASSUMPTIONS]);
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

describe("US-515 new money needed a year", () => {
  test("newMoneySpec draws one line per path on the projected months, in $ trillions", () => {
    const view = interestOf();
    const spec = newMoneySpec(view);
    expect(spec.data.map((t) => t.name)).toEqual([
      "Debt up 3% a year",
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
      "",
    ]);
    for (const trace of spec.data.slice(0, 4)) {
      expect(trace.x).toEqual([
        "2026-11",
        "2027-09",
        "2031-09",
        "2036-09",
        "2046-09",
        "2056-09",
      ]);
      expect(trace.y).toEqual([0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    }
    // The fifth trace is the invisible y2 trace: skipped by the hover.
    expect(spec.data[4].yaxis).toBe("y2");
    expect(spec.data[4].hoverinfo).toBe("skip");
    expect(
      (spec.layout.xaxis as { rangeselector?: unknown }).rangeselector
    ).toBeUndefined();
  });

  test("every right-axis tick equals its left-axis value over M2 in %, exactly", () => {
    const view = interestOf();
    const spec = newMoneySpec(view);
    const yaxis = spec.layout.yaxis as {
      title: { text: string };
      range: [number, number];
      tickvals: number[];
      ticktext: string[];
    };
    const yaxis2 = spec.layout.yaxis2 as {
      title: { text: string };
      overlaying: string;
      side: string;
      range: [number, number];
      tickvals: number[];
      ticktext: string[];
    };
    expect(yaxis.title.text).toBe("$ trillions a year");
    expect(yaxis2.title.text).toBe("% of today's M2, a year");
    expect(yaxis2.overlaying).toBe("y");
    expect(yaxis2.side).toBe("right");
    const m2 = view.m2?.dollars as number;
    expect(yaxis2.tickvals).toHaveLength(yaxis.tickvals.length);
    yaxis.tickvals.forEach((t, i) => {
      expect(yaxis2.tickvals[i]).toBe(((t * 1e12) / m2) * 100);
    });
    expect(yaxis2.range[0]).toBe(0);
    expect(yaxis2.range[1]).toBe(((yaxis.range[1] * 1e12) / m2) * 100);
    expect(yaxis2.ticktext).toHaveLength(yaxis.tickvals.length);
    // Both sides spell out their labels: the left in $ trillions.
    expect(yaxis.ticktext).toHaveLength(yaxis.tickvals.length);
    expect(yaxis.ticktext[0]).toBe("$0T");
    expect(yaxis.ticktext[1]).toBe(`$${yaxis.tickvals[1]}T`);
  });

  test("the key lists the same names in the same order as the GDP key's paths, 3% first", () => {
    const view = interestOf();
    expect(newMoneyKey(view).map((e) => e.name)).toEqual([
      "Debt up 3% a year",
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
    expect(newMoneyKey(view).map((e) => e.name)).toEqual(
      gdpKey(view)
        .map((e) => e.name)
        .filter((name) => name !== "Last four quarters")
    );
    // A path without new money keeps neither a trace nor a key entry.
    const short = interestOf({
      paths: [
        pathOf("3pct"),
        pathOf("cbo", { newMoney: null, newMoneyAt: null }),
      ],
    });
    expect(newMoneySpec(short).data.map((t) => t.name)).toEqual([
      "Debt up 3% a year",
      "",
    ]);
    expect(newMoneyKey(short).map((e) => e.name)).toEqual([
      "Debt up 3% a year",
    ]);
  });

  test("no two traces share a colour-and-dash pair, and each trace name equals its key entry", () => {
    const view = interestOf();
    const spec = newMoneySpec(view);
    const key = newMoneyKey(view);
    const traces = spec.data.filter((t) => t.name !== "");
    expect(traces).toHaveLength(4);
    const pairs = traces.map((t) => {
      const line = t.line as { color: string; dash?: string };
      return `${line.color} ${line.dash ?? "solid"}`;
    });
    expect(new Set(pairs).size).toBe(pairs.length);
    for (const trace of traces) {
      const line = trace.line as { color: string; dash?: string };
      const entry = key.find((e) => e.name === trace.name);
      expect(entry, `${trace.name} has a key entry`).toBeTruthy();
      expect(entry?.color).toBe(line.color);
      expect(entry?.dash).toBe(line.dash ?? "solid");
    }
    // The 3% line matches the GDP chart's, and the paths their own styles.
    expect(traces[0].line).toMatchObject({
      color: SOMA_INTEREST_NEEDED_COLOR,
    });
    expect((traces[0].line as { dash?: string }).dash).toBeUndefined();
    for (const [trace, pathKey] of [
      [traces[1], "cbo"],
      [traces[2], "pwbm"],
      [traces[3], "house"],
    ] as const) {
      expect(trace.line).toMatchObject(SOMA_DEBT_PATH_STYLES[pathKey]);
    }
  });

  test("US-517: the subtitle and the right axis say the amounts are for one year", () => {
    expect(SOMA_NEW_MONEY_SUB).toBe(
      "Amount of interest expense that GDP does not cover, annualized. This chart shows how much money would need to be printed yearly to make up the shortfall, if the government decided to monetize debt rather than cut services or increase taxes."
    );
    expect(SOMA_NEW_MONEY_RIGHT_AXIS).toBe("% of today's M2, a year");
    const spec = newMoneySpec(interestOf());
    expect((spec.layout.yaxis2 as { title: { text: string } }).title.text).toBe(
      "% of today's M2, a year"
    );
    // Guardrail: the left axis keeps its wording.
    expect((spec.layout.yaxis as { title: { text: string } }).title.text).toBe(
      "$ trillions a year"
    );
  });

  test("the hover gives dollars a year and % of M2; without M2 it gives dollars a year only", () => {
    const spec = newMoneySpec(interestOf());
    // The short path name keeps the box narrow; the month is the
    // box's heading already, so the template never repeats it.
    expect(spec.data.slice(0, 4).map((t) => t.hovertemplate)).toEqual([
      "3% a year: $%{y:,.2f}T/yr, %{customdata:.1f}% M2<extra></extra>",
      "CBO: $%{y:,.2f}T/yr, %{customdata:.1f}% M2<extra></extra>",
      "Penn Wharton: $%{y:,.2f}T/yr, %{customdata:.1f}% M2<extra></extra>",
      "House plan: $%{y:,.2f}T/yr, %{customdata:.1f}% M2<extra></extra>",
    ]);
    for (const trace of spec.data.slice(0, 4)) {
      expect(String(trace.hovertemplate)).not.toContain("%{x}");
    }
    expect(spec.data[0].customdata).toEqual([0, 0.4, 0.8, 1.2, 1.6, 2.0]);
    const noM2 = interestOf({
      m2: null,
      dates: {
        face: "2026-11",
        avgRate: "2026-11-30",
        curve: "2026-12-28",
        mspd: "2026-11-30",
        inflation: "2026-12-28",
        gdp: "2026-07-01",
        m2: null,
      },
      paths: noM2Paths(),
    });
    const bare = newMoneySpec(noM2);
    expect(bare.layout.yaxis2).toBeUndefined();
    expect((bare.layout.yaxis as { title: { text: string } }).title.text).toBe(
      "$ trillions a year"
    );
    expect(bare.data.map((t) => t.name)).toEqual([
      "Debt up 3% a year",
      "CBO, Feb 2026",
      "Penn Wharton, Dec 2026",
      "House plan, Jul 2026",
    ]);
    expect(bare.data.map((t) => t.hovertemplate)).toEqual([
      "3% a year: $%{y:,.2f}T/yr<extra></extra>",
      "CBO: $%{y:,.2f}T/yr<extra></extra>",
      "Penn Wharton: $%{y:,.2f}T/yr<extra></extra>",
      "House plan: $%{y:,.2f}T/yr<extra></extra>",
    ]);
    for (const trace of bare.data) {
      expect(trace.customdata).toBeUndefined();
    }
  });

  test("US-517: a filled hover line reads like 'CBO: $0.78T/yr, 3.3% M2'", () => {
    // A test-only stand-in for Plotly's template fill: the real box
    // is checked in the browser (US-509 metric 4).
    const fill = (template: string, y: number, pct: number): string =>
      template
        .replace("%{y:,.2f}", y.toFixed(2))
        .replace("%{customdata:.1f}", pct.toFixed(1))
        .replace("<extra></extra>", "");
    const spec = newMoneySpec(interestOf());
    expect(fill(String(spec.data[1].hovertemplate), 0.78, 3.3)).toBe(
      "CBO: $0.78T/yr, 3.3% M2"
    );
    const noM2 = interestOf({
      m2: null,
      dates: {
        face: "2026-11",
        avgRate: "2026-11-30",
        curve: "2026-12-28",
        mspd: "2026-11-30",
        inflation: "2026-12-28",
        gdp: "2026-07-01",
        m2: null,
      },
      paths: noM2Paths(),
    });
    const bare = newMoneySpec(noM2);
    const without = fill(String(bare.data[1].hovertemplate), 0.78, 3.3);
    expect(without).toBe("CBO: $0.78T/yr");
    expect(without).not.toContain("M2");
  });

  test("newMoneyAxes with a maximum of 0 still gives a valid range, with no NaN", () => {
    const axes = newMoneyAxes(0, 23623.4e9);
    expect(axes.left.range[1]).toBeGreaterThan(axes.left.range[0]);
    for (const v of [
      ...axes.left.range,
      ...axes.left.tickvals,
      ...(axes.right?.range ?? []),
      ...(axes.right?.tickvals ?? []),
    ]) {
      expect(Number.isNaN(v)).toBe(false);
    }
    expect(newMoneyAxes(1e12, null).right).toBeNull();
  });

  test("the new table shows dollars with % of M2 under them at the five Septembers, and a dash past the House end", () => {
    const house = pathOf("house");
    const view = interestOf({
      paths: [
        pathOf("3pct"),
        pathOf("cbo"),
        pathOf("pwbm"),
        pathOf("house", {
          newMoney: (house.newMoney ?? []).slice(0, 4),
          newMoneyAt: [...(house.newMoneyAt ?? []).slice(0, 3), null, null],
        }),
      ],
    });
    const { container, unmount } = render(SomaInterestCost, {
      props: { interest: { ok: true, data: view } },
    });
    try {
      expect(container.textContent).toContain(SOMA_NEW_MONEY_TITLE);
      expect(container.textContent).toContain(SOMA_NEW_MONEY_SUB);
      expect(screen.getByTestId("new-money-plot")).toBeTruthy();
      // US-517: the line above the table says one year, and sits
      // directly above the table's scroll box.
      const lead = screen.getByTestId("new-money-table-lead");
      expect(lead.textContent?.trim()).toBe(
        "One year's new money at each date, in dollars and as a share of today's M2."
      );
      expect(lead.textContent?.trim()).toBe(newMoneyTableLead(true));
      const next = lead.nextElementSibling;
      expect(next?.classList.contains("table-scroll")).toBe(true);
      expect(
        next?.querySelector('[data-testid="new-money-table"]')
      ).not.toBeNull();
      const key = [
        ...screen.getByTestId("new-money-key").querySelectorAll("li"),
      ].map((el) => (el.textContent ?? "").trim());
      expect(key).toEqual([
        "Debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ]);
      const table = screen.getByTestId("new-money-table");
      const headers = [...table.querySelectorAll("thead th")].map((el) =>
        (el.textContent ?? "").trim()
      );
      expect(headers).toEqual([
        "Source",
        "Sep 2027",
        "Sep 2031",
        "Sep 2036",
        "Sep 2046",
        "Sep 2056",
      ]);
      expect(NEW_MONEY_TABLE_MONTHS).toEqual([
        "2027-09",
        "2031-09",
        "2036-09",
        "2046-09",
        "2056-09",
      ]);
      const rows = table.querySelectorAll("tbody tr");
      expect(rows).toHaveLength(4);
      expect(rows[0].textContent).toContain("3% a year");
      // One cell's dollars with its % of M2 underneath.
      const firstCells = rows[0].querySelectorAll("td");
      expect(firstCells).toHaveLength(5);
      expect(firstCells[0].textContent?.replace(/\s+/g, " ")).toContain(
        "$0.10 trillion"
      );
      expect(firstCells[0].textContent?.replace(/\s+/g, " ")).toContain(
        "0.4% of M2"
      );
      // Past the House plan's end the cells are dashes.
      const houseCells = rows[3].querySelectorAll("td");
      expect(houseCells[2].textContent?.replace(/\s+/g, " ")).toContain(
        "$0.30 trillion"
      );
      expect(houseCells[3].textContent?.trim()).toBe("–");
      expect(houseCells[4].textContent?.trim()).toBe("–");
      // The September 2036 "A year's interest" cell carries its % of M2.
      const paths = screen.getByTestId("debt-paths-table");
      const interest = paths
        .querySelectorAll("tbody tr")[1]
        .querySelectorAll("td")[1];
      expect(interest.textContent?.replace(/\s+/g, " ")).toContain(
        "$2.00 trillion"
      );
      expect(interest.textContent?.replace(/\s+/g, " ")).toContain(
        "8.5% of M2"
      );
      // The M2 caption, with its month and 12-month growth.
      expect(container.textContent).toContain(
        "M2 was $23.62 trillion in November 2026, up 6.2% over the last 12 months."
      );
      // The four new assumption lines, with the card's own figures.
      expect(newMoneyAssumptions(2.3, 2.17)).toEqual([
        "The economy grows at the last four quarters' real rate, 2.3%, plus expected inflation, 2.17%.",
        "Each year's gap is met with new money in that year. The debt paths are not lowered for it.",
        "The inflation and higher rates that new money could cause are not included.",
        "Today the government borrows to cover interest, so this is a what-if.",
      ]);
    } finally {
      unmount();
    }
  });

  test("without M2 the dollars still show, no % does, and the card says M2 is missing", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: {
        interest: {
          ok: true,
          data: interestOf({
            m2: null,
            dates: {
              face: "2026-11",
              avgRate: "2026-11-30",
              curve: "2026-12-28",
              mspd: "2026-11-30",
              inflation: "2026-12-28",
              gdp: "2026-07-01",
              m2: null,
            },
            missing: [TREASURY_INTEREST_NO_M2],
            paths: noM2Paths(),
          }),
        },
      },
    });
    try {
      expect(screen.getByTestId("new-money-plot")).toBeTruthy();
      // US-517: without M2 the table line drops the M2 part but still
      // sits directly above the table's scroll box.
      const lead = screen.getByTestId("new-money-table-lead");
      expect(lead.textContent?.trim()).toBe(
        "One year's new money at each date, in dollars."
      );
      expect(lead.textContent?.trim()).toBe(newMoneyTableLead(false));
      const next = lead.nextElementSibling;
      expect(next?.classList.contains("table-scroll")).toBe(true);
      expect(
        next?.querySelector('[data-testid="new-money-table"]')
      ).not.toBeNull();
      const table = screen.getByTestId("new-money-table");
      expect(table.textContent?.replace(/\s+/g, " ")).toContain(
        "$0.10 trillion"
      );
      expect(table.textContent).not.toContain("% of M2");
      const paths = screen.getByTestId("debt-paths-table");
      expect(paths.textContent).not.toContain("% of M2");
      expect(container.textContent).toContain(TREASURY_INTEREST_NO_M2);
      expect(container.textContent).not.toContain("M2 was $");
    } finally {
      unmount();
    }
  });

  test("without the month 12 months back the caption drops its growth part", () => {
    const { container, unmount } = render(SomaInterestCost, {
      props: {
        interest: {
          ok: true,
          data: interestOf({
            m2: { dollars: 23623.4e9, growth12mPct: null },
          }),
        },
      },
    });
    try {
      expect(container.textContent).toContain(
        "M2 was $23.62 trillion in November 2026."
      );
      expect(container.textContent).not.toContain("over the last 12 months");
    } finally {
      unmount();
    }
  });
});
