/**
 * US-421: the /free/etf/[ticker] requests, in one place. The loader
 * (src/lib/server/free-etf.ts) builds every request from here, and the
 * pages' code samples (src/lib/free/samples/etf-spy.ts, etf-tqqq.ts and
 * their .py twins) are tested against the same values, so sample and page
 * can't drift.
 *
 * Server and tests only, as src/lib/server/requests/soma.ts is.
 */
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import type { EtfFund } from "$lib/free/etf/funds";

/** The series the page reads, by SecurityMetricTypeProto name. */
export const ETF_METRICS = [
  "SHARES_OUTSTANDING",
  "NAV_PER_SHARE",
  "TOTAL_NET_ASSETS",
] as const;
export type EtfMetric = (typeof ETF_METRICS)[number];

/**
 * The fee chart's ratio series, read on its own after ETF_METRICS so a
 * failure here leaves the shares and flows charts as they are.
 */
export const ETF_RATIO_METRIC = "EXPENSE_RATIO";

/** One SecurityMetric history: `metric` from `from` to `to`, ISO dates,
 * both inclusive. */
export interface EtfHistoryRequest<M extends string = string> {
  metric: M;
  from: string;
  to: string;
}

/** The page's as-of date: today, UTC. Every series is read up to it. */
export function etfAsOf(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** The security search: the fund by its exchange ticker. */
export function etfSecuritySearch(fund: EtfFund): {
  identifierType: IdentifierTypeProto;
  value: string;
} {
  return {
    identifierType: IdentifierTypeProto.EXCH_TICKER,
    value: fund.ticker,
  };
}

/** Each ETF_METRICS series from the fund's launch to `asOf`. */
export function etfHistoryRequests(
  fund: EtfFund,
  asOf: string
): EtfHistoryRequest<EtfMetric>[] {
  return ETF_METRICS.map((metric) => ({
    metric,
    from: fund.searchFrom,
    to: asOf,
  }));
}

/**
 * The fee chart's two EXPENSE_RATIO reads: its history over the AUM range
 * (from `aumStart`, the first TOTAL_NET_ASSETS day, to `asOf`), and the
 * latest point on or before `aumStart`, the ratio in force on that day.
 */
export function etfRatioRequests(
  aumStart: string,
  asOf: string
): {
  history: EtfHistoryRequest;
  latestOnOrBefore: { metric: string; date: string };
} {
  return {
    history: { metric: ETF_RATIO_METRIC, from: aumStart, to: asOf },
    latestOnOrBefore: { metric: ETF_RATIO_METRIC, date: aumStart },
  };
}
