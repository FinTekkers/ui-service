/**
 * US-341: /free/sigma-moves's server load. Each fund in SIGMA_TICKERS: its
 * daily series and each day's return in standard deviations of the
 * previous 100 ($lib/free/sigma). The browser gets [date, σ] pairs, not
 * the series.
 * US-396: the series come from Security.GetPriceSeries
 * ($lib/server/price-series), one read per fund through the broker with
 * the server-held homepage key (FT_HOMEPAGE_API_KEY), never a visitor's.
 * Each read carries both bases; each fund has its σ series per basis.
 * US-360: one series per SigmaMethod, EWMA and the 100-day window, both
 * from the same returns; the page only picks one.
 *
 * Nothing here throws, and each fund fails on its own: an unset key, a
 * failed read, a fund with no series, or too little history makes that
 * fund (or, for history, that basis) unavailable with the reason. Nothing
 * is filled or defaulted. A method with no points makes only that method
 * unavailable.
 */
import {
  SIGMA_TICKERS,
  SIGMA_WINDOW,
  dailyReturns,
  ewmaSigmaSeries,
  sigmaSeries,
  type Close,
  type SigmaPoint,
  type SigmaFund,
  type SigmaPageData,
  type SigmaTicker,
  type Section,
} from "$lib/free/sigma";
import type { ByBasis } from "$lib/free/basis";
import {
  fetchPriceSeries,
  type FetchPriceSeries,
} from "$lib/server/price-series";

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 4 dp is far below the 2 the page shows; never -0. */
function round(sigma: number): number {
  return Math.round(sigma * 1e4) / 1e4 || 0;
}

type SigmaSection = Section<[string, number][]>;
type MethodSections = SigmaFund["series"]["price"];

/** Both methods' σ series from one basis's closes. */
function sections(ticker: string, closes: Close[]): MethodSections {
  const failed = (message: string): SigmaSection => ({
    ok: false,
    message: `Unavailable: ${message}`,
  });
  if (!closes.length) {
    const none = failed(`no closes are stored for ${ticker}.`);
    return { ewma: none, "100d": none };
  }
  const returns = dailyReturns(closes);
  if (returns.length <= SIGMA_WINDOW) {
    const few = failed(
      `${ticker} has ${returns.length} daily returns stored; ${
        SIGMA_WINDOW + 1
      } are needed.`
    );
    return { ewma: few, "100d": few };
  }
  const section = (points: SigmaPoint[]): SigmaSection =>
    points.length
      ? { ok: true, data: points.map((p) => [p.date, round(p.sigma)]) }
      : failed(
          `${ticker}'s stored closes never vary over ${SIGMA_WINDOW} days.`
        );
  return {
    ewma: section(ewmaSigmaSeries(returns)),
    "100d": section(sigmaSeries(returns)),
  };
}

async function loadFund(
  { ticker, name }: SigmaTicker,
  apiKey: string | undefined,
  fetchSeries: FetchPriceSeries
): Promise<SigmaFund> {
  /** Both bases and methods unavailable for the same reason. */
  const unavailable = (message: string): SigmaFund => {
    const failed: SigmaSection = {
      ok: false,
      message: `Unavailable: ${message}`,
    };
    const methods = { ewma: failed, "100d": failed };
    return { ticker, name, series: { price: methods, total: methods } };
  };
  if (!apiKey) {
    return unavailable("price data is not configured on this server.");
  }
  let series: ByBasis<Close[]>;
  try {
    series = await fetchSeries(ticker, apiKey);
  } catch (e) {
    return unavailable(
      `the price service could not be read (${errorText(e)}).`
    );
  }
  return {
    ticker,
    name,
    series: {
      price: sections(ticker, series.price),
      total: sections(ticker, series.total),
    },
  };
}

export async function loadFreeSigma(
  apiKey: string | undefined,
  fetchSeries: FetchPriceSeries = fetchPriceSeries
): Promise<SigmaPageData> {
  return {
    funds: await Promise.all(
      SIGMA_TICKERS.map((t) => loadFund(t, apiKey, fetchSeries))
    ),
  };
}
