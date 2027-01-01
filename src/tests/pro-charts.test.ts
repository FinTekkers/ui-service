/**
 * US-525: the pro chart specs ($lib/pro/charts) carry units and period on
 * the value axis and in the hover; the text key names every line; no two
 * lines share both colour and dash. Metric 3, plus the prices strip axis,
 * the events toggle rebuild and the range windows (metric 5 proxies and
 * guardrail 1).
 */
import { describe, expect, test } from "vitest";
import {
  CPI_RANGES,
  PRICE_RANGES,
  PRO_LINES,
  cpiSpec,
  cpiWindow,
  curvesSpec,
  keyFor,
  priceWindow,
  pricesSpec,
  treasuryCurveSpec,
} from "$lib/pro/charts";
import type { PlotSpec } from "$lib/free/charts";
import type { PriceEvent } from "$lib/priceEvents";

const PAR = [
  { tenor: "2Y", years: 2, yield: 4.1 },
  { tenor: "10Y", years: 10, yield: 4.3 },
];
const SPOT = [
  { tenor: "2Y", years: 2, yield: 4.11 },
  { tenor: "10Y", years: 10, yield: 4.32 },
];
const FORWARD = [
  { tenor: "0Y", years: 0, yield: 4.4 },
  { tenor: "1Y", years: 1, yield: 4.42 },
];

const EVENTS: PriceEvent[] = [
  {
    kind: "D",
    date: "2026-08-10",
    dateText: "10 Aug 2026",
    amountText: "$0.26 per share",
    hover: "Dividend<br>10 Aug 2026<br>$0.26 per share",
  },
  {
    kind: "S",
    date: "2020-08-31",
    dateText: "31 Aug 2020",
    amountText: "4-for-1",
    hover: "Split<br>31 Aug 2020<br>4-for-1",
  },
];

const CLOSES = [
  { date: "2026-06-01", price: 100 },
  { date: "2026-07-01", price: 101 },
  { date: "2026-08-10", price: 102 },
];

function traceOf(spec: PlotSpec, name: string): Record<string, any> {
  const found = spec.data.find(
    (t) => (t as Record<string, any>)["name"] === name
  );
  expect(found, `trace "${name}" exists`).toBeDefined();
  return found as Record<string, any>;
}

function lineStyles(spec: PlotSpec): [string, string][] {
  return spec.data
    .map((t) => (t as Record<string, any>)["line"])
    .filter(
      (line): line is { color: string; dash?: string } =>
        !!line && typeof line.color === "string"
    )
    .map((line) => [line.color, line.dash ?? "solid"]);
}

describe("US-525: pro line styles", () => {
  test("PRO_LINES uses the design's colours, solid then dashed", () => {
    expect(PRO_LINES.map((l) => l.color)).toEqual([
      "#1d4ed8",
      "#0f766e",
      "#b45309",
    ]);
    expect(PRO_LINES[0].dash).toBe("solid");
    expect(PRO_LINES[1].dash).not.toBe("solid");
    expect(PRO_LINES[2].dash).not.toBe("solid");
    expect(PRO_LINES[1].dash).not.toBe(PRO_LINES[2].dash);
  });

  test("no two lines in any spec share both colour and dash", () => {
    const specs = [
      curvesSpec(PAR, SPOT, FORWARD, 10),
      treasuryCurveSpec([
        { tenor: "2Y", parYield: 4.1 },
        { tenor: "10Y", parYield: 4.3 },
      ]),
      cpiSpec(
        [
          { date: "2026-06-01", value: 320.1 },
          { date: "2026-07-01", value: 320.5 },
        ],
        "CPI-U Level"
      ),
      pricesSpec(CLOSES, {
        name: "Daily closes",
        unit: "USD a share",
        decimals: 2,
        events: EVENTS,
        showEvents: true,
      }),
    ];
    for (const spec of specs) {
      const styles = lineStyles(spec);
      const seen = new Set(styles.map(([c, d]) => `${c} ${d}`));
      expect(seen.size).toBe(styles.length);
    }
  });
});

describe("US-525: curvesSpec", () => {
  test("par, spot and forward share one chart with the exact axis titles", () => {
    const spec = curvesSpec(PAR, SPOT, FORWARD, 10);
    expect(spec.data).toHaveLength(3);
    expect(spec.layout["xaxis"]["title"]["text"]).toBe(
      "Years to maturity (forward: starting year)"
    );
    expect(spec.layout["yaxis"]["title"]["text"]).toBe("Yield, % a year");
  });

  test("the key names every line shown", () => {
    const spec = curvesSpec(PAR, SPOT, FORWARD, 10);
    expect(keyFor(spec).map((e) => e.name)).toEqual([
      "Par yield",
      "Spot rate",
      "10-year forward rate",
    ]);
  });

  test("the forward line's name and hover carry the chosen term", () => {
    const spec = curvesSpec(PAR, SPOT, FORWARD, 1);
    expect(keyFor(spec).map((e) => e.name)).toContain("1-year forward rate");
    const hover = traceOf(spec, "1-year forward rate")[
      "hovertemplate"
    ] as string;
    expect(hover).toContain("1-year forward from year");
    // Two lines: one long line is cut at the left edge at 375 px.
    expect(hover).toBe(
      "1-year forward from year %{x:.2f}:<br>%{y:.3f}% a year<extra></extra>"
    );
  });

  test("the x axis hovers at two decimals", () => {
    expect(
      curvesSpec(PAR, SPOT, FORWARD, 10).layout["xaxis"]["hoverformat"]
    ).toBe(".2f");
  });

  test("every hover states units and period", () => {
    const spec = curvesSpec(PAR, SPOT, FORWARD, 10);
    for (const trace of spec.data) {
      expect((trace as Record<string, any>)["hovertemplate"]).toContain(
        "% a year"
      );
    }
  });

  test("legends stay off: the HTML key above the chart names the lines", () => {
    expect(curvesSpec(PAR, SPOT, FORWARD, 10).layout["showlegend"]).toBe(false);
  });
});

describe("US-525: treasuryCurveSpec", () => {
  test("the value axis and hover state units and period", () => {
    const spec = treasuryCurveSpec([{ tenor: "10Y", parYield: 4.3 }]);
    expect(spec.layout["yaxis"]["title"]["text"]).toBe("Par yield, % a year");
    const hover = traceOf(spec, "Par yield")["hovertemplate"] as string;
    expect(hover).toContain("% a year");
    // No %{x}: the unified hover already heads the label with the tenor.
    expect(hover).not.toContain("%{x}");
    expect(keyFor(spec).map((e) => e.name)).toEqual(["Par yield"]);
  });

  test("rows with a null parYield are skipped, as today", () => {
    const spec = treasuryCurveSpec([
      { tenor: "3M", parYield: null },
      { tenor: "10Y", parYield: 4.3 },
    ]);
    expect(traceOf(spec, "Par yield")["x"]).toEqual(["10Y"]);
  });
});

describe("US-525: cpiSpec", () => {
  const spec = () =>
    cpiSpec(
      [
        { date: "2026-06-01", value: 320.1 },
        { date: "2026-07-01", value: 320.5 },
      ],
      "CPI-U Level"
    );

  test("the value axis and hover state units and period", () => {
    const s = spec();
    expect(s.layout["yaxis"]["title"]["text"]).toBe("CPI-U Level, monthly");
    expect(traceOf(s, "CPI-U Level")["hovertemplate"]).toContain(
      "CPI-U Level, monthly"
    );
    expect(keyFor(s).map((e) => e.name)).toEqual(["CPI-U Level"]);
  });

  test("the range slider stays and the Plotly rangeselector is gone", () => {
    // The 1Y to All buttons are HTML above the chart (CPI_RANGES), like
    // the prices page's.
    const s = spec();
    expect(s.layout["xaxis"]["rangeslider"]["visible"]).toBe(true);
    expect(s.layout["xaxis"]["rangeselector"]).toBeUndefined();
  });

  test("the price axis refits on zoom", () => {
    expect(spec().fit.map((t) => t.axis)).toEqual(["yaxis"]);
  });
});

describe("US-525: pricesSpec", () => {
  const spec = (over: Partial<Parameters<typeof pricesSpec>[1]> = {}) =>
    pricesSpec(CLOSES, {
      name: "Daily closes",
      unit: "USD a share",
      decimals: 2,
      events: EVENTS,
      showEvents: true,
      ...over,
    });

  test("the value axis and hover state units and period", () => {
    const s = spec();
    expect(s.layout["yaxis"]["title"]["text"]).toBe(
      "USD a share, daily closes"
    );
    const hover = traceOf(s, "Daily closes")["hovertemplate"] as string;
    expect(hover).toContain("USD a share");
    expect(hover).toContain("Daily close");
    expect(hover).toContain("%{y:.2f}");
  });

  test("stored prices hover at 6 decimals", () => {
    const s = spec({ decimals: 6 });
    expect(traceOf(s, "Daily closes")["hovertemplate"]).toContain("%{y:.6f}");
  });

  test("the key names the price line, not the event markers", () => {
    expect(keyFor(spec()).map((e) => e.name)).toEqual(["Daily closes"]);
  });

  test("the markers sit on their own strip axis, which never refits", () => {
    const s = spec();
    expect(s.layout["yaxis"]["domain"]).toEqual([0.14, 1]);
    // A plain second axis: Plotly ignores domain on an overlaying axis,
    // which left the markers crossing the line.
    expect(s.layout["yaxis2"]["overlaying"]).toBeUndefined();
    expect(s.layout["yaxis2"]["anchor"]).toBe("x");
    expect(s.layout["yaxis2"]["domain"]).toEqual([0, 0.1]);
    expect(s.fit.map((t) => t.axis)).toEqual(["yaxis"]);
  });

  test("split lines stay as dotted shapes", () => {
    const s = spec();
    expect(s.layout["shapes"]).toHaveLength(1);
    expect(s.layout["shapes"][0]["line"]["dash"]).toBe("dot");
  });

  test("a rebuilt spec with showEvents false hides the markers and splits", () => {
    const s = spec({ showEvents: false });
    const markers = s.data.find(
      (t) => (t as Record<string, any>)["name"] === "Events"
    ) as Record<string, any>;
    expect(markers["visible"]).toBe(false);
    expect(
      (s.layout["shapes"] as Record<string, unknown>[]).every(
        (shape) => shape["visible"] === false
      )
    ).toBe(true);
  });

  test("x stays clipped to the prices' own dates", () => {
    const s = spec();
    expect(s.layout["xaxis"]["autorangeoptions"]["clipmin"]).toBe("2026-06-01");
    expect(s.layout["xaxis"]["autorangeoptions"]["clipmax"]).toBe("2026-08-10");
  });

  test("the range slider stays and the Plotly rangeselector is gone", () => {
    const s = spec();
    expect(s.layout["xaxis"]["rangeslider"]["visible"]).toBe(true);
    expect(s.layout["xaxis"]["rangeselector"]).toBeUndefined();
    // The event markers stay in the strip, out of the slider's line view.
    expect(s.layout["xaxis"]["rangeslider"]["yaxis2"]).toEqual({
      rangemode: "fixed",
      range: [2, 3],
    });
  });

  test("a rebuild with a range re-applies its window and fits y to it", () => {
    const closes = [
      { date: "2020-01-02", price: 10 },
      { date: "2026-11-15", price: 20 },
      { date: "2026-12-21", price: 30 },
    ];
    const s = pricesSpec(closes, {
      name: "Daily closes",
      unit: "USD a share",
      decimals: 2,
      events: EVENTS,
      showEvents: true,
      range: "1M",
    });
    expect(s.layout["xaxis"]["autorange"]).toBe(false);
    expect(s.layout["xaxis"]["range"]).toEqual(["2026-11-21", "2026-12-21"]);
    // y fits the window's closes (20, 30), not the whole span's (10, 30).
    const [lo, hi] = s.layout["yaxis"]["range"] as [number, number];
    expect(lo).toBeGreaterThan(10);
    expect(hi).toBeGreaterThanOrEqual(30);
  });

  test("without a range the spec autoranges over every close, as before", () => {
    const s = spec();
    expect(s.layout["xaxis"]["autorange"]).toBe(true);
    expect(s.layout["xaxis"]["range"]).toBeUndefined();
  });
});

describe("US-525: PRICE_RANGES and priceWindow", () => {
  test("the buttons keep the rangeselector's labels", () => {
    expect(PRICE_RANGES.map((r) => r.label)).toEqual([
      "1M",
      "3M",
      "6M",
      "1Y",
      "5Y",
      "All",
    ]);
  });

  test("each window runs back from the latest date", () => {
    const dates = ["2020-01-02", "2026-11-15", "2026-12-21"];
    expect(priceWindow(dates, "1M")).toEqual(["2026-11-21", "2026-12-21"]);
    expect(priceWindow(dates, "1Y")).toEqual(["2025-12-21", "2026-12-21"]);
    expect(priceWindow(dates, "5Y")).toEqual(["2021-12-21", "2026-12-21"]);
  });

  test("month ends clamp to the shorter month", () => {
    expect(priceWindow(["2026-03-31"], "1M")).toEqual([
      "2026-02-28",
      "2026-03-31",
    ]);
  });

  test("All and an empty series autorange", () => {
    expect(priceWindow(["2026-12-21"], "All")).toBeNull();
    expect(priceWindow([], "1M")).toBeNull();
  });
});

describe("US-525: CPI_RANGES and cpiWindow", () => {
  test("the buttons keep the rangeselector's labels", () => {
    expect(CPI_RANGES.map((r) => r.label)).toEqual([
      "1Y",
      "5Y",
      "10Y",
      "25Y",
      "All",
    ]);
  });

  test("each window runs back from the latest month", () => {
    const dates = ["2001-11-15", "2025-11-15", "2026-11-15"];
    expect(cpiWindow(dates, "1Y")).toEqual(["2025-11-15", "2026-11-15"]);
    expect(cpiWindow(dates, "10Y")).toEqual(["2016-11-15", "2026-11-15"]);
    expect(cpiWindow(dates, "25Y")).toEqual(["2001-11-15", "2026-11-15"]);
  });

  test("All and an empty series autorange", () => {
    expect(cpiWindow(["2026-11-15"], "All")).toBeNull();
    expect(cpiWindow([], "1Y")).toBeNull();
  });
});
