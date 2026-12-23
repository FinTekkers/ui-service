/**
 * US-458: hand-worked closes for /free/ant-vs-big-tech's tests. Each name
 * moves by the same size every day, alternating up and down, so its
 * average daily move is that size: ANT 4.5%, the ten 25% in all (an
 * average of 2.5%), SPY 1.2%.
 */
import {
  buildPage,
  parseRange,
  resolveWindow,
  type BuildInput,
  type Close,
  type TodaysPrices,
} from "$lib/free/antVsBigTech";

/** Every Monday–Friday from `from` to `to`, inclusive. */
export function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  for (; d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.getUTCDay();
    if (day !== 0 && day !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** A close on each day: 100, then up `move`, down `move`, up… */
export function alternating(days: string[], move: number): Close[] {
  let close = 100;
  return days.map((date, i) => {
    if (i > 0) close *= 1 + (i % 2 ? move : -move);
    return { date, close };
  });
}

export const MOVES: Record<string, number> = {
  ANT: 0.045,
  AAPL: 0.01,
  GOOGL: 0.02,
  MSFT: 0.03,
  NVDA: 0.04,
  AMZN: 0.014,
  SPCX: 0.026,
  AVGO: 0.036,
  META: 0.022,
  TSLA: 0.018,
  MU: 0.034,
  SPY: 0.012,
};

/** The sort MOVES gives, largest first. */
export const SORTED = [
  "ANT",
  "NVDA",
  "AVGO",
  "MU",
  "MSFT",
  "SPCX",
  "META",
  "GOOGL",
  "TSLA",
  "AMZN",
  "SPY",
  "AAPL",
];

export function fixtureCloses(
  days: string[],
  moves: Record<string, number> = MOVES
): Record<string, Close[]> {
  return Object.fromEntries(
    Object.entries(moves).map(([t, m]) => [t, alternating(days, m)])
  );
}

/** SPY's dates for the tests: 1 Dec to Tue 22 Dec 2026. */
export const DEC_DAYS = weekdays("2026-12-01", "2026-12-22");

/** buildPage's input over `days` (the last one SPY's latest close). */
export function inputFor(
  range: string,
  closes: Record<string, Close[] | null>,
  days: string[] = DEC_DAYS,
  today: TodaysPrices | null = null
): BuildInput {
  const tf = parseRange(range);
  const all = today ? [...days, today.date] : days;
  const window = resolveWindow(all, tf);
  if (!window) throw new Error(`no window for ${range}`);
  return {
    tf,
    days: all,
    window,
    latestClose: days[days.length - 1],
    closes,
    today,
  };
}

export function pageFor(
  range: string,
  closes: Record<string, Close[] | null>,
  days: string[] = DEC_DAYS,
  today: TodaysPrices | null = null
) {
  return buildPage(inputFor(range, closes, days, today));
}
