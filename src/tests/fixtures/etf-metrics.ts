/**
 * US-421: stored SecurityMetric series for SPY and TQQQ, and the responses
 * a SecurityMetric transport answers with, shared by the loader's capture
 * test and the ETF samples' run test. Each fund has its own security UUID
 * (fixed, so recorded requests are stable), its three daily series, an
 * EXPENSE_RATIO history over the AUM range and the ratio in force on the
 * AUM start (the first TOTAL_NET_ASSETS day).
 */
import { Decimal } from "decimal.js";
import { SecurityMetricSeriesProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_metric_pb";
import {
  SearchSecurityMetricResponseProto,
  type SearchSecurityMetricRequestProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/security_metric/search_security_metric_request_pb";
import {
  GetLatestSecurityMetricResponseProto,
  type GetLatestSecurityMetricRequestProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/security_metric/get_latest_security_metric_request_pb";
import { SecurityMetricTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_metric_type_pb";
import {
  MetricPoint,
  pointToProto,
  toLocalDate,
} from "@fintekkers/ledger-models/node/wrappers/models/security/security_metric";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";

type Point = [string, string];

/** A LocalDateProto as an ISO date. */
function iso(d: LocalDateProto | undefined): string {
  if (!d) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
}

export interface EtfFixture {
  uuid: string;
  /** Points by SecurityMetricTypeProto name. */
  series: Record<string, Point[]>;
  /** EXPENSE_RATIO's latest point on or before the AUM start. */
  ratioOnStart: Point;
}

const DAYS = [
  "2026-11-27",
  "2026-11-30",
  "2026-12-01",
  "2026-12-16",
  "2026-12-17",
  "2026-12-18",
];

function fund(
  uuid: string,
  shares: number,
  nav: number,
  ratio: Point[],
  ratioOnStart: Point
): EtfFixture {
  const SHARES_OUTSTANDING = DAYS.map(
    (d, i): Point => [d, String(shares + i * 1_250_000)]
  );
  const NAV_PER_SHARE = DAYS.map((d, i): Point => [d, `${nav + i}.25`]);
  const TOTAL_NET_ASSETS = DAYS.map(
    (d, i): Point => [
      d,
      new Decimal(SHARES_OUTSTANDING[i][1])
        .times(NAV_PER_SHARE[i][1])
        .toString(),
    ]
  );
  return {
    uuid,
    series: {
      SHARES_OUTSTANDING,
      NAV_PER_SHARE,
      TOTAL_NET_ASSETS,
      EXPENSE_RATIO: ratio,
    },
    ratioOnStart,
  };
}

export const ETF_FIXTURES: Record<"spy" | "tqqq", EtfFixture> = {
  spy: fund(
    "4f1c2a7e-0b5d-4e3a-9c61-5a8d2e7b3f10",
    1_000_000_000,
    680,
    [["2026-12-01", "0.0945"]],
    ["2025-06-02", "0.0945"]
  ),
  tqqq: fund(
    "9a3e5b1c-7d2f-4c8a-b6e4-1f0d3c5a7e92",
    300_000_000,
    104,
    [],
    ["2024-03-01", "0.84"]
  ),
};

function metricName(metric: number): string {
  const entry = Object.entries(SecurityMetricTypeProto).find(
    ([, v]) => v === metric
  );
  return entry ? entry[0] : String(metric);
}

function fixtureOf(uuidProto: unknown): EtfFixture | undefined {
  const id = UUID.fromUUIDProto(uuidProto as never)?.toString();
  return Object.values(ETF_FIXTURES).find((f) => f.uuid === id);
}

function seriesProto(
  uuidProto: unknown,
  metric: number,
  points: Point[]
): SecurityMetricSeriesProto {
  return new SecurityMetricSeriesProto()
    .setSecurityId(uuidProto as never)
    .setMetric(metric)
    .setPointsList(
      points.map(([d, v]) =>
        pointToProto(new MetricPoint(toLocalDate(d), new Decimal(v)))
      )
    );
}

/** The stored points a Search for `request` returns: the fund's series
 * for the metric, from its start date to its end date. */
export function searchPoints(
  request: SearchSecurityMetricRequestProto
): Point[] {
  const metric = request.getMetricsList()[0];
  const from = iso(request.getStartDate());
  const to = iso(request.getEndDate());
  const points = fixtureOf(request.getSecurityId())?.series[metricName(metric)];
  return (points ?? []).filter(([d]) => d >= from && d <= to);
}

/** Search's answer: one message holding the points. */
export function searchResponse(
  request: SearchSecurityMetricRequestProto
): SearchSecurityMetricResponseProto[] {
  return [
    new SearchSecurityMetricResponseProto().setSeries(
      seriesProto(
        request.getSecurityId(),
        request.getMetricsList()[0],
        searchPoints(request)
      )
    ),
  ];
}

/** GetLatest's answer: the fund's EXPENSE_RATIO in force on the AUM start
 * when it is dated on or before the request's date. */
export function latestResponse(
  request: GetLatestSecurityMetricRequestProto
): GetLatestSecurityMetricResponseProto {
  const on = iso(request.getDate());
  const metric = request.getMetricsList()[0];
  return new GetLatestSecurityMetricResponseProto().setSeriesList(
    request.getSecurityIdsList().map((id) => {
      const point = fixtureOf(id)?.ratioOnStart;
      return seriesProto(
        id,
        metric,
        point && metricName(metric) === "EXPENSE_RATIO" && point[0] <= on
          ? [point]
          : []
      );
    })
  );
}
