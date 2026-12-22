/**
 * US-421: the /free/etf pages' TypeScript samples
 * (src/lib/free/samples/etf-spy.ts and etf-tqqq.ts), run on the ETF
 * fixtures. The real ledger-models SecurityMetricService builds each
 * request; a capturing transport (its fetcher) records and answers them.
 * SecurityService is mocked to record the security search.
 *
 * Each sample must send the requests src/lib/server/requests/etf.ts
 * describes (the same ones the loader sends, recorded through the loader's
 * broker client), with the key from $FINTEKKERS_API_KEY, return the metric
 * points those requests answered and print only `METRIC date value` lines:
 * it stops before the flows, fees and AUM maths.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // The sample's calls.
  searchSecurity: vi.fn(),
  securityKeys: [] as unknown[],
  metricKeys: [] as unknown[],
  sampleSearch: vi.fn(),
  sampleLatest: vi.fn(),
  // The loader's calls.
  lookup: vi.fn(),
  connection: vi.fn(),
  loaderSearch: vi.fn(),
  loaderLatest: vi.fn(),
}));

vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  () => ({
    SecurityService: class {
      constructor(apiKey?: string) {
        mocks.securityKeys.push(apiKey);
      }
      searchSecurity = mocks.searchSecurity;
    },
  })
);
// The real service, with a capturing transport when the caller brings no
// fetcher of its own (the sample). The loader brings its broker fetcher,
// which keeps going to the mocked broker client below.
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-metric-service/SecurityMetricService",
  async (importOriginal) => {
    const original: any = await importOriginal();
    class SecurityMetricService extends original.SecurityMetricService {
      constructor(options: any = {}) {
        if (options.fetcher) {
          super(options);
          return;
        }
        mocks.metricKeys.push(options.apiKey);
        super({
          ...options,
          fetcher: {
            search: (request: any) => mocks.sampleSearch(request),
            getLatest: (request: any) => mocks.sampleLatest(request),
            createOrUpdate: () => Promise.reject(new Error("read-only test")),
          },
        });
      }
    }
    return { ...original, SecurityMetricService };
  }
);
vi.mock("$lib/security", () => ({
  FetchSecurityProtoByIdentifier: mocks.lookup,
}));
vi.mock("$lib/grpc-auth", () => ({ getServiceConnection: mocks.connection }));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-metric-service/security_metric_service_grpc_pb",
  async () => {
    const { EventEmitter } = await import("events");
    class SecurityMetricClient {
      getLatest(request: any, callback: (err: unknown, res?: any) => void) {
        Promise.resolve(mocks.loaderLatest(request)).then(
          (response) => callback(null, response),
          (err) => callback(err)
        );
      }
      search(request: any) {
        const stream = new EventEmitter();
        Promise.resolve(mocks.loaderSearch(request)).then(
          (chunks: unknown[]) => {
            for (const chunk of chunks) stream.emit("data", chunk);
            stream.emit("end");
          },
          (err) => stream.emit("error", err)
        );
        return stream;
      }
      close() {}
    }
    return { SecurityMetricClient };
  }
);

import type { SearchSecurityMetricRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security_metric/search_security_metric_request_pb";
import { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { SecurityMetricTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_metric_type_pb";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { findEtf, type EtfFund } from "$lib/free/etf/funds";
import { loadFreeEtf } from "$lib/server/free-etf";
import {
  ETF_METRICS,
  ETF_RATIO_METRIC,
  etfHistoryRequests,
  etfRatioRequests,
  etfSecuritySearch,
} from "$lib/server/requests/etf";
import {
  captureRequests,
  fixClock,
  plainRequest,
  type CapturedCall,
} from "./helpers/captureRequests";
import {
  ETF_FIXTURES,
  latestResponse,
  searchPoints,
  searchResponse,
} from "./fixtures/etf-metrics";

const { FieldProto } = field_pkg;

const SAMPLE_KEY = "test";
const LOADER_KEY = "sentinel-homepage-key-421";
// The as-of date both the loader and the samples read up to: today, UTC.
const AS_OF = "2026-12-19";
const NOW = new Date(`${AS_OF}T15:00:00Z`);
// Each run re-imports the sample and ledger-models, which can pass
// Vitest's 5 s default on a loaded host.
const RUN_TIMEOUT_MS = 30_000;
const LINE = new RegExp(
  `^(${[...ETF_METRICS, ETF_RATIO_METRIC].join(
    "|"
  )}) \\d{4}-\\d{2}-\\d{2} -?\\d+(\\.\\d+)?$`
);

function metricName(metric: number): string {
  const entry = Object.entries(SecurityMetricTypeProto).find(
    ([, v]) => v === metric
  );
  return entry ? entry[0] : String(metric);
}

/** A captured request's metric and dates, as the request module names them. */
function described(call: CapturedCall) {
  const r = call.request as any;
  const iso = (d: any) =>
    `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(
      2,
      "0"
    )}`;
  return r.startDate
    ? {
        metric: metricName(r.metricsList[0]),
        from: iso(r.startDate),
        to: iso(r.endDate),
      }
    : { metric: metricName(r.metricsList[0]), date: iso(r.date) };
}

/** The loader's SecurityMetric requests and page data at NOW. */
async function loaderRun(slug: "spy" | "tqqq") {
  const fixture = ETF_FIXTURES[slug];
  mocks.lookup.mockResolvedValue(
    new SecurityProto().setUuid(
      new UUID(UUID.fromString(fixture.uuid)).toUUIDProto()
    )
  );
  const histories = captureRequests(mocks.loaderSearch, searchResponse);
  const latest = captureRequests(mocks.loaderLatest, latestResponse);
  const page = await loadFreeEtf(slug, LOADER_KEY, NOW);
  return { page, histories, latest };
}

/** The sample as a fresh module, so its top-level calls run again. */
async function runSample(slug: "spy" | "tqqq") {
  vi.resetModules();
  return slug === "spy"
    ? import("$lib/free/samples/etf-spy")
    : import("$lib/free/samples/etf-tqqq");
}

const saved = process.env.FINTEKKERS_API_KEY;
let restoreClock = () => undefined as void;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.connection.mockImplementation(() => ({
    url: "broker.test:80",
    credentials: {},
    interceptors: [],
    clientOptions: {},
  }));
  delete process.env.FINTEKKERS_API_KEY;
});

afterEach(() => {
  restoreClock();
  vi.restoreAllMocks();
  for (const mock of [
    mocks.searchSecurity,
    mocks.sampleSearch,
    mocks.sampleLatest,
    mocks.lookup,
    mocks.connection,
    mocks.loaderSearch,
    mocks.loaderLatest,
  ]) {
    mock.mockReset();
  }
  mocks.securityKeys.length = 0;
  mocks.metricKeys.length = 0;
  if (saved === undefined) delete process.env.FINTEKKERS_API_KEY;
  else process.env.FINTEKKERS_API_KEY = saved;
});

describe.each(["spy", "tqqq"] as const)(
  "/free/etf/%s TypeScript sample, run (samples/etf-<slug>.ts)",
  (slug) => {
    const fund = findEtf(slug) as EtfFund;
    const fixture = ETF_FIXTURES[slug];

    test(
      "sends the request module's (and the loader's) requests with $FINTEKKERS_API_KEY and returns their metric points",
      async () => {
        const loader = await loaderRun(slug);

        process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
        const filters: unknown[] = [];
        mocks.searchSecurity.mockImplementation(
          async (_asOf: unknown, filter: PositionFilter) => {
            filters.push(plainRequest(filter));
            return [
              Security.create(
                new SecurityProto().setUuid(
                  new UUID(UUID.fromString(fixture.uuid)).toUUIDProto()
                )
              ),
            ];
          }
        );
        const histories = captureRequests(mocks.sampleSearch, searchResponse);
        const latest = captureRequests(mocks.sampleLatest, latestResponse);
        const lines: string[] = [];
        vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
          lines.push(args.join(" "));
        });

        const sample = await runSample(slug);

        // The key from $FINTEKKERS_API_KEY, for both services.
        expect(mocks.securityKeys).toEqual([SAMPLE_KEY]);
        expect(mocks.metricKeys).toEqual([SAMPLE_KEY]);

        // The security search: the fund by its exchange ticker.
        const search = etfSecuritySearch(fund);
        const expectedFilter = plainRequest(
          new PositionFilter().addObjectFilter(
            FieldProto.IDENTIFIER,
            new Identifier(
              new IdentifierProto()
                .setIdentifierType(search.identifierType)
                .setIdentifierValue(search.value)
            )
          )
        );
        expect(filters).toEqual([expectedFilter]);

        // The request module's histories and EXPENSE_RATIO reads, in order,
        // the ratio's start being the first TOTAL_NET_ASSETS day...
        const aumStart = fixture.series.TOTAL_NET_ASSETS[0][0];
        const ratio = etfRatioRequests(aumStart, AS_OF);
        expect(histories.map(described)).toEqual([
          ...etfHistoryRequests(fund, AS_OF),
          ratio.history,
        ]);
        expect(latest.map(described)).toEqual([ratio.latestOnOrBefore]);
        // ...which are exactly the loader's requests.
        expect(histories.map((call) => call.request)).toEqual(
          loader.histories.map((call) => call.request)
        );
        expect(latest.map((call) => call.request)).toEqual(
          loader.latest.map((call) => call.request)
        );

        // The points those requests answered, by metric.
        for (const call of histories) {
          const { metric } = described(call);
          const answered = searchPoints(
            mocks.sampleSearch.mock.calls[
              histories.indexOf(call)
            ][0] as SearchSecurityMetricRequestProto
          );
          const returned =
            metric === ETF_RATIO_METRIC
              ? sample.points[metric].filter(([d]) => d >= aumStart)
              : sample.points[metric];
          expect(returned, metric).toEqual(answered);
        }
        // The ratio in force on the AUM start comes first.
        expect(sample.points[ETF_RATIO_METRIC][0]).toEqual(
          fixture.ratioOnStart
        );
        // The share counts are the ones the loader received.
        expect(loader.page.shares.ok).toBe(true);
        if (loader.page.shares.ok) {
          expect(sample.points.SHARES_OUTSTANDING).toEqual(
            loader.page.shares.data
          );
        }

        // Every printed line is a metric point, and every point is printed.
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(line).toMatch(LINE);
        const printed = Object.entries(sample.points).flatMap(([m, points]) =>
          points.map(([d, v]) => `${m} ${d} ${v}`)
        );
        expect(lines).toEqual(printed);
      },
      RUN_TIMEOUT_MS
    );

    test(
      "with $FINTEKKERS_API_KEY unset, stops before any call",
      async () => {
        await expect(runSample(slug)).rejects.toThrow("FINTEKKERS_API_KEY");
        expect(mocks.searchSecurity).not.toHaveBeenCalled();
        expect(mocks.sampleSearch).not.toHaveBeenCalled();
      },
      RUN_TIMEOUT_MS
    );
  }
);

describe.each(["spy", "tqqq"])(
  "/free/etf/%s TypeScript sample, text",
  (slug) => {
    const source = readFileSync(
      path.resolve(`src/lib/free/samples/etf-${slug}.ts`),
      "utf8"
    );
    // Code only: comments and string literals dropped.
    const code = source
      .replace(/\/\/.*$/gm, "")
      .replace(/'[^'\n]*'/g, "''")
      .replace(/`[^`]*`/g, "``");

    test("makes no write call and stops before the flows, fees and AUM maths", () => {
      expect(code).not.toMatch(/\.(record|createOrUpdate)\(/);
      expect(source).not.toMatch(/flow|fee|revenue|365|decimal\.js/i);
      expect(code).not.toMatch(
        /\.(times|mul|div|dividedBy|plus|minus|sub|add)\(/
      );
      // No arithmetic on the values: no * / + - between operands.
      expect(code).not.toMatch(/\w\s*[*/+]\s*\w|\w\s+-\s+\w/);
    });
  }
);
