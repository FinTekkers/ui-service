// US-374: /free/btc-vs-spy's second chart, a histogram of buy-to-today
// price returns. One reading per US business day in the 10 years before
// the latest shared close: buy BTCUSD (or SPY) at that day's close, hold to
// the latest close. Both assets share one set of log-spaced buckets, each
// ×√2 (half a doubling) wider than the last, so a −29% loss and a +41% gain
// are the same width. Pure functions only: they read the aligned rows
// US-373's server load already sends (alignBtcSpy), with no request.
import {
  BTC_TICKER,
  SPY_TICKER,
  windowStart,
  type AlignedClose,
  type BtcVsSpyRange,
} from "./btcVsSpy";

/** How far back a reading's buy day may be, from the latest close. */
export const RETURN_WINDOW: BtcVsSpyRange = "10Y";
export const RETURN_WINDOW_YEARS = 10;

/** Buckets per doubling of the price: 2, so each is ×√2 ≈ ×1.41 wide. */
export const BUCKETS_PER_DOUBLING = 2;

/** Each aligned day's buy-to-today return, as a fraction: 0.12 is +12%. */
export interface BuyToToday {
  /** The latest shared close's date: every reading is held to it. */
  latest: string;
  dates: string[];
  btc: number[];
  spy: number[];
}

/**
 * One reading per aligned BTCUSD/SPY day (alignBtcSpy's output, oldest
 * first) on or after `latest` minus RETURN_WINDOW_YEARS calendar years,
 * that day included: latest close ÷ that day's close − 1. The latest day
 * reads exactly 0 and counts. No aligned day gives no readings.
 */
export function buyToTodayReturns(points: AlignedClose[]): BuyToToday {
  if (!points.length) return { latest: "", dates: [], btc: [], spy: [] };
  const last = points[points.length - 1];
  const start = windowStart(last.date, RETURN_WINDOW);
  const window = points.filter((p) => p.date >= start);
  return {
    latest: last.date,
    dates: window.map((p) => p.date),
    btc: window.map((p) => (p === last ? 0 : last.btc / p.btc - 1)),
    spy: window.map((p) => (p === last ? 0 : last.spy / p.spy - 1)),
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

/** The card's intro, above the chart. */
export const HISTOGRAM_INTRO = `How often would a buyer be up or down today? Each bar counts the US business days in the last ${RETURN_WINDOW_YEARS} years whose buy-to-today return falls in that bucket, for ${SPY_TICKER} and ${BTC_TICKER} on the same buckets. Each bucket is ×1.41 wider than the last (half a doubling), so wide and narrow spreads both fit.`;

/** What one reading means. `latest` is the aligned latest date, as shown. */
export function histogramCaption(latest: string): string {
  return `One reading = buying at one US business day's close and holding to the latest close, ${latest}.`;
}
