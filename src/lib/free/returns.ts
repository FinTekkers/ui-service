// US-374: /free/btc-vs-spy's second chart, a histogram of buy-to-today
// price returns. One reading per US business day in the page's selected
// range (US-379), preset or custom (US-382): the same window the chart
// rebases on (rangeWindow). Buy BTCUSD (or SPY) at that day's close, hold
// to the window's last close. Both
// assets share one set of log-spaced buckets, each ×√2 (half a doubling)
// wider than the last, so a −29% loss and a +41% gain are the same width.
// Pure functions only: they read the aligned rows US-373's server load
// already sends (alignBtcSpy), with no request.
import {
  BTC_TICKER,
  SPY_TICKER,
  rangeWindow,
  type AlignedClose,
  type DateWindow,
  type Section,
} from "./btcVsSpy";

/** Buckets per doubling of the price: 2, so each is ×√2 ≈ ×1.41 wide. */
export const BUCKETS_PER_DOUBLING = 2;

/** Each aligned day's buy-to-today return, as a fraction: 0.12 is +12%. */
export interface BuyToToday {
  /** The window's last shared close's date: every reading is held to it. */
  latest: string;
  dates: string[];
  btc: number[];
  spy: number[];
}

/**
 * One reading per aligned BTCUSD/SPY day (alignBtcSpy's output, oldest
 * first) in rangeWindow(points, w), the chart's window: the window's last
 * close ÷ that day's close − 1. The last day reads exactly 0 and counts.
 * Unavailable, with the chart's message, when the window is.
 */
export function buyToTodayReturns(
  points: AlignedClose[],
  w: DateWindow
): Section<BuyToToday> {
  const window = rangeWindow(points, w);
  if (!window.ok) return window;
  const days = window.data;
  const last = days[days.length - 1];
  return {
    ok: true,
    data: {
      latest: last.date,
      dates: days.map((p) => p.date),
      btc: days.map((p) => (p === last ? 0 : last.btc / p.btc - 1)),
      spy: days.map((p) => (p === last ? 0 : last.spy / p.spy - 1)),
    },
  };
}

/** Edge k of the shared bucket grid, as a return: (2^(1/2))^k − 1. */
export function edgeAt(k: number): number {
  return 2 ** (k / BUCKETS_PER_DOUBLING) - 1;
}

/** The grid index of a return: k with edgeAt(k) ≤ r < edgeAt(k + 1). */
function gridIndex(r: number): number {
  let k = Math.floor(Math.log2(1 + r) * BUCKETS_PER_DOUBLING);
  // Math.log2 can land a hair either side of an exact edge.
  while (edgeAt(k) > r) k--;
  while (edgeAt(k + 1) <= r) k++;
  return k;
}

/** Bucket edges, as returns, and the grid index of the first one. */
export interface Edges {
  first: number;
  edges: number[];
}

/**
 * The log-spaced edges covering every reading: from the edge at or below
 * the smallest to the one above the largest, with 0 always an edge so
 * losses get buckets of their own. Readings must be above −1 (a close
 * above 0); none gives the single bucket [0%, +41%).
 */
export function logEdges(readings: number[]): Edges {
  let lo = 0;
  let hi = 1;
  for (const r of readings) {
    const k = gridIndex(r);
    lo = Math.min(lo, k);
    hi = Math.max(hi, k + 1);
  }
  const edges: number[] = [];
  for (let k = lo; k <= hi; k++) edges.push(edgeAt(k));
  return { first: lo, edges };
}

/**
 * How many readings fall in each bucket [edges[i], edges[i + 1]): a
 * reading on an edge goes to the bucket above it. edges.length − 1 counts.
 * A reading outside the edges counts in the end bucket, so the counts
 * always sum to readings.length.
 */
export function bucketReturns(readings: number[], edges: number[]): number[] {
  const counts = new Array<number>(Math.max(edges.length - 1, 0)).fill(0);
  if (!counts.length) return counts;
  for (const r of readings) {
    // The last edge ≤ r, by binary search.
    let lo = 0;
    let hi = edges.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (edges[mid] <= r) lo = mid;
      else hi = mid - 1;
    }
    counts[Math.min(lo, counts.length - 1)]++;
  }
  return counts;
}

/** Both assets' counts on one shared set of edges. */
export interface ReturnHistogram extends Edges {
  btc: number[];
  spy: number[];
}

/** Buckets both assets' readings on the edges that cover them both. */
export function histogramBuckets(r: BuyToToday): ReturnHistogram {
  const { first, edges } = logEdges([...r.btc, ...r.spy]);
  return {
    first,
    edges,
    btc: bucketReturns(r.btc, edges),
    spy: bucketReturns(r.spy, edges),
  };
}

/** A summary panel: buy days down today, the median and the range. */
export interface ReturnSummary {
  count: number;
  /** Readings below 0: the latest day's 0 is not down. */
  down: number;
  median: number;
  min: number;
  max: number;
}

/** Null when there are no readings. */
export function returnSummary(readings: number[]): ReturnSummary | null {
  if (!readings.length) return null;
  const sorted = [...readings].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return {
    count: sorted.length,
    down: sorted.filter((r) => r < 0).length,
    median:
      sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2,
    min: sorted[0],
    max: sorted[sorted.length - 1],
  };
}

export const HISTOGRAM_TITLE = "If you had bought on any day: return to today";
export const HISTOGRAM_Y_TITLE = "Readings (business days)";
export const DOWN_TODAY = "Down today";

/** The card's intro, above the chart, naming the selected range by its
 * windowLabel: "3Y", or its dates for a custom range. */
export function histogramIntro(label: string): string {
  return `How often would a buyer be up or down today? Each bar counts the US business days in the selected range (${label}) whose buy-to-today return falls in that bucket, for ${SPY_TICKER} and ${BTC_TICKER} on the same buckets. Each bucket is ×1.41 wider than the last (half a doubling), so wide and narrow spreads both fit.`;
}

/** What one reading means. `latest` is the window's last aligned date, as
 * shown; `label` names the window, as in histogramIntro. */
export function histogramCaption(latest: string, label: string): string {
  return `One reading = buying at one US business day's close in the selected range (${label}) and holding to the latest close, ${latest}.`;
}
