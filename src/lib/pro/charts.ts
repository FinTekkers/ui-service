/**
 * US-525: the Plotly specs for the four pro market-data pages (/data/prices,
 * /data/treasury_curve, /data/curves, /data/cpi_index), built as plain
 * objects so Vitest can check them without a browser, as it does for the
 * free charts. Every chart states its units and period on the value axis,
 * in the hover and (via the page) in the table heading; lines differ by
 * dash as well as colour, with an HTML key above the chart.
 *
 * Shared look, not a second theme: neutral tokens (grid, ink, muted, mono)
 * and the fit helpers come from US-521's src/lib/styles/plotTheme.ts and
 * $lib/free/charts.ts. Only the three line colours are pro's own, taken
 * from the settled design (the owner chose the design over the free
 * palette): blue #1d4ed8, teal #0f766e, amber #b45309.
 */
import {
  ALL_DATES,
  fitY,
  type ChartKeyEntry,
  type FitRow,
  type FitTarget,
  type PlotSpec,
} from "$lib/free/charts";
import type { PriceEvent } from "$lib/priceEvents";
import {
  PLOT_GRID,
  PLOT_INK,
  PLOT_LINE,
  PLOT_MONO,
  PLOT_MUTED,
  PLOT_PAPER,
  PRO_PLOT,
  proPlotLayout,
} from "$lib/styles/plotTheme";

/** One pro line style: the design's colour with its dash. Spot and forward
 * use Plotly custom dashes matching the design's 7 5 and 2 5 swatches. */
export const PRO_LINES = [
  { color: "#1d4ed8", dash: "solid" },
  { color: "#0f766e", dash: "7px,5px" },
  { color: "#b45309", dash: "2px,5px" },
] as const;

/** Curves and treasury draw at the design's 2.5; dense series at free's 2. */
const WIDE = 2.5;
const NARROW = 2;

/** Free's Plotly config, as values: responsive, no mode bar, no scroll zoom. */
const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

const own = (o: object, k: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, k);

/** An axis like the free charts': light grid, automargin, Mono title. */
function axis(title: string, extra: Record<string, unknown> = {}) {
  return {
    title: { text: title, standoff: 8 },
    gridcolor: PLOT_GRID,
    linecolor: PLOT_LINE,
    zerolinecolor: PLOT_LINE,
    automargin: true,
    ...extra,
  };
}

/** A y-axis with a fixed range: refit() moves it, never a drag. */
function yAxis(
  title: string,
  range: [number, number] | null,
  extra: Record<string, unknown> = {}
) {
  return axis(title, {
    fixedrange: true,
    autorange: range === null,
    ...(range ? { range } : {}),
    ...extra,
  });
}

function baseLayout(extra: Record<string, unknown> = {}): Record<string, any> {
  return proPlotLayout({
    height: 400,
    margin: { l: 8, r: 8, t: 16, b: 8 },
    font: { family: PLOT_MONO, size: 12, color: PLOT_MUTED },
    showlegend: false,
    hovermode: "x unified",
    hoverlabel: { font: { family: PLOT_MONO, size: 12, color: PLOT_INK } },
    ...extra,
  });
}

export interface CurvePoint {
  tenor: string;
  years: number;
  yield: number;
}

/**
 * /data/curves: par, spot and forward on one chart. Each point's `years`
 * is maturity for par/spot and the starting year for forward.
 */
export function curvesSpec(
  par: CurvePoint[],
  spot: CurvePoint[],
  forward: CurvePoint[],
  termYears: number
): PlotSpec {
  const forwardName = `${termYears}-year forward rate`;
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "Par yield",
        x: par.map((p) => p.years),
        y: par.map((p) => p.yield),
        line: {
          color: PRO_LINES[0].color,
          width: WIDE,
          dash: PRO_LINES[0].dash,
        },
        hovertemplate: "Par yield: %{y:.3f}% a year<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines",
        name: "Spot rate",
        x: spot.map((p) => p.years),
        y: spot.map((p) => p.yield),
        line: {
          color: PRO_LINES[1].color,
          width: WIDE,
          dash: PRO_LINES[1].dash,
        },
        hovertemplate: "Spot rate: %{y:.3f}% a year<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines",
        name: forwardName,
        x: forward.map((p) => p.years),
        y: forward.map((p) => p.yield),
        line: {
          color: PRO_LINES[2].color,
          width: WIDE,
          dash: PRO_LINES[2].dash,
        },
        // Two lines: one long line is cut at the left edge at 375 px.
        hovertemplate:
          `${termYears}-year forward from year %{x:.2f}:<br>` +
          "%{y:.3f}% a year<extra></extra>",
      },
    ],
    layout: baseLayout({
      xaxis: axis("Years to maturity (forward: starting year)", {
        type: "linear",
        hoverformat: ".2f",
      }),
      yaxis: yAxis("Yield, % a year", null, { ticksuffix: "%" }),
    }),
    config: CONFIG,
    // A numeric x axis: PlotlyChart's date-window refit does not apply.
    fit: [],
  };
}

/**
 * /data/treasury_curve: the fitted par yield per tenor. Rows with a null
 * parYield are skipped, as today (Bills and unpriced constituents).
 */
export function treasuryCurveSpec(
  rows: { tenor: string; parYield: number | null }[]
): PlotSpec {
  const plotted = rows.filter(
    (d): d is { tenor: string; parYield: number } => d.parYield !== null
  );
  return {
    data: [
      {
        type: "scatter",
        mode: "lines+markers",
        name: "Par yield",
        x: plotted.map((d) => d.tenor),
        y: plotted.map((d) => d.parYield),
        line: {
          color: PRO_LINES[0].color,
          width: WIDE,
          dash: PRO_LINES[0].dash,
        },
        marker: { color: PRO_LINES[0].color, size: 6 },
        // No %{x}: the unified hover already heads the label with the tenor.
        hovertemplate: "Par yield: %{y:.3f}% a year<extra></extra>",
      },
    ],
    layout: baseLayout({
      xaxis: axis("Tenor", { type: "category" }),
      yaxis: yAxis("Par yield, % a year", null, { ticksuffix: "%" }),
    }),
    config: CONFIG,
    // A category x axis: nothing to refit on zoom.
    fit: [],
  };
}

/**
 * /data/cpi_index: one monthly series. Keeps the range slider; the 1Y, 5Y,
 * 10Y, 25Y and All buttons are HTML above the chart (CPI_RANGES), like the
 * prices page's. `levelLabel` is the series' level name (e.g. "CPI-U Level").
 */
export function cpiSpec(
  points: { date: string; value: number }[],
  levelLabel: string
): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: points.map(
        (p): FitRow => ({ x: p.date, lo: p.value, hi: p.value })
      ),
    },
  ];
  const range = fitY(fit[0], ...ALL_DATES);
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: levelLabel,
        x: points.map((p) => p.date),
        y: points.map((p) => p.value),
        line: {
          color: PRO_LINES[0].color,
          width: NARROW,
          dash: PRO_LINES[0].dash,
        },
        hovertemplate: `${levelLabel}, monthly: %{y:.3f}<extra></extra>`,
      },
    ],
    layout: baseLayout({
      xaxis: axis("Date", {
        type: "date",
        autorange: true,
        hoverformat: "%b %Y",
        rangeslider: {
          visible: true,
          bgcolor: PRO_PLOT.grid,
          thickness: 0.05,
        },
      }),
      yaxis: yAxis(`${levelLabel}, monthly`, range),
    }),
    config: CONFIG,
    fit,
  };
}

/** The prices chart's HTML range buttons, as today's rangeselector labels. */
export const PRICE_RANGES = [
  { label: "1M", months: 1 },
  { label: "3M", months: 3 },
  { label: "6M", months: 6 },
  { label: "1Y", months: 12 },
  { label: "5Y", months: 60 },
  { label: "All", months: null },
] as const;

export type PriceRangeLabel = (typeof PRICE_RANGES)[number]["label"];

const pad2 = (n: number): string => String(n).padStart(2, "0");

/** Back `months` whole calendar months from the latest date, clamping the
 * day to the shorter month. `dates` is ascending and non-empty. */
function windowBack(dates: string[], months: number): [string, string] {
  const end = dates[dates.length - 1];
  const [y, m, d] = end.split("-").map(Number);
  const total = y * 12 + (m - 1) - months;
  const startYear = Math.floor(total / 12);
  const startMonth = (total % 12) + 1;
  const dim = new Date(Date.UTC(startYear, startMonth, 0)).getUTCDate();
  const startDay = Math.min(d, dim);
  return [`${startYear}-${pad2(startMonth)}-${pad2(startDay)}`, end];
}

/**
 * The x window for a range button: back from the latest date by whole
 * calendar months, or null for All (autorange). `dates` is ascending.
 */
export function priceWindow(
  dates: string[],
  label: PriceRangeLabel
): [string, string] | null {
  const found = PRICE_RANGES.find((r) => r.label === label);
  const months = found?.months ?? null;
  if (months === null || dates.length === 0) return null;
  return windowBack(dates, months);
}

/** The CPI chart's HTML range buttons, as today's rangeselector labels. */
export const CPI_RANGES = [
  { label: "1Y", months: 12 },
  { label: "5Y", months: 60 },
  { label: "10Y", months: 120 },
  { label: "25Y", months: 300 },
  { label: "All", months: null },
] as const;

export type CpiRangeLabel = (typeof CPI_RANGES)[number]["label"];

/** The x window for a CPI range button, or null for All (autorange). */
export function cpiWindow(
  dates: string[],
  label: CpiRangeLabel
): [string, string] | null {
  const found = CPI_RANGES.find((r) => r.label === label);
  const months = found?.months ?? null;
  if (months === null || dates.length === 0) return null;
  return windowBack(dates, months);
}

export interface PricesSpecOpts {
  /** The price trace's name, shown in the key. */
  name: string;
  /** The price unit, e.g. "USD a share" or "per 100 par". */
  unit: string;
  /** Hover decimals: 2 for viewed closes, 6 for stored prices. */
  decimals: 2 | 6;
  /** Dividend/split/coupon markers, or null while still loading. */
  events: PriceEvent[] | null;
  /** The "Show events" toggle: carried in the spec so a rebuild keeps it. */
  showEvents: boolean;
  /** The range button showing, so a rebuild re-applies it instead of
   * resetting the zoom to All. Omitted means All (autorange). */
  range?: PriceRangeLabel;
}

/**
 * /data/prices: daily closes ascending, with dividend and split markers on
 * their own strip axis under the line. No Plotly rangeselector: the page's
 * HTML buttons (PRICE_RANGES) call relayout instead. The range slider stays,
 * and x stays clipped to the prices' own dates.
 */
export function pricesSpec(
  closes: { date: string; price: number }[],
  opts: PricesSpecOpts
): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: closes.map(
        (p): FitRow => ({ x: p.date, lo: p.price, hi: p.price })
      ),
    },
  ];
  const dates = closes.map((p) => p.date);
  const window =
    opts.range === undefined || opts.range === "All"
      ? null
      : priceWindow(dates, opts.range);
  // A rebuilt spec with a window fits y to that window, as the zoom refit
  // would; without one the whole span fits, as before.
  const range = window
    ? fitY(fit[0], window[0], window[1])
    : fitY(fit[0], ...ALL_DATES);
  const events = opts.events ?? [];
  const colour = (e: PriceEvent): string =>
    e.kind === "S" ? PRO_PLOT.lineAlt : PRO_PLOT.gain;
  const data: Record<string, unknown>[] = [
    {
      type: "scatter",
      mode: "lines",
      name: opts.name,
      x: closes.map((p) => p.date),
      y: closes.map((p) => p.price),
      line: {
        color: PRO_LINES[0].color,
        width: NARROW,
        dash: PRO_LINES[0].dash,
      },
      hovertemplate:
        `Daily close: %{y:.${opts.decimals}f} ${opts.unit}` + "<extra></extra>",
    },
  ];
  if (events.length > 0) {
    data.push({
      type: "scatter",
      x: events.map((e) => e.date),
      y: events.map(() => 0.5),
      yaxis: "y2",
      mode: "markers+text",
      text: events.map((e) => e.kind),
      textposition: "middle center",
      textfont: { color: events.map(colour), size: 8 },
      cliponaxis: false,
      marker: {
        symbol: "circle",
        size: 13,
        color: PLOT_PAPER,
        line: { color: events.map(colour), width: 1.5 },
      },
      customdata: events.map((e) => e.hover),
      hovertemplate: "%{customdata}<extra></extra>",
      name: "Events",
      showlegend: false,
      visible: opts.showEvents,
    });
  }
  return {
    data,
    layout: baseLayout({
      margin: { l: 8, r: 8, t: 16, b: 8 },
      xaxis: axis("Date", {
        type: "date",
        autorange: window === null,
        ...(window ? { range: window } : {}),
        hoverformat: "%b %-d, %Y",
        autorangeoptions: {
          clipmin: closes.length > 0 ? closes[0].date : undefined,
          clipmax:
            closes.length > 0 ? closes[closes.length - 1].date : undefined,
        },
        rangeslider: {
          visible: true,
          bgcolor: PRO_PLOT.grid,
          thickness: 0.05,
          // The markers stay in the strip, out of the slider's line view.
          yaxis2: { rangemode: "fixed", range: [2, 3] },
        },
      }),
      // The price line owns the top of the chart; the event markers sit in
      // their own strip under it, so they never cover the line at 375 px.
      // yaxis2 is a plain second axis (Plotly ignores domain on an
      // overlaying axis, which left the markers crossing the line).
      yaxis: yAxis(`${opts.unit}, daily closes`, range, { domain: [0.14, 1] }),
      yaxis2: {
        anchor: "x",
        domain: [0, 0.1],
        range: [0, 1],
        visible: false,
        fixedrange: true,
        showgrid: false,
      },
      shapes: events
        .filter((e) => e.kind === "S")
        .map((e) => ({
          type: "line",
          xref: "x",
          yref: "paper",
          x0: e.date,
          x1: e.date,
          y0: 0,
          y1: 1,
          opacity: 0.55,
          line: { color: PRO_PLOT.lineAlt, width: 1, dash: "dot" },
          visible: opts.showEvents,
        })),
    }),
    config: CONFIG,
    // The price axis refits on zoom; the marker strip never rescales.
    fit,
  };
}

/**
 * The text key above a chart, built from the spec's own line traces, so the
 * key cannot drift from the lines. Marker-only traces (the price events)
 * carry no line and are left out.
 */
export function keyFor(spec: PlotSpec): ChartKeyEntry[] {
  const entries: ChartKeyEntry[] = [];
  for (const trace of spec.data) {
    if (typeof trace !== "object" || trace === null) continue;
    const record = trace as Record<string, unknown>;
    if (!own(record, "name") || typeof record["name"] !== "string") continue;
    const line = own(record, "line") ? record["line"] : null;
    if (typeof line !== "object" || line === null) continue;
    const style = line as Record<string, unknown>;
    if (!own(style, "color") || typeof style["color"] !== "string") continue;
    const dash = own(style, "dash") ? style["dash"] : "solid";
    entries.push({
      name: record["name"],
      color: style["color"],
      dash: typeof dash === "string" ? dash : "solid",
    });
  }
  return entries;
}
