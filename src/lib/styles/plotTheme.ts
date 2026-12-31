// US-521: one shared Plotly look for Free and Pro. Plotly layouts can't
// read CSS variables, so the ft-theme tokens live here as literals —
// imported by src/lib/free/charts.ts (Free pages) and by the signed-in
// chart pages (prices, cpi_index, curves, treasury_curve), so the two
// never drift. Values are unchanged from charts.ts, so /free output is
// identical; Free's vitest snapshots prove it.
export const PLOT_INK = "#0d1b2a";
export const PLOT_MUTED = "#4a5565";
export const PLOT_LINE = "#dde1e7";
export const PLOT_GRID = "#eef0f3";
export const PLOT_MONO = '"IBM Plex Mono", monospace';
export const PLOT_PAPER = "#ffffff";

/** Free's range-selector buttons: ink text on #f0f2f5, white when active. */
export const PLOT_RANGE_BG = "#f0f2f5";
export const PLOT_RANGE_ACTIVE = "#ffffff";

/**
 * US-521: the Pro range-selector's selected button. Free's white reads as
 * *un*selected next to the grey rest on the Pro charts, so Pro tints the
 * selected one pale blue; ink text on it still reads past 4.5:1. Free keeps
 * PLOT_RANGE_ACTIVE and renders as before.
 */
export const PRO_RANGE_ACTIVE = "#e8eefc";

/** The Pro chart palette: light card, blue line, ink alt, gain/loss. */
export const PRO_PLOT: {
  paper: string;
  plot: string;
  font: string;
  grid: string;
  axis: string;
  line: string;
  lineAlt: string;
  gain: string;
  loss: string;
} = {
  paper: PLOT_PAPER,
  plot: PLOT_PAPER,
  font: PLOT_MUTED,
  grid: PLOT_GRID,
  axis: PLOT_LINE,
  line: "#1d4ed8",
  lineAlt: PLOT_INK,
  gain: "#15803d",
  loss: "#b42318",
};

/**
 * The light base every Pro chart starts from: white card, Plex Mono muted
 * font. The page's own layout spreads after it, so its values win.
 */
export function proPlotLayout<T extends Record<string, any>>(
  layout: T
): Record<string, any> {
  return {
    paper_bgcolor: PRO_PLOT.paper,
    plot_bgcolor: PRO_PLOT.plot,
    font: { family: PLOT_MONO, size: 11, color: PRO_PLOT.font },
    ...layout,
  };
}

/** Free's range-selector styling for the Pro chart pages, except the selected button (PRO_RANGE_ACTIVE). */
export const PRO_RANGE_SELECTOR = {
  bgcolor: PLOT_RANGE_BG,
  activecolor: PRO_RANGE_ACTIVE,
  bordercolor: PLOT_LINE,
  borderwidth: 1,
  font: { family: PLOT_MONO, size: 12, color: PLOT_INK },
};
