// US-337: Plotly figures for the free pages' time-series charts, built as
// plain objects so they can be tested without a DOM or Plotly. Each builder
// returns the traces, layout and config PlotlyChart.svelte hands to
// Plotly.react, plus the series its y-axes are fitted to: a level line
// (shares outstanding, month-end AUM) is fitted to the visible dates with
// padding, never from 0; stacked bars and areas always include 0.
import {
  compactDollars,
  dateLabel,
  feeRunRate,
  groupDigits,
  type EtfFeeMonth,
  type EtfMonth,
  type EtfPoint,
} from "./etf";
import {
  SOMA_MIX_AVG_COLOR,
  SOMA_MIX_BUCKETS,
  SOMA_MIX_COLORS,
  SOMA_MIX_YEARS_RANGE,
  SOMA_BOOK_YIELD_LINE_NAMES,
  SOMA_NEW_MONEY_RIGHT_AXIS,
  SOMA_STACKS,
  SOMA_STACK_COLORS,
  SOMA_STACK_LABELS,
  hasNewMoneyM2,
  mixTooltip,
  newMoneyHoverTemplate,
  shortMonthLabel,
  weekLabel,
  weekTooltip,
  type BookYieldProjectionView,
  type DebtPathKey,
  type DebtPathView,
  type InterestCostView,
  type SomaHistoryPoint,
  type SomaMixPoint,
  type SomaBookYieldView,
} from "./soma";
import { percentLabel, type Close, type DrawdownPoint } from "./techVsSp500";
import { sigmaLabel, type SigmaPoint } from "./sigma";
import { legendFor, type PriceBasis } from "./basis";
import {
  BTC_TICKER,
  GROWTH_START,
  SPY_TICKER,
  returnLabel,
  usdLabel,
  type BtcVsSpyScale,
  type GrowthPoint,
  type ReturnPoint,
} from "./btcVsSpy";
import {
  BUCKETS_PER_DOUBLING,
  DOWN_TODAY,
  HISTOGRAM_Y_TITLE,
  type ReturnHistogram,
} from "./returns";
import {
  CHOP_STREAK,
  CHOP_THRESHOLD_LABEL,
  CHOP_WINDOW,
  CHOP_Y_MAX,
  bearBands,
  moveLabel,
  type ChopWeek,
} from "./chop";
import {
  SOMA_PNL_PARTS,
  tableBillions,
  type SomaPnlYearBar,
  type SomaPnlYearEndGain,
} from "./somaPnl";
// US-521: the chart tokens, shared with the Pro chart pages.
import {
  PLOT_GRID as GRID,
  PLOT_INK as INK,
  PLOT_LINE as LINE,
  PLOT_MONO as MONO,
  PLOT_MUTED as MUTED,
  PLOT_RANGE_ACTIVE as RANGE_ACTIVE,
  PLOT_RANGE_BG as RANGE_BG,
} from "../styles/plotTheme";

/** One date's extent on a fitted axis. `x` is an ISO date. */
export interface FitRow {
  x: string;
  lo: number;
  hi: number;
}

export interface FitTarget {
  axis: "yaxis" | "yaxis2";
  rows: FitRow[];
  /** Keep 0 in the range: stacked bars and areas. */
  zero: boolean;
}

export interface PlotSpec {
  data: Record<string, unknown>[];
  layout: Record<string, any>;
  config: Record<string, unknown>;
  fit: FitTarget[];
}

/** Share of the visible span added above and below a fitted range. */
export const FIT_PAD = 0.05;

/** The x window that covers every date: an "All" or autorange relayout. */
export const ALL_DATES: [string, string] = ["0000-01-01", "9999-12-31"];

/** Plotly range-selector buttons: back from the latest date shown. */
export const RANGE_BUTTONS = [
  { count: 1, step: "year", stepmode: "backward", label: "1Y" },
  { count: 5, step: "year", stepmode: "backward", label: "5Y" },
  { step: "all", label: "All" },
];

// The free pages' tokens (src/lib/styles/ft-theme.css), as literals: a
// Plotly layout can't read CSS variables. US-521: shared with the Pro
// chart pages through src/lib/styles/plotTheme.ts (imported above); values
// unchanged, so /free output is identical.

export const ETF_SHARES_COLOR = "#2f5bb7";
export const ETF_NET_COLOR = "#2f5bb7";
export const ETF_MARKET_COLOR = "#e8a33d";
export const ETF_AUM_COLOR = INK;
export const ETF_FEE_COLOR = "#5b8def";
export const ETF_RUN_RATE_COLOR = "#e8a33d";
export const DRAWDOWN_COLOR = "#2f5bb7";
const DRAWDOWN_FILL = "rgba(47, 91, 183, 0.25)";
export const SIGMA_COLOR = "#2f5bb7";
const SIGMA_BAND_FILL = "rgba(47, 91, 183, 0.12)";
export const CHOP_BAR_COLOR = "#2f5bb7";
export const CHOP_STREAK_COLOR = "#e8a33d";
export const BEAR_FILL = "rgba(74, 85, 101, 0.14)";
export const BTC_COLOR = "#e8a33d";
export const SPY_COLOR = "#2f5bb7";

const DAY_FORMAT = "%b %-d, %Y";
const MONTH_FORMAT = "%b %Y";

const CONFIG = { responsive: true, displayModeBar: false, scrollZoom: false };

/**
 * The y range showing `t`'s rows dated within [x0, x1] (ISO-like strings,
 * compared as text), padded by `pad` of their span; with `zero`, 0 stays in
 * range and the side at 0 gets no padding. A flat series is padded by 0.5%
 * of its value so the axis never collapses. Null when no row is visible.
 */
export function fitY(
  t: FitTarget,
  x0: string,
  x1: string,
  pad = FIT_PAD
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const r of t.rows) {
    if (r.x < x0 || r.x > x1) continue;
    min = Math.min(min, r.lo);
    max = Math.max(max, r.hi);
  }
  if (min > max) return null;
  if (t.zero) {
    min = Math.min(min, 0);
    max = Math.max(max, 0);
  }
  const span = max - min;
  const p = span ? span * pad : Math.abs(max) * 0.005 || 1;
  return [t.zero && min === 0 ? 0 : min - p, t.zero && max === 0 ? 0 : max + p];
}

/** The relayout update fitting each of `spec`'s axes to [x0, x1]. */
export function refit(
  spec: PlotSpec,
  x0: string,
  x1: string
): Record<string, [number, number]> {
  const update: Record<string, [number, number]> = {};
  for (const t of spec.fit) {
    const range = fitY(t, x0, x1);
    if (range) update[`${t.axis}.range`] = range;
  }
  return update;
}

const own = (o: object, k: string) =>
  Object.prototype.hasOwnProperty.call(o, k);

/** A Plotly date-axis value as an ISO-like string. */
function dateText(v: unknown): string {
  return typeof v === "number"
    ? new Date(v).toISOString().slice(0, 19).replace("T", " ")
    : String(v);
}

/**
 * The x window a `plotly_relayout` event moved to, or null when it didn't
 * move x. A range button, drag-zoom or double-click sends xaxis keys; the
 * y-only updates refit() makes send none, so a refit never refits again.
 */
export function relayoutWindow(
  event: Record<string, unknown> | null | undefined
): [string, string] | null {
  if (!event) return null;
  if (own(event, "xaxis.autorange") && event["xaxis.autorange"]) {
    return ALL_DATES;
  }
  const range = own(event, "xaxis.range") ? event["xaxis.range"] : null;
  if (Array.isArray(range) && range.length === 2) {
    return [dateText(range[0]), dateText(range[1])];
  }
  if (own(event, "xaxis.range[0]") && own(event, "xaxis.range[1]")) {
    return [
      dateText(event["xaxis.range[0]"]),
      dateText(event["xaxis.range[1]"]),
    ];
  }
  return null;
}

function axis(title: string, extra: Record<string, unknown> = {}) {
  return {
    title: { text: title, standoff: 8 },
    gridcolor: GRID,
    linecolor: LINE,
    zerolinecolor: LINE,
    automargin: true,
    ...extra,
  };
}

function layoutFor(
  xTitle: string,
  hoverformat: string,
  yaxes: Record<string, unknown>,
  extra: Record<string, unknown> = {}
): Record<string, any> {
  return {
    height: 320,
    margin: { l: 8, r: 8, t: 44, b: 8 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    showlegend: false,
    hovermode: "x unified",
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    xaxis: axis(xTitle, {
      type: "date",
      autorange: true,
      hoverformat,
      rangeselector: {
        buttons: RANGE_BUTTONS,
        x: 0,
        xanchor: "left",
        y: 1.02,
        yanchor: "bottom",
        bgcolor: RANGE_BG,
        activecolor: RANGE_ACTIVE,
        bordercolor: LINE,
        font: { family: MONO, size: 12, color: INK },
      },
    }),
    ...yaxes,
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

function withRanges(
  fit: FitTarget[]
): Record<FitTarget["axis"], [number, number] | null> {
  const out = { yaxis: null, yaxis2: null } as Record<
    FitTarget["axis"],
    [number, number] | null
  >;
  for (const t of fit) out[t.axis] = fitY(t, ...ALL_DATES);
  return out;
}

const num = (v: string | null, unit: number) =>
  v === null ? null : Number(v) / unit;

/** /free/etf/[ticker] chart 1: daily shares outstanding, in billions. */
export function sharesSpec(points: EtfPoint[]): PlotSpec {
  const B = 1e9;
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: points.map(([x, v]) => ({
        x,
        lo: Number(v) / B,
        hi: Number(v) / B,
      })),
    },
  ];
  const ranges = withRanges(fit);
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "Shares outstanding, daily",
        x: points.map(([d]) => d),
        y: points.map(([, v]) => Number(v) / B),
        customdata: points.map(([, v]) => groupDigits(v)),
        line: { color: ETF_SHARES_COLOR, width: 2 },
        hovertemplate: "Shares outstanding: %{customdata}<extra></extra>",
      },
    ],
    layout: layoutFor("Date", DAY_FORMAT, {
      yaxis: yAxis("Shares outstanding (billions)", ranges.yaxis, {
        ticksuffix: "B",
      }),
    }),
    config: CONFIG,
    fit,
  };
}

/**
 * /free/etf/[ticker] chart 2: each month's net flows and market move as bars
 * stacked up from 0 (positive) and down from 0 (negative), with month-end
 * AUM as a line on the right axis. Values in $ billions; a null month is a
 * gap, never a zero bar.
 */
export function flowsSpec(months: EtfMonth[]): PlotSpec {
  const B = 1e9;
  const x = months.map((m) => `${m.month}-01`);
  const bars: FitRow[] = [];
  const aum: FitRow[] = [];
  months.forEach((m, i) => {
    const parts = [num(m.netFlows, B), num(m.marketMove, B)].filter(
      (v): v is number => v !== null
    );
    if (parts.length) {
      bars.push({
        x: x[i],
        lo: parts.filter((v) => v < 0).reduce((a, v) => a + v, 0),
        hi: parts.filter((v) => v > 0).reduce((a, v) => a + v, 0),
      });
    }
    const end = num(m.aumEnd, B);
    if (end !== null) aum.push({ x: x[i], lo: end, hi: end });
  });
  const fit: FitTarget[] = [
    { axis: "yaxis", zero: true, rows: bars },
    { axis: "yaxis2", zero: false, rows: aum },
  ];
  const ranges = withRanges(fit);
  const bar = (
    name: string,
    key: "netFlows" | "marketMove",
    color: string
  ) => ({
    type: "bar",
    name,
    x,
    y: months.map((m) => num(m[key], B)),
    customdata: months.map((m) =>
      m[key] === null ? "" : compactDollars(m[key] as string)
    ),
    marker: { color },
    hovertemplate: `${name}: %{customdata}<extra></extra>`,
  });
  return {
    data: [
      bar("Net flows", "netFlows", ETF_NET_COLOR),
      bar("Market move", "marketMove", ETF_MARKET_COLOR),
      {
        type: "scatter",
        mode: "lines",
        name: "Month-end AUM (right axis)",
        x,
        y: months.map((m) => num(m.aumEnd, B)),
        customdata: months.map((m) =>
          m.aumEnd === null ? "" : compactDollars(m.aumEnd)
        ),
        yaxis: "y2",
        connectgaps: false,
        line: { color: ETF_AUM_COLOR, width: 1.5 },
        hovertemplate: "Month-end AUM: %{customdata}<extra></extra>",
      },
    ],
    layout: layoutFor(
      "Month",
      MONTH_FORMAT,
      {
        yaxis: yAxis("Monthly change in AUM", ranges.yaxis, {
          tickprefix: "$",
          ticksuffix: "B",
          zerolinecolor: MUTED,
        }),
        yaxis2: yAxis("Month-end AUM", ranges.yaxis2, {
          overlaying: "y",
          side: "right",
          showgrid: false,
          tickprefix: "$",
          ticksuffix: "B",
        }),
      },
      { barmode: "relative", bargap: 0.3 }
    ),
    config: CONFIG,
    fit,
  };
}

/**
 * /free/etf/[ticker] chart 3: estimated fee revenue per month, in $ millions,
 * with its annualised run rate (US-346) as a line on the right axis.
 */
export function feesSpec(months: EtfFeeMonth[]): PlotSpec {
  const M = 1e6;
  const x = months.map((m) => `${m.month}-01`);
  const rate = months.map((m) => feeRunRate(m.fee, m.days));
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: true,
      rows: months.flatMap((m, i) =>
        m.fee === null
          ? []
          : [{ x: x[i], lo: Number(m.fee) / M, hi: Number(m.fee) / M }]
      ),
    },
    {
      axis: "yaxis2",
      zero: true,
      rows: rate.flatMap((r, i) =>
        r === null ? [] : [{ x: x[i], lo: r / M, hi: r / M }]
      ),
    },
  ];
  const ranges = withRanges(fit);
  return {
    data: [
      {
        type: "bar",
        name: "Estimated gross fee revenue",
        x,
        y: months.map((m) => num(m.fee, M)),
        customdata: months.map((m) =>
          m.fee === null ? "" : compactDollars(m.fee)
        ),
        marker: { color: ETF_FEE_COLOR },
        hovertemplate: "Estimated fee revenue: %{customdata}<extra></extra>",
      },
      {
        type: "scatter",
        mode: "lines+markers",
        name: "Annualised run rate (right axis)",
        x,
        y: rate.map((r) => (r === null ? null : r / M)),
        customdata: rate.map((r) => (r === null ? "" : compactDollars(r))),
        yaxis: "y2",
        connectgaps: false,
        line: { color: ETF_RUN_RATE_COLOR, width: 2 },
        marker: { color: ETF_RUN_RATE_COLOR, size: 5 },
        hovertemplate:
          "Annualised run rate: %{customdata} a year<extra></extra>",
      },
    ],
    layout: layoutFor(
      "Month",
      MONTH_FORMAT,
      {
        yaxis: yAxis("Monthly fee", ranges.yaxis, {
          tickprefix: "$",
          ticksuffix: "M",
        }),
        yaxis2: yAxis("Annualised run rate ($ per year)", ranges.yaxis2, {
          overlaying: "y",
          side: "right",
          showgrid: false,
          tickprefix: "$",
          ticksuffix: "M",
        }),
      },
      { bargap: 0.3 }
    ),
    config: CONFIG,
    fit,
  };
}

/**
 * /free/soma Holdings over time: weekly Treasury par stacked by
 * SOMA_STACKS from 0, in $ trillions. Hover shows each stack and the
 * week's total in $ billions, as weekTooltip() adds them up.
 */
export function somaHistorySpec(points: SomaHistoryPoint[]): PlotSpec {
  const T = 1e12;
  const x = points.map((p) => p.week);
  const tips = points.map(weekTooltip);
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: true,
      rows: points.map((p) => ({ x: p.week, lo: 0, hi: Number(p.total) / T })),
    },
  ];
  const ranges = withRanges(fit);
  const stacks = SOMA_STACKS.map((stack, s) => ({
    type: "scatter",
    mode: "lines",
    name: SOMA_STACK_LABELS[stack],
    stackgroup: "soma",
    x,
    y: points.map((p) => Number(p.par[stack]) / T),
    customdata: tips.map((t) => t.rows[s].value),
    line: { color: SOMA_STACK_COLORS[stack], width: 0.5 },
    fillcolor: SOMA_STACK_COLORS[stack],
    hovertemplate: `${SOMA_STACK_LABELS[stack]}: %{customdata}<extra></extra>`,
  }));
  // The week's total, drawn along the top of the stack with no line: it
  // only adds a row to the hover.
  const total = {
    type: "scatter",
    mode: "lines",
    name: "Total",
    x,
    y: points.map((p) => Number(p.total) / T),
    customdata: tips.map((t) => t.total),
    line: { color: INK, width: 0 },
    hovertemplate: "Total: %{customdata}<extra></extra>",
  };
  return {
    data: [...stacks, total],
    // No axis titles, as before: the caption says what is plotted.
    layout: layoutFor("", DAY_FORMAT, {
      yaxis: yAxis("", ranges.yaxis, {
        tickprefix: "$",
        ticksuffix: "T",
      }),
    }),
    config: CONFIG,
    fit,
  };
}

/**
 * US-365 /free/soma Maturity mix over time: one 100% bar per quarter,
 * stacked by remaining-maturity bucket from short (light) to long (dark),
 * with the par-weighted average maturity as an orange line on a right-hand
 * axis fixed at SOMA_MIX_YEARS_RANGE. Each bar sits at its quarter's
 * week; the section's own 1Y / 5Y / All buttons pick the points, so the
 * chart has no range buttons and no zoom. Hover shows mixTooltip().
 */
export function somaMixSpec(points: SomaMixPoint[]): PlotSpec {
  const x = points.map((p) => p.week);
  const tips = points.map(mixTooltip);
  // Each bar's width in ms: most of the gap to its nearer neighbour, so a
  // partial latest quarter's short gap doesn't thin every bar.
  const QUARTER_MS = 91 * 24 * 60 * 60 * 1000;
  const ms = x.map((d) => Date.parse(d));
  const width = ms.map(
    (t, i) =>
      0.8 *
      Math.min(
        QUARTER_MS,
        i > 0 ? t - ms[i - 1] : QUARTER_MS,
        i < ms.length - 1 ? ms[i + 1] - t : QUARTER_MS
      )
  );
  const bars = SOMA_MIX_BUCKETS.map((label, b) => ({
    type: "bar",
    name: label,
    x,
    width,
    y: points.map((p) => p.shares[b]),
    customdata: tips.map((t) => t.rows[b].value),
    marker: { color: SOMA_MIX_COLORS[b], line: { color: "#ffffff", width: 0 } },
    hovertemplate: `${label}: %{customdata}<extra></extra>`,
  }));
  const avg = {
    type: "scatter",
    mode: points.length > 1 ? "lines" : "lines+markers",
    name: "Average maturity (right axis)",
    x,
    y: points.map((p) => p.avgYears),
    customdata: tips.map((t) => t.rows[SOMA_MIX_BUCKETS.length].value),
    yaxis: "y2",
    line: { color: SOMA_MIX_AVG_COLOR, width: 2.5 },
    marker: { color: SOMA_MIX_AVG_COLOR, size: 6 },
    hovertemplate: "Average maturity: %{customdata}<extra></extra>",
  };
  // The bar's week, drawn nowhere: it only heads the hover.
  const week = {
    type: "scatter",
    mode: "lines",
    name: "Week",
    x,
    y: points.map(() => 100),
    customdata: tips.map((t) => t.title),
    line: { color: INK, width: 0 },
    hovertemplate: "%{customdata}<extra></extra>",
  };
  const layout = layoutFor(
    "",
    "",
    {
      yaxis: yAxis("", [0, 100], { ticksuffix: "%", dtick: 25 }),
      yaxis2: yAxis("", SOMA_MIX_YEARS_RANGE, {
        overlaying: "y",
        side: "right",
        showgrid: false,
        ticksuffix: " yrs",
        dtick: 3,
      }),
    },
    { barmode: "stack", margin: { l: 8, r: 8, t: 8, b: 8 } }
  );
  // Each bar at its week: a date axis thins its labels to the width.
  const xaxis = axis("", {
    type: "date",
    fixedrange: true,
    hoverformat: DAY_FORMAT,
  });
  return {
    data: [week, ...bars, avg],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}

/**
 * US-339 /free/tech-vs-sp500: the XLK ÷ SPY drawdown in %, filled down
 * from 0, with the latest value and each trough annotated (date and %).
 * `dtick` sets the y-axis step: the since-2004 panel's is finer.
 */
export function drawdownSpec(
  series: [string, number][],
  marks: { latest: DrawdownPoint; troughs: DrawdownPoint[] },
  dtick: number
): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: true,
      rows: series.map(([x, dd]) => ({ x, lo: dd * 100, hi: dd * 100 })),
    },
  ];
  const ranges = withRanges(fit);
  // A deep trough's label sits above it, inside the fill; a shallow one's
  // below it, where there is room down to the axis floor, so neither runs
  // into the top margin. Two distances in turn keep neighbours apart; near
  // either end a label leans inward, so it never widens the x range. The latest's sits in the top margin on
  // the right, clear of the range buttons, with a line down to its point.
  const first = series.length ? series[0][0] : "";
  const last = series.length ? series[series.length - 1][0] : "";
  const span = Date.parse(last) - Date.parse(first) || 1;
  const lean = (date: string) => {
    const at = (Date.parse(date) - Date.parse(first)) / span;
    return at < 0.1 ? "left" : at > 0.9 ? "right" : "center";
  };
  const floor = series.reduce((m, [, dd]) => Math.min(m, dd), 0);
  const font = { family: MONO, size: 11, color: INK };
  const trough = (t: DrawdownPoint, i: number) => ({
    x: t.date,
    y: t.dd * 100,
    text: `${percentLabel(t.dd)}<br>${dateLabel(t.date)}`,
    showarrow: true,
    arrowhead: 0,
    arrowcolor: MUTED,
    ax: 0,
    ay: (i % 2 ? 58 : 26) * (t.dd < floor / 2 ? -1 : 1),
    xanchor: lean(t.date),
    font,
    bgcolor: "rgba(255, 255, 255, 0.85)",
  });
  const latest = {
    x: marks.latest.date,
    y: marks.latest.dd * 100,
    text: `Latest ${percentLabel(marks.latest.dd)}, ${dateLabel(
      marks.latest.date
    )}`,
    showarrow: true,
    arrowhead: 0,
    arrowcolor: MUTED,
    ax: 0,
    ayref: "y",
    ay: 0,
    xanchor: "right",
    yanchor: "bottom",
    font,
  };
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "Drawdown",
        x: series.map(([d]) => d),
        y: series.map(([, dd]) => dd * 100),
        fill: "tozeroy",
        fillcolor: DRAWDOWN_FILL,
        line: { color: DRAWDOWN_COLOR, width: 1 },
        hovertemplate: "Drawdown: %{y:.1f}%<extra></extra>",
      },
    ],
    layout: layoutFor(
      "",
      DAY_FORMAT,
      {
        yaxis: yAxis("", ranges.yaxis, {
          ticksuffix: "%",
          dtick,
          zerolinecolor: MUTED,
        }),
      },
      {
        annotations: [...marks.troughs.map(trough), latest],
      }
    ),
    config: CONFIG,
    fit,
  };
}

/**
 * US-341 /free/sigma-moves: each day's σ move as a line over a shaded
 * ±`band` "normal range", with the latest value and each listed outlier
 * annotated (date and σ). The page's own 1Y / 5Y / All buttons pick the
 * points, so the chart has no range buttons of its own.
 */
export function sigmaSpec(
  points: SigmaPoint[],
  marks: { latest: SigmaPoint; outliers: SigmaPoint[] },
  band: number
): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: points.map((p) => ({
        x: p.date,
        lo: Math.min(p.sigma, -band),
        hi: Math.max(p.sigma, band),
      })),
    },
  ];
  const ranges = withRanges(fit);
  const first = points.length ? points[0].date : "";
  const last = points.length ? points[points.length - 1].date : "";
  const span = Date.parse(last) - Date.parse(first) || 1;
  const font = { family: MONO, size: 11, color: INK };
  // Beside its point, towards the middle of the chart so it never widens
  // the x range, and hanging inward from the point's height so it stays
  // clear of the latest's label in the top margin.
  const outlier = (p: SigmaPoint) => {
    const right = (Date.parse(p.date) - Date.parse(first)) / span > 0.5;
    return {
      x: p.date,
      y: p.sigma,
      text: `${dateLabel(p.date)} · ${sigmaLabel(p.sigma)}`,
      showarrow: true,
      arrowhead: 0,
      arrowcolor: MUTED,
      ax: right ? -16 : 16,
      ay: 0,
      xanchor: right ? "right" : "left",
      yanchor: p.sigma < 0 ? "bottom" : "top",
      font,
      bgcolor: "rgba(255, 255, 255, 0.85)",
    };
  };
  const latest = {
    x: marks.latest.date,
    y: marks.latest.sigma,
    text: `Latest ${sigmaLabel(marks.latest.sigma)}, ${dateLabel(
      marks.latest.date
    )}`,
    showarrow: true,
    arrowhead: 0,
    arrowcolor: MUTED,
    ax: 0,
    ayref: "y",
    ay: ranges.yaxis ? ranges.yaxis[1] : band,
    xanchor: "right",
    yanchor: "bottom",
    font,
  };
  // The latest's own label already gives its date and σ.
  const listed = marks.outliers.filter((p) => p.date !== marks.latest.date);
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    {
      yaxis: yAxis("", ranges.yaxis, {
        ticksuffix: "σ",
        zerolinecolor: MUTED,
      }),
    },
    {
      margin: { l: 8, r: 8, t: 28, b: 8 },
      shapes: [
        {
          type: "rect",
          xref: "paper",
          x0: 0,
          x1: 1,
          yref: "y",
          y0: -band,
          y1: band,
          fillcolor: SIGMA_BAND_FILL,
          line: { width: 0 },
          layer: "below",
        },
      ],
      annotations: [...listed.map(outlier), latest],
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: "σ move",
        x: points.map((p) => p.date),
        y: points.map((p) => p.sigma),
        line: { color: SIGMA_COLOR, width: 1 },
        hovertemplate: "σ move: %{y:.2f}σ<extra></extra>",
      },
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit,
  };
}

/** `iso` moved by `days` (fractions too), as a Plotly date-axis value. */
function shiftDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 19)
    .replace("T", " ");
}

/**
 * US-367 /free/sigma-moves's chop panel: one bar per week, its count of big
 * weeks among the trailing CHOP_WINDOW, with the current streak's bars in
 * CHOP_STREAK_COLOR and each bear-market run shaded behind the bars. The
 * shading is built from `weeks` only, so it never reaches past the range
 * shown; its edges sit half a week either side, between bars. The y-axis
 * is 0 to CHOP_Y_MAX, and grows only for a week above it.
 */
export function chopSpec(weeks: ChopWeek[]): PlotSpec {
  const yMax = weeks.reduce((m, [, count]) => Math.max(m, count), CHOP_Y_MAX);
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    {
      yaxis: yAxis("", [0, yMax], {
        tickformat: "d",
        dtick: 2,
        zerolinecolor: MUTED,
      }),
    },
    {
      margin: { l: 8, r: 8, t: 16, b: 8 },
      hovermode: "closest",
      bargap: 0.15,
      shapes: bearBands(weeks).map(([first, last]) => ({
        type: "rect",
        xref: "x",
        x0: shiftDays(first, -3.5),
        x1: shiftDays(last, 3.5),
        yref: "paper",
        y0: 0,
        y1: 1,
        fillcolor: BEAR_FILL,
        line: { width: 0 },
        layer: "below",
      })),
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      {
        type: "bar",
        name: "Big weeks",
        x: weeks.map(([d]) => d),
        y: weeks.map(([, count]) => count),
        customdata: weeks.map(([, , , ret]) => [moveLabel(ret)]),
        marker: {
          color: weeks.map(([, , flag]) =>
            flag & CHOP_STREAK ? CHOP_STREAK_COLOR : CHOP_BAR_COLOR
          ),
        },
        hovertemplate: `Week ending %{x|${DAY_FORMAT}}<br>Return: %{customdata[0]}<br>%{y} of ${CHOP_WINDOW} weeks moved ${CHOP_THRESHOLD_LABEL}+<extra></extra>`,
      },
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}

/** Log-axis ticks, as growth factors (1 + return): 1, 2, 5 per decade. */
function logTicks(lo: number, hi: number): number[] {
  const ticks: number[] = [];
  const from = Math.floor(Math.log10(lo));
  const to = Math.ceil(Math.log10(hi));
  for (let e = from; e <= to; e++) {
    for (const m of [1, 2, 5]) {
      const v = Number((m * 10 ** e).toPrecision(6));
      if (v >= lo / 1.5 && v <= hi * 1.5) ticks.push(v);
    }
  }
  return ticks;
}

/** A growth factor as a whole-percent return: 1 → "0%", 10 → "+900%". */
function factorTick(v: number): string {
  const pct = Math.round((v - 1) * 100);
  if (pct === 0) return "0%";
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct).toLocaleString("en-US")}%`;
}

/**
 * US-373 /free/btc-vs-spy: BTCUSD's and SPY's cumulative return, one
 * line each. Linear plots the return in %; log plots the growth factor
 * 1 + return on a log axis (the only way a log axis can show 0% and
 * losses), its ticks labelled as returns. The page's own range buttons pick
 * the points, so the chart has no range buttons and no refit. US-396: each
 * trace is named with the page's basis, as its legend is.
 */
export function cumulativeSpec(
  points: ReturnPoint[],
  scale: BtcVsSpyScale,
  basis: PriceBasis = "price"
): PlotSpec {
  const log = scale === "log";
  const y = (r: number) => (log ? 1 + r : r * 100);
  const trace = (
    name: string,
    color: string,
    pick: (p: ReturnPoint) => number
  ) => ({
    type: "scatter",
    mode: "lines",
    name,
    x: points.map((p) => p.date),
    y: points.map((p) => y(pick(p))),
    customdata: points.map((p) => returnLabel(pick(p))),
    line: { color, width: 1.5 },
    hovertemplate: `${name}: %{customdata}<extra></extra>`,
  });
  let yaxis: Record<string, unknown>;
  if (log) {
    const factors = points.flatMap((p) => [1 + p.btc, 1 + p.spy]);
    const ticks = logTicks(Math.min(...factors, 1), Math.max(...factors, 1));
    yaxis = yAxis("", null, {
      type: "log",
      tickvals: ticks,
      ticktext: ticks.map(factorTick),
    });
  } else {
    yaxis = yAxis("", null, { ticksuffix: "%", zerolinecolor: MUTED });
  }
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    { yaxis },
    {
      margin: { l: 8, r: 8, t: 16, b: 8 },
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      trace(legendFor(BTC_TICKER, basis), BTC_COLOR, (p) => p.btc),
      trace(legendFor(SPY_TICKER, basis), SPY_COLOR, (p) => p.spy),
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}

/** A dollar tick: 500 → "$500", 20000 → "$20k", 1500000 → "$1.5M". */
function usdTick(v: number): string {
  const short = (n: number) =>
    n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (v >= 1e6) return `$${short(v / 1e6)}M`;
  if (v >= 1e3) return `$${short(v / 1e3)}k`;
  return `$${short(v)}`;
}

/**
 * US-383 /free/btc-vs-spy's "$10k grows to" view: each series' $10,000
 * over the page's window, on its own close dates (BTCUSD every day, SPY on
 * US market days), a hollow dot on its first close. Linear plots dollars;
 * log plots dollars on a log axis with dollar ticks. Like cumulativeSpec,
 * it has no range buttons and no refit.
 */
export function growthSpec(
  btc: GrowthPoint[],
  spy: GrowthPoint[],
  scale: BtcVsSpyScale,
  basis: PriceBasis = "price"
): PlotSpec {
  const trace = (name: string, color: string, points: GrowthPoint[]) => ({
    type: "scatter",
    mode: "lines+markers",
    name,
    x: points.map((p) => p.date),
    y: points.map((p) => p.value),
    customdata: points.map((p) => usdLabel(p.value)),
    line: { color, width: 1.5 },
    marker: {
      color,
      symbol: "circle-open",
      size: points.map((_, i) => (i === 0 ? 8 : 0)),
    },
    hovertemplate: `${name}: %{customdata}<extra></extra>`,
  });
  let yaxis: Record<string, unknown>;
  if (scale === "log") {
    const values = [...btc, ...spy].map((p) => p.value);
    const ticks = logTicks(
      Math.min(...values, GROWTH_START),
      Math.max(...values, GROWTH_START)
    );
    yaxis = yAxis("", null, {
      type: "log",
      tickvals: ticks,
      ticktext: ticks.map(usdTick),
    });
  } else {
    yaxis = yAxis("", null, { tickprefix: "$", tickformat: ",.0f" });
  }
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    { yaxis },
    {
      margin: { l: 8, r: 8, t: 16, b: 8 },
    }
  );
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      trace(legendFor(BTC_TICKER, basis), BTC_COLOR, btc),
      trace(legendFor(SPY_TICKER, basis), SPY_COLOR, spy),
    ],
    layout: { ...layout, xaxis },
    config: CONFIG,
    fit: [],
  };
}

/** Above this many edges, only whole doublings (0%, +100%, −50%…) get a
 * tick label, so a wide BTCUSD spread stays legible on a phone. */
const HISTOGRAM_MAX_TICKS = 12;

/**
 * US-374 /free/btc-vs-spy's histogram: one bar per bucket for SPY and one
 * for BTCUSD, side by side, on the shared log-spaced edges. The x-axis is
 * log2(1 + return), so every bucket is the same width; ticks sit on the
 * edges, labelled as % returns. Losses are shaded "Down today". The bars'
 * width and offset are set from the bucket width, so each pair sits inside
 * its bucket's ticks.
 */
export function histogramSpec(h: ReturnHistogram): PlotSpec {
  const unit = 1 / BUCKETS_PER_DOUBLING;
  const at = (k: number) => k * unit;
  const ks = h.edges.map((_, i) => h.first + i);
  const last = ks[ks.length - 1];
  const centres = ks.slice(0, -1).map((k) => at(k + 0.5));
  const ranges = ks
    .slice(0, -1)
    .map(
      (k, i) =>
        `${factorTick(1 + h.edges[i])} to ${factorTick(1 + h.edges[i + 1])}`
    );
  const ticks =
    ks.length > HISTOGRAM_MAX_TICKS
      ? ks.filter((k) => k % BUCKETS_PER_DOUBLING === 0)
      : ks;
  const width = unit * 0.4;
  const trace = (
    name: string,
    color: string,
    counts: number[],
    offset: number
  ) => ({
    type: "bar",
    name,
    x: centres,
    y: counts,
    width,
    offset,
    customdata: ranges,
    marker: { color },
    hovertemplate: `${name} %{customdata}: %{y} days<extra></extra>`,
  });
  const layout = layoutFor(
    "",
    "",
    {
      yaxis: yAxis(HISTOGRAM_Y_TITLE, null, {
        tickformat: "d",
        rangemode: "tozero",
        zerolinecolor: MUTED,
      }),
    },
    {
      margin: { l: 8, r: 8, t: 16, b: 8 },
      hovermode: "closest",
      barmode: "group",
      shapes:
        h.first < 0
          ? [
              {
                type: "rect",
                xref: "x",
                x0: at(h.first),
                x1: 0,
                yref: "paper",
                y0: 0,
                y1: 1,
                fillcolor: BEAR_FILL,
                line: { width: 0 },
                layer: "below",
              },
            ]
          : [],
      annotations:
        h.first < 0
          ? [
              {
                text: DOWN_TODAY,
                xref: "x",
                x: at(h.first),
                xanchor: "left",
                yref: "paper",
                y: 1,
                yanchor: "top",
                showarrow: false,
                font: { family: MONO, size: 12, color: MUTED },
              },
            ]
          : [],
    }
  );
  return {
    data: [
      trace(SPY_TICKER, SPY_COLOR, h.spy, -width - unit * 0.02),
      trace(BTC_TICKER, BTC_COLOR, h.btc, unit * 0.02),
    ],
    layout: {
      ...layout,
      xaxis: axis("Return from buy day to today", {
        type: "linear",
        fixedrange: true,
        range: [at(h.first), at(last)],
        tickmode: "array",
        tickvals: ticks.map(at),
        ticktext: ticks.map((k) => factorTick(1 + h.edges[k - h.first])),
        zeroline: false,
      }),
    },
    config: CONFIG,
    fit: [],
  };
}

export const PRICE_HISTORY_COLOR = "#2f5bb7";

/**
 * US-418 security page's price history: the stored PRICE_RETURN closes as
 * one line, the y-axis fitted to the dates in view. A single close draws a
 * marker, not a line. Values are plotted as sent, with no unit.
 */
export function priceHistorySpec(closes: Close[]): PlotSpec {
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: closes.map((c) => ({ x: c.date, lo: c.close, hi: c.close })),
    },
  ];
  const ranges = withRanges(fit);
  return {
    data: [
      {
        type: "scatter",
        mode: closes.length === 1 ? "markers" : "lines",
        name: "Price",
        x: closes.map((c) => c.date),
        y: closes.map((c) => c.close),
        line: { color: PRICE_HISTORY_COLOR, width: 1.5 },
        marker: { color: PRICE_HISTORY_COLOR, size: 8 },
        hovertemplate: "Price: %{y}<extra></extra>",
      },
    ],
    layout: layoutFor("", DAY_FORMAT, { yaxis: yAxis("", ranges.yaxis) }),
    config: CONFIG,
    fit,
  };
}

/** A category (year) chart's layout: no range buttons, no zoom. */
function yearLayout(
  ticktext: string[],
  tickvals: string[],
  extra: Record<string, unknown> = {}
): Record<string, any> {
  return {
    // The chart's box (PlotlyChart's .plot) is 320 px tall; a taller
    // figure spills over the caption under it.
    height: 320,
    margin: { l: 8, r: 8, t: 16, b: 8 },
    paper_bgcolor: "#ffffff",
    plot_bgcolor: "#ffffff",
    font: { family: MONO, size: 12, color: MUTED },
    showlegend: false,
    hovermode: "x unified",
    hoverlabel: { font: { family: MONO, size: 12, color: INK } },
    dragmode: false,
    xaxis: axis("", {
      type: "category",
      fixedrange: true,
      tickvals,
      ticktext,
      // Never sideways: yearTicks thins the labels to fit instead.
      tickangle: 0,
      gridcolor: "rgba(0,0,0,0)",
    }),
    yaxis: axis("", { fixedrange: true, zerolinecolor: MUTED }),
    ...extra,
  };
}

const billionsOrNull = (v: number | null) => (v === null ? null : v / 1e9);

/** A year's result under its label: "+165", "−132", "n/a", or why. */
export function resultTick(bar: SomaPnlYearBar): string {
  if (!bar.loaded) return "Didn't load";
  if (bar.result === null) return "n/a";
  const text = tableBillions(bar.result, 0);
  return bar.result > 0 ? `+${text}` : text;
}

/** A tick label's width in px: `chars` of the 12 px mono font, plus room
 * between neighbours. */
const tickPx = (chars: number) => chars * 7.3 + 2;

/** A year as the narrow axis shows it: "’11". */
const shortYear = (year: number) => `\u2019${String(year).slice(2)}`;

export interface YearTicks {
  /** The results are off the axis: the page lists them instead. */
  compact: boolean;
  tickvals: string[];
  ticktext: string[];
}

/**
 * US-467: a year chart's x labels, level, for a plot area `plotWidth` px
 * wide. With `results`, each year has its result under it when that fits;
 * otherwise (or without `results`) the labels are short years, every
 * second (third…) one when they still don't fit. Width unknown (not drawn
 * yet): the wide labels. `padPx`: the px of plot width the years don't
 * get, e.g. the room Plotly leaves for markers at each end.
 */
export function yearTicks(
  years: number[],
  results: string[] | null,
  plotWidth?: number,
  padPx = 0
): YearTicks {
  const all = years.map(String);
  const wide = results
    ? years.map((y, i) => `${y}<br><b>${results[i]}</b>`)
    : years.map(shortYear);
  const wideChars = Math.max(
    0,
    ...years.map((y, i) =>
      results ? Math.max(String(y).length, results[i].length) : 3
    )
  );
  const slot =
    plotWidth && years.length
      ? Math.max(plotWidth - padPx, 1) / years.length
      : 0;
  if (!slot || slot >= tickPx(wideChars)) {
    return { compact: false, tickvals: all, ticktext: wide };
  }
  const step = Math.ceil(tickPx(3) / slot);
  const kept = years.map((_, i) => i).filter((i) => i % step === 0);
  return {
    compact: results !== null,
    tickvals: kept.map((i) => all[i]),
    ticktext: kept.map((i) => shortYear(years[i])),
  };
}

/** Plotly widens Year by year's x range for its result dots, by about
 * 10 px at each end (measured at 320 to 390 px). */
const RESULT_DOT_PAD = 24;

/** The Year by year chart's labels: see yearTicks. */
export function somaPnlYearTicks(
  bars: SomaPnlYearBar[],
  plotWidth?: number
): YearTicks {
  return yearTicks(
    bars.map((b) => b.year),
    bars.map(resultTick),
    plotWidth,
    RESULT_DOT_PAD
  );
}

/**
 * US-444 /free/soma-pnl Year by year: each year's four parts as stacked
 * bars (gains up, losses down) and its result as a white dot, $ billions.
 * A part that isn't available draws no bar; the year's result under its
 * label then reads "n/a".
 */
export function somaPnlYearsSpec(
  bars: SomaPnlYearBar[],
  plotWidth?: number
): PlotSpec {
  const x = bars.map((b) => String(b.year));
  const parts = SOMA_PNL_PARTS.map((part) => ({
    type: "bar",
    name: part.label,
    x,
    y: bars.map((b) => billionsOrNull(b.parts[part.key])),
    marker: { color: part.color },
    hovertemplate: `${part.label}: %{y:,.1f}<extra></extra>`,
  }));
  const result = {
    type: "scatter",
    mode: "markers",
    name: "Result for the year",
    x,
    y: bars.map((b) => billionsOrNull(b.result)),
    marker: {
      color: "#ffffff",
      size: 10,
      line: { color: INK, width: 2 },
    },
    hovertemplate: "Result for the year: %{y:,.1f}<extra></extra>",
  };
  const ticks = somaPnlYearTicks(bars, plotWidth);
  return {
    data: [...parts, result],
    layout: yearLayout(ticks.ticktext, ticks.tickvals, {
      barmode: "relative",
      bargap: 0.35,
    }),
    config: CONFIG,
    fit: [],
  };
}

/** US-500: the book-yield chart's lines: the Fed's (thick), the funds
 * target's (stepped) and Treasury marketable debt's (light dotted).
 * US-505 renamed the card's page and widened its lines; US-507 swapped
 * the coupon line for the book yield. */
export const SOMA_BOOK_YIELD_FED_COLOR = "#0d1b2a";
export const SOMA_BOOK_YIELD_EFFR_COLOR = "#e8a33d";
export const SOMA_BOOK_YIELD_MARKETABLE_COLOR = "#8fb2f5";

/** Below this plot width (px) the end labels drop the line name and keep
 * the value; the key under the chart carries the names. */
export const SOMA_BOOK_YIELD_NARROW_PX = 480;

/** The end labels' smallest vertical gap, px. */
const SOMA_BOOK_YIELD_LABEL_GAP_PX = 18;

/** The plot area's nominal height, px, for spreading the end labels and
 * placing the low label. */
const SOMA_BOOK_YIELD_PLOT_H_PX = 260;

/** A mono label's width in px: `chars` of the 12 px font, plus padding. */
const labelPx = (chars: number) => Math.ceil(chars * 7.3 + 16);

export const SOMA_PNL_MARKET_COLOR = "#1b3a7a";

/**
 * US-444 /free/soma-pnl Market value against cost: PROFIT_LOSS at each
 * year-end, $ billions, labelled on its bar. A year-end without a figure
 * draws no bar.
 */
export function somaPnlMarketSpec(
  points: SomaPnlYearEndGain[],
  plotWidth?: number
): PlotSpec {
  const x = points.map((p) => String(p.year));
  const ticks = yearTicks(
    points.map((p) => p.year),
    null,
    plotWidth
  );
  return {
    data: [
      {
        type: "bar",
        name: "Market value less cost",
        x,
        y: points.map((p) => billionsOrNull(p.profitLoss)),
        text: points.map((p) =>
          p.profitLoss === null ? "" : tableBillions(p.profitLoss, 0)
        ),
        textposition: "outside",
        cliponaxis: false,
        marker: { color: SOMA_PNL_MARKET_COLOR },
        hovertemplate: "Market value less cost: %{y:,.1f}<extra></extra>",
      },
    ],
    layout: yearLayout(ticks.ticktext, ticks.tickvals, { bargap: 0.25 }),
    config: CONFIG,
    fit: [],
  };
}

/**
 * US-500: `ys` (px from the top of a `heightPx` plot) pushed apart so no
 * two are closer than `minGapPx`, in order, clamped to the plot; the
 * stack shifts up when it runs past the bottom. The output is in the
 * input's order.
 */
export function spreadEndLabels(
  ys: number[],
  minGapPx: number,
  heightPx: number
): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b]);
  const placed = new Array<number>(ys.length);
  let prev = -Infinity;
  for (const i of order) {
    const y = Math.min(Math.max(ys[i], 0), heightPx);
    prev = placed[i] = Math.max(y, prev + minGapPx);
  }
  const overflow = prev - heightPx;
  if (overflow > 0) {
    for (const i of order) placed[i] -= overflow;
  }
  return placed;
}

/** US-505: the low label's text for `view`. */
export function bookYieldLowText(view: SomaBookYieldView): string {
  return `Lowest ${view.low.pct.toFixed(2)}%<br>${weekLabel(view.low.date)}`;
}

/** US-505: the low label's box in px, from its two lines of 12 px mono. */
function bookYieldLowBox(text: string): { width: number; height: number } {
  return {
    width: Math.ceil(
      Math.max(...text.split("<br>").map((part) => part.length)) * 7.3 + 8
    ),
    height: 34,
  };
}

interface LowCandidate {
  ax: number;
  ay: number;
  xanchor: "left" | "right";
  yanchor: "top" | "bottom";
}

/** True when the segment a–b touches the box (in px, y down). */
function segmentHitsBox(
  a: [number, number],
  b: [number, number],
  box: { x0: number; y0: number; x1: number; y1: number }
): boolean {
  const inside = (x: number, y: number) =>
    x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  if (inside(a[0], a[1]) || inside(b[0], b[1])) return true;
  const orient = (p: number[], q: number[], r: number[]) =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const cross = (c: number[], d: number[]) =>
    orient(a, b, c) * orient(a, b, d) < 0 &&
    orient(c, d, a) * orient(c, d, b) < 0;
  const corners = [
    [box.x0, box.y0],
    [box.x1, box.y0],
    [box.x1, box.y1],
    [box.x0, box.y1],
  ];
  return corners.some((c, k) => cross(c, corners[(k + 1) % 4]));
}

/**
 * US-505: where the low label goes so it crosses none of the three
 * lines: above-right, above-left, below-right, then below-left of the
 * low point, nearest first, then the same corners further out (on a
 * narrow plot the label covers more dates, so the near corners may all
 * be crossed). The first box that clears every drawn segment (the funds
 * target's hv steps included) in a `plotWidth` by `heightPx` plot with
 * the y range `yRange` wins. Null when no corner fits: the low is still
 * in the headline. Dates map across the lines' own first to last date.
 */
export function lowLabelPlacement(
  view: SomaBookYieldView,
  plotWidth: number,
  heightPx: number,
  yRange: [number, number]
): { ax: number; ay: number; yanchor: "top" | "bottom" } | null {
  const [lo, hi] = yRange;
  const span = hi - lo || 1;
  const all = [...view.fed, ...view.effr, ...view.marketable];
  const firstMs = Math.min(...all.map((p) => Date.parse(p.date)));
  const lastMs = Math.max(...all.map((p) => Date.parse(p.date)));
  const xSpan = lastMs - firstMs || 1;
  const toX = (date: string) =>
    ((Date.parse(date) - firstMs) / xSpan) * plotWidth;
  const toY = (v: number) => (1 - (v - lo) / span) * heightPx;
  // Every drawn segment in px: the funds target steps through its hv
  // corners, the other lines straight between their points.
  const segments: [[number, number], [number, number]][] = [];
  const stepped = (key: string) => key === "effr";
  for (const [key, points] of [
    ["fed", view.fed],
    ["effr", view.effr],
    ["marketable", view.marketable],
  ] as const) {
    const pts = points.map(
      (p) => [toX(p.date), toY(p.pct)] as [number, number]
    );
    for (let i = 0; i + 1 < pts.length; i++) {
      if (stepped(key)) {
        segments.push([pts[i], [pts[i + 1][0], pts[i][1]]]);
        segments.push([[pts[i + 1][0], pts[i][1]], pts[i + 1]]);
      } else {
        segments.push([pts[i], pts[i + 1]]);
      }
    }
  }
  const { width, height } = bookYieldLowBox(bookYieldLowText(view));
  const at = (c: LowCandidate) => {
    const px = toX(view.low.date);
    const py = toY(view.low.pct);
    const x = px + c.ax;
    const y = py + c.ay;
    return {
      x0: c.xanchor === "left" ? x : x - width,
      x1: c.xanchor === "left" ? x + width : x,
      y0: c.yanchor === "top" ? y : y - height,
      y1: c.yanchor === "top" ? y + height : y,
    };
  };
  const candidates: LowCandidate[] = [14, 54, 94].flatMap((dy) => [
    { ax: 12, ay: -dy, xanchor: "left", yanchor: "bottom" },
    { ax: -12, ay: -dy, xanchor: "right", yanchor: "bottom" },
    { ax: 12, ay: dy, xanchor: "left", yanchor: "top" },
    { ax: -12, ay: dy, xanchor: "right", yanchor: "top" },
  ]);
  for (const c of candidates) {
    const box = at(c);
    if (box.x0 < 0 || box.x1 > plotWidth || box.y0 < 0 || box.y1 > heightPx) {
      continue;
    }
    if (segments.some(([a, b]) => segmentHitsBox(a, b, box))) continue;
    return { ax: c.ax, ay: c.ay, yanchor: c.yanchor };
  }
  return null;
}

/**
 * US-500 /free/treasury-book-yield's book yield (US-505 moved the card from
 * /free/soma and widened its lines; US-507 swapped the coupon line for
 * the book yield): the Fed's book yield (thick), the funds target's
 * upper bound (stepped) and Treasury marketable debt (light dotted),
 * one point per month. Each line ends with its latest
 * value and name in the right margin, in paper coordinates so the date
 * axis ends at the last point; the Fed's lowest point is marked where
 * lowLabelPlacement clears all three lines, or not at all when no
 * corner fits. A missing series draws no trace. `plotWidth` is the plot
 * area's width in px (US-467): under SOMA_BOOK_YIELD_NARROW_PX the end
 * labels keep the value only.
 */
export function somaBookYieldSpec(
  view: SomaBookYieldView,
  plotWidth?: number
): PlotSpec {
  const narrow =
    plotWidth !== undefined && plotWidth < SOMA_BOOK_YIELD_NARROW_PX;
  const lines = [
    {
      key: "marketable" as const,
      points: view.marketable,
      color: SOMA_BOOK_YIELD_MARKETABLE_COLOR,
      width: 2,
    },
    {
      key: "effr" as const,
      points: view.effr,
      color: SOMA_BOOK_YIELD_EFFR_COLOR,
      width: 2,
    },
    {
      key: "fed" as const,
      points: view.fed,
      color: SOMA_BOOK_YIELD_FED_COLOR,
      width: 3,
    },
  ].filter((line) => line.points.length > 0);
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: lines.flatMap((line) =>
        line.points.map((p) => ({ x: p.date, lo: p.pct, hi: p.pct }))
      ),
    },
  ];
  const ranges = withRanges(fit);
  const [lo, hi] = ranges.yaxis ?? [0, 1];
  const span = hi - lo || 1;
  const toPx = (v: number) => (1 - (v - lo) / span) * SOMA_BOOK_YIELD_PLOT_H_PX;
  const toValue = (px: number) =>
    Math.round((hi - (px / SOMA_BOOK_YIELD_PLOT_H_PX) * span) * 100) / 100;
  const ends = lines.map((line) => line.points[line.points.length - 1]);
  const spread = spreadEndLabels(
    ends.map((p) => toPx(p.pct)),
    SOMA_BOOK_YIELD_LABEL_GAP_PX,
    SOMA_BOOK_YIELD_PLOT_H_PX
  );
  const labelOf = (name: string, pct: number) =>
    narrow ? `${pct.toFixed(2)}%` : `${pct.toFixed(2)}% · ${name}`;
  const font = { family: MONO, size: 12, color: INK };
  // In the right margin, in paper coordinates: at a data x they would
  // stretch the date axis past the last point.
  const annotations: Record<string, unknown>[] = lines.map((line, i) => ({
    xref: "paper",
    x: 1,
    xshift: 6,
    y: toValue(spread[i]),
    text: labelOf(SOMA_BOOK_YIELD_LINE_NAMES[line.key], ends[i].pct),
    showarrow: false,
    xanchor: "left",
    yanchor: "middle",
    font,
    bgcolor: "rgba(255, 255, 255, 0.9)",
  }));
  // Where it clears all three lines, off the point; left out when no
  // corner fits (an earlier week picked, or the lines all around it).
  const lowText = bookYieldLowText(view);
  const placed = lowLabelPlacement(
    view,
    plotWidth ?? 800,
    SOMA_BOOK_YIELD_PLOT_H_PX,
    ranges.yaxis ?? [0, 1]
  );
  if (placed) {
    annotations.push({
      x: view.low.date,
      y: view.low.pct,
      text: lowText,
      align: placed.ax >= 0 ? "left" : "right",
      showarrow: true,
      arrowhead: 0,
      arrowcolor: MUTED,
      ax: placed.ax,
      ay: placed.ay,
      xanchor: placed.ax >= 0 ? "left" : "right",
      yanchor: placed.yanchor,
      font,
      bgcolor: "rgba(255, 255, 255, 0.9)",
    });
  }
  const data = lines.map((line) => ({
    type: "scatter",
    mode: line.points.length > 1 ? "lines" : "lines+markers",
    name: SOMA_BOOK_YIELD_LINE_NAMES[line.key],
    x: line.points.map((p) => p.date),
    y: line.points.map((p) => p.pct),
    connectgaps: false,
    // The hv step joins monthly samples: a target change shows at a
    // month boundary, not on its real date.
    line: {
      color: line.color,
      width: line.width,
      ...(line.key === "effr" ? { shape: "hv" } : {}),
      ...(line.key === "marketable" ? { dash: "dot" } : {}),
    },
    marker: { color: line.color, size: 6 },
    hovertemplate: `${
      SOMA_BOOK_YIELD_LINE_NAMES[line.key]
    }: %{y:.2f}%<extra></extra>`,
  }));
  const endLengths = lines.map(
    (_, i) => (annotations[i].text as string).length
  );
  const layout = layoutFor(
    "",
    DAY_FORMAT,
    {
      yaxis: yAxis("", ranges.yaxis, { ticksuffix: "%" }),
    },
    {
      margin: { l: 8, r: labelPx(Math.max(...endLengths)) + 6, t: 44, b: 8 },
      annotations,
    }
  );
  return { data, layout, config: CONFIG, fit };
}

/** US-509: the yield card's lines, in the first chart's colours: the Fed's
 * book yield (thick) and Treasury marketable debt. */
export const SOMA_PROJECTION_FED_COLOR = SOMA_BOOK_YIELD_FED_COLOR;
export const SOMA_PROJECTION_TREASURY_COLOR = SOMA_BOOK_YIELD_MARKETABLE_COLOR;

/** US-509: the yield card's trace names. */
export const SOMA_PROJECTION_LINE_NAMES = {
  fed: SOMA_BOOK_YIELD_LINE_NAMES.fed,
  treasury: SOMA_BOOK_YIELD_LINE_NAMES.marketable,
  fedLevel: "Fed's terminal yield",
  treasuryLevel: "Treasury's terminal yield",
} as const;

/** US-509: one HTML key entry under a new card's chart: the approved
 * canvas's names, in the traces' colours and dash styles. */
export interface ChartKeyEntry {
  name: string;
  color: string;
  // US-525: the pro keys also use Plotly custom dash strings ("7px,5px").
  // The named values keep their literal type; anything else is a string.
  dash:
    | "solid"
    | "dash"
    | "dot"
    | "dashdot"
    | "longdash"
    | "longdashdot"
    | (string & {});
}

/** US-509: the yield card's figure-group headings, as the canvas has them. */
export const SOMA_PROJECTION_GROUP_NAMES = {
  fed: "Fed book yield",
  treasury: "All Treasury marketable debt",
} as const;

/** US-509: the yield chart's key: both lines, then the one dotted
 * terminal level both share (in muted, as the canvas draws it: the two
 * levels have their lines' colours on the chart). */
export const SOMA_PROJECTION_KEY: ChartKeyEntry[] = [
  {
    name: SOMA_PROJECTION_GROUP_NAMES.fed,
    color: SOMA_PROJECTION_FED_COLOR,
    dash: "solid",
  },
  {
    name: SOMA_PROJECTION_GROUP_NAMES.treasury,
    color: SOMA_PROJECTION_TREASURY_COLOR,
    dash: "solid",
  },
  { name: "Terminal level", color: MUTED, dash: "dot" },
];

/** US-509: the interest card's trace names and colours. */
export const SOMA_INTEREST_LINE_NAMES = {
  history: "A year's interest",
  projected: "A year's interest, projected",
  needed: "Real GDP growth needed",
  gdp: "Real growth, last four quarters",
} as const;
export const SOMA_INTEREST_HISTORY_COLOR = "#0d1b2a";
export const SOMA_INTEREST_PROJECTED_COLOR = "#0d1b2a";
export const SOMA_INTEREST_NEEDED_COLOR = "#2f5bb7";
export const SOMA_INTEREST_GDP_COLOR = "#2f5bb7";

/** US-509: the interest card's main chart heading, as the canvas has it. */
export const SOMA_INTEREST_MAIN_TITLE = "A year's interest, in dollars";
export const SOMA_INTEREST_MAIN_SUB =
  "Face outstanding times average yield, one point a month.";

/** US-509: the main chart's key: the solid past, then the dashed future. */
export const SOMA_INTEREST_MAIN_KEY: ChartKeyEntry[] = [
  { name: "Last 20 years", color: SOMA_INTEREST_HISTORY_COLOR, dash: "solid" },
  {
    name: "Next 30 years, debt up 3% a year",
    color: SOMA_INTEREST_PROJECTED_COLOR,
    dash: "dash",
  },
];

/** US-513: the published paths' trace styles: each differs from the navy
 * 3% line and the blue GDP lines by colour and by dash. */
export const SOMA_DEBT_PATH_STYLES: Record<
  DebtPathKey,
  { color: string; dash: "dashdot" | "longdash" | "longdashdot" }
> = {
  cbo: { color: "#0e7c5b", dash: "dashdot" },
  pwbm: { color: "#b42318", dash: "longdash" },
  house: { color: "#7c3aed", dash: "longdashdot" },
};

/** US-513: a published path's trace and key label: "CBO, Feb 2026". */
export function debtPathLabel(
  path: Pick<DebtPathView, "name" | "published">
): string {
  return path.published
    ? `${path.name}, ${shortMonthLabel(path.published)}`
    : path.name;
}

/** US-513: the main chart's key from the view's paths: the solid past,
 * then the 3% future, then each published path. */
export function interestMainKey(view: InterestCostView): ChartKeyEntry[] {
  const paths = view.paths ?? [];
  if (paths.length === 0) return [...SOMA_INTEREST_MAIN_KEY];
  const entries = [SOMA_INTEREST_MAIN_KEY[0]];
  for (const path of paths) {
    if (path.key === "3pct") {
      entries.push(SOMA_INTEREST_MAIN_KEY[1]);
    } else {
      entries.push({
        name: debtPathLabel(path),
        ...SOMA_DEBT_PATH_STYLES[path.key],
      });
    }
  }
  return entries;
}

/** US-513: the small chart's key from the view's paths: the 3% needed
 * line, then each published path with a needed line, then the dotted
 * level when real GDP was read. */
export function gdpKey(view: InterestCostView): ChartKeyEntry[] {
  const paths = (view.paths ?? []).filter((p) => p.needed);
  const entries: ChartKeyEntry[] = paths.length === 0 ? [SOMA_GDP_KEY[0]] : [];
  for (const path of paths) {
    if (path.key === "3pct") {
      entries.push(SOMA_GDP_KEY[0]);
    } else {
      entries.push({
        name: debtPathLabel(path),
        ...SOMA_DEBT_PATH_STYLES[path.key],
      });
    }
  }
  if (view.gdp) entries.push(SOMA_GDP_KEY[1]);
  return entries;
}

/** US-509: the small chart's heading, as the canvas has it. */
export const SOMA_GDP_TITLE = "GDP growth needed to keep interest's share";
export const SOMA_GDP_SUB =
  "Average real growth a year from today to each year, for interest to be no bigger a share of GDP than today.";

/** US-509: the small chart's key: the needed line, then the dotted
 * level (left out with the level when real GDP could not be read). */
export const SOMA_GDP_KEY: ChartKeyEntry[] = [
  {
    name: "Debt up 3% a year",
    color: SOMA_INTEREST_NEEDED_COLOR,
    dash: "solid",
  },
  {
    name: "Last four quarters",
    color: SOMA_INTEREST_GDP_COLOR,
    dash: "dot",
  },
];

/**
 * US-509: the yield card: the Fed's and the Treasury's book yields over
 * the next 30 years, one point a month, in the first chart's colours,
 * with a dotted level marking where each one ends. No end labels: the
 * headline figures carry the values.
 */
export function somaProjectionSpec(view: BookYieldProjectionView): PlotSpec {
  const lines = [
    {
      key: "treasury" as const,
      line: view.treasury,
      color: SOMA_PROJECTION_TREASURY_COLOR,
    },
    {
      key: "fed" as const,
      line: view.fed,
      color: SOMA_PROJECTION_FED_COLOR,
    },
  ];
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: [
        ...lines.flatMap((entry) =>
          entry.line.points.map((p) => ({ x: p.date, lo: p.pct, hi: p.pct }))
        ),
        // The levels, at both ends of the chart.
        ...lines.flatMap((entry) => [
          {
            x: entry.line.points[0].date,
            lo: entry.line.terminalPct,
            hi: entry.line.terminalPct,
          },
          {
            x: entry.line.points[entry.line.points.length - 1].date,
            lo: entry.line.terminalPct,
            hi: entry.line.terminalPct,
          },
        ]),
      ],
    },
  ];
  const ranges = withRanges(fit);
  const data: Record<string, unknown>[] = [];
  for (const entry of lines) {
    const name =
      entry.key === "fed"
        ? SOMA_PROJECTION_LINE_NAMES.fed
        : SOMA_PROJECTION_LINE_NAMES.treasury;
    data.push({
      type: "scatter",
      mode: "lines",
      name,
      x: entry.line.points.map((p) => p.date),
      y: entry.line.points.map((p) => p.pct),
      connectgaps: false,
      line: { color: entry.color, width: entry.key === "fed" ? 3 : 2 },
      hovertemplate: `${name}: %{y:.2f}%<extra></extra>`,
    });
    const first = entry.line.points[0].date;
    const last = entry.line.points[entry.line.points.length - 1].date;
    const levelName =
      entry.key === "fed"
        ? SOMA_PROJECTION_LINE_NAMES.fedLevel
        : SOMA_PROJECTION_LINE_NAMES.treasuryLevel;
    data.push({
      type: "scatter",
      mode: "lines",
      name: levelName,
      x: [first, last],
      y: [entry.line.terminalPct, entry.line.terminalPct],
      connectgaps: false,
      line: { color: entry.color, width: 1.5, dash: "dot" },
      hovertemplate: `${levelName}: %{y:.2f}%<extra></extra>`,
    });
  }
  // No range buttons: 1Y and 5Y back from 2056 is not a useful zoom.
  const layout = layoutFor("", DAY_FORMAT, {
    yaxis: yAxis("", ranges.yaxis, { ticksuffix: "%" }),
  });
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data,
    layout: { ...layout, xaxis, margin: { ...layout.margin, t: 16 } },
    config: CONFIG,
    fit,
  };
}

/**
 * US-509: the interest card's main chart: a year's interest in dollars,
 * the last 20 years as a solid line and the next 30 dashed, meeting at
 * the latest month. Dollars in $ trillions.
 */
export function treasuryInterestSpec(view: InterestCostView): PlotSpec {
  const T = 1e12;
  // US-513: one trace per published path, after the 3% dashed line.
  const sourced = (view.paths ?? []).filter((p) => p.key !== "3pct");
  const fit: FitTarget[] = [
    {
      axis: "yaxis",
      zero: false,
      rows: [
        ...view.history.map((p) => ({
          x: p.month,
          lo: p.dollars / T,
          hi: p.dollars / T,
        })),
        ...view.projection.map((p) => ({
          x: p.month,
          lo: p.dollars / T,
          hi: p.dollars / T,
        })),
        ...sourced.flatMap((path) =>
          path.projection.map((p) => ({
            x: p.month,
            lo: p.dollars / T,
            hi: p.dollars / T,
          }))
        ),
      ],
    },
  ];
  const ranges = withRanges(fit);
  // No range buttons: 1Y and 5Y back from 2056 is not a useful zoom.
  const layout = layoutFor("", MONTH_FORMAT, {
    yaxis: yAxis("", ranges.yaxis, {
      tickprefix: "$",
      ticksuffix: "T",
    }),
  });
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data: [
      {
        type: "scatter",
        mode: "lines",
        name: SOMA_INTEREST_LINE_NAMES.history,
        x: view.history.map((p) => p.month),
        y: view.history.map((p) => p.dollars / T),
        connectgaps: false,
        line: { color: SOMA_INTEREST_HISTORY_COLOR, width: 3 },
        hovertemplate: `${SOMA_INTEREST_LINE_NAMES.history}: $%{y:,.2f}T<extra></extra>`,
      },
      {
        type: "scatter",
        mode: "lines",
        name: SOMA_INTEREST_LINE_NAMES.projected,
        x: view.projection.map((p) => p.month),
        y: view.projection.map((p) => p.dollars / T),
        connectgaps: false,
        line: {
          color: SOMA_INTEREST_PROJECTED_COLOR,
          width: 2,
          dash: "dash",
        },
        hovertemplate: `${SOMA_INTEREST_LINE_NAMES.projected}: $%{y:,.2f}T<extra></extra>`,
      },
      ...sourced.map((path) => {
        const name = debtPathLabel(path);
        const style = SOMA_DEBT_PATH_STYLES[path.key as DebtPathKey];
        return {
          type: "scatter",
          mode: "lines",
          name,
          x: path.projection.map((p) => p.month),
          y: path.projection.map((p) => p.dollars / T),
          connectgaps: false,
          line: { color: style.color, width: 2, dash: style.dash },
          hovertemplate: `${name}: $%{y:,.2f}T<extra></extra>`,
        };
      }),
    ],
    layout: { ...layout, xaxis, margin: { ...layout.margin, t: 16 } },
    config: CONFIG,
    fit,
  };
}

/**
 * US-509: the interest card's small chart: the average yearly real GDP
 * growth needed to each year, 1 to 30, with the last four quarters'
 * real growth as a dotted level. The x-axis is years, not dates, so it
 * has its own layout with no range buttons.
 */
export function gdpNeededSpec(view: InterestCostView): PlotSpec {
  const needed = view.needed ?? [];
  // US-513: one trace per published path with a needed line, after the
  // 3% line and before the dotted level.
  const sourced = (view.paths ?? []).filter(
    (p) => p.key !== "3pct" && p.needed
  );
  const data: Record<string, unknown>[] = [
    {
      type: "scatter",
      mode: needed.length > 1 ? "lines" : "lines+markers",
      name: SOMA_INTEREST_LINE_NAMES.needed,
      x: needed.map((p) => p.years),
      y: needed.map((p) => p.pct),
      connectgaps: false,
      line: { color: SOMA_INTEREST_NEEDED_COLOR, width: 2 },
      marker: { color: SOMA_INTEREST_NEEDED_COLOR, size: 6 },
      hovertemplate: `${SOMA_GDP_KEY[0].name}, year %{x}: %{y:.1f}%<extra></extra>`,
    },
    ...sourced.map((path) => {
      const name = debtPathLabel(path);
      const style = SOMA_DEBT_PATH_STYLES[path.key as DebtPathKey];
      const points = path.needed ?? [];
      return {
        type: "scatter",
        mode: points.length > 1 ? "lines" : "lines+markers",
        name,
        x: points.map((p) => p.years),
        y: points.map((p) => p.pct),
        connectgaps: false,
        line: { color: style.color, width: 2, dash: style.dash },
        marker: { color: style.color, size: 6 },
        hovertemplate: `${name}, year %{x}: %{y:.1f}%<extra></extra>`,
      };
    }),
  ];
  if (view.gdp !== null) {
    data.push({
      type: "scatter",
      mode: "lines",
      name: SOMA_INTEREST_LINE_NAMES.gdp,
      x: [1, 30],
      y: [view.gdp.pct, view.gdp.pct],
      connectgaps: false,
      line: { color: SOMA_INTEREST_GDP_COLOR, width: 1.5, dash: "dot" },
      hovertemplate: `${SOMA_INTEREST_LINE_NAMES.gdp}: %{y:.1f}%<extra></extra>`,
    });
  }
  return {
    data,
    layout: {
      height: 320,
      margin: { l: 8, r: 8, t: 16, b: 8 },
      paper_bgcolor: "#ffffff",
      plot_bgcolor: "#ffffff",
      font: { family: MONO, size: 12, color: MUTED },
      showlegend: false,
      hovermode: "x unified",
      hoverlabel: { font: { family: MONO, size: 12, color: INK } },
      xaxis: axis("Years from now", {
        fixedrange: false,
        autorange: false,
        range: [1, 30],
        tickmode: "array",
        tickvals: [1, 5, 10, 15, 20, 25, 30],
      }),
      yaxis: yAxis("", null, { ticksuffix: "%" }),
    },
    config: CONFIG,
    fit: [],
  };
}

/** US-515: the new-money chart's key from the view's paths: the 3% line,
 * then each published path with a new-money line, in the view's order.
 * The same names, colours and dashes as the GDP chart's key. */
export function newMoneyKey(view: InterestCostView): ChartKeyEntry[] {
  const entries: ChartKeyEntry[] = [];
  for (const path of view.paths ?? []) {
    if (!path.newMoney) continue;
    if (path.key === "3pct") {
      entries.push(SOMA_GDP_KEY[0]);
    } else {
      entries.push({
        name: debtPathLabel(path),
        ...SOMA_DEBT_PATH_STYLES[path.key],
      });
    }
  }
  return entries;
}

/** US-515: a right-axis % tick, 3 significant figures: "4.24%", "0%". */
function newMoneyPctText(pct: number): string {
  return `${parseFloat(pct.toPrecision(3))}%`;
}

/**
 * US-515: the new-money chart's two axes, the only place the right
 * range is derived: the left ticks are nice numbers in $ trillions
 * from 0, and each right tick is its left value over M2 in %, so both
 * axes describe the same lines exactly. Null on the right when M2
 * could not be read. A maximum of 0 still gives a valid range. Both
 * sides spell out their ticktext: Plotly skips tickprefix/ticksuffix
 * on array ticks without one, so "$6T" would draw as "6".
 */
export function newMoneyAxes(
  maxDollars: number,
  m2Dollars: number | null
): {
  left: { range: [number, number]; tickvals: number[]; ticktext: string[] };
  right: {
    range: [number, number];
    tickvals: number[];
    ticktext: string[];
  } | null;
} {
  const maxT =
    maxDollars > 0 && Number.isFinite(maxDollars) ? maxDollars / 1e12 : 1;
  const raw = maxT / 4;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const top = Math.round(Math.ceil(maxT / step) * step * 1e12) / 1e12;
  const tickvals: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) {
    tickvals.push(Math.round(v * 1e12) / 1e12);
  }
  const left = {
    range: [0, top] as [number, number],
    tickvals,
    ticktext: tickvals.map((t) => `$${t}T`),
  };
  if (m2Dollars === null || !(m2Dollars > 0)) return { left, right: null };
  const asPct = (t: number) => ((t * 1e12) / m2Dollars) * 100;
  return {
    left,
    right: {
      range: [0, asPct(top)],
      tickvals: tickvals.map(asPct),
      ticktext: tickvals.map((t) => newMoneyPctText(asPct(t))),
    },
  };
}

/**
 * US-515: the interest card's new-money chart: the new money needed a
 * year per debt path, one trace per path on the same monthly dates as
 * the projected interest lines, in $ trillions on the left and % of
 * today's M2 on the right. Without M2 there is no right axis and the
 * hover shows dollars only. The ranges are fixed, so a zoom never
 * moves the axes apart.
 */
export function newMoneySpec(view: InterestCostView): PlotSpec {
  const T = 1e12;
  const lines = (view.paths ?? []).filter(
    (
      p
    ): p is DebtPathView & {
      newMoney: NonNullable<DebtPathView["newMoney"]>;
    } => p.newMoney !== null && p.newMoney !== undefined
  );
  const maxDollars = Math.max(
    0,
    ...lines.flatMap((p) => p.newMoney.map((point) => point.dollars))
  );
  // US-517: one shared test decides the right axis, the hover and
  // the table line, so they can never disagree about M2.
  const withM2 = hasNewMoneyM2(view);
  const axes = newMoneyAxes(
    maxDollars,
    withM2 && view.m2 ? view.m2.dollars : null
  );
  const data: Record<string, unknown>[] = lines.map((path) => {
    const name =
      path.key === "3pct" ? SOMA_GDP_KEY[0].name : debtPathLabel(path);
    const style =
      path.key === "3pct"
        ? {
            color: SOMA_INTEREST_NEEDED_COLOR,
            dash: undefined as undefined | string,
          }
        : SOMA_DEBT_PATH_STYLES[path.key as DebtPathKey];
    return {
      type: "scatter",
      mode: "lines",
      name,
      x: path.newMoney.map((p) => p.month),
      y: path.newMoney.map((p) => p.dollars / T),
      ...(withM2 ? { customdata: path.newMoney.map((p) => p.m2Pct) } : {}),
      connectgaps: false,
      line: {
        color: style.color,
        width: 2,
        ...(style.dash ? { dash: style.dash } : {}),
      },
      // The short name keeps the unified hover box narrow; the month
      // is the box's heading already, so it is not repeated here.
      hovertemplate: newMoneyHoverTemplate(path.name, withM2),
    };
  });
  if (withM2 && lines.length > 0) {
    // An invisible trace on y2 so Plotly draws the right axis.
    const months = lines[0].newMoney.map((p) => p.month);
    data.push({
      type: "scatter",
      mode: "lines",
      name: "",
      x: [months[0], months[months.length - 1]],
      y: [0, 0],
      yaxis: "y2",
      hoverinfo: "skip",
      showlegend: false,
      line: { color: "rgba(0,0,0,0)", width: 0 },
    });
  }
  // No range buttons: 1Y and 5Y back from 2056 is not a useful zoom.
  const layout = layoutFor("", MONTH_FORMAT, {
    yaxis: yAxis("$ trillions a year", axes.left.range, {
      tickvals: axes.left.tickvals,
      ticktext: axes.left.ticktext,
    }),
    ...(axes.right
      ? {
          yaxis2: yAxis(SOMA_NEW_MONEY_RIGHT_AXIS, axes.right.range, {
            overlaying: "y",
            side: "right",
            showgrid: false,
            tickvals: axes.right.tickvals,
            ticktext: axes.right.ticktext,
          }),
        }
      : {}),
  });
  const xaxis = { ...layout.xaxis };
  delete xaxis.rangeselector;
  return {
    data,
    layout: { ...layout, xaxis, margin: { ...layout.margin, t: 16 } },
    config: CONFIG,
    fit: [],
  };
}
