/**
 * US-424: /free/corporate-bond/crwv-2030's TypeScript sample
 * (src/lib/free/samples/crwv.ts), run with the ledger-models SecurityService
 * and ValuationService (LM-636) mocked, a fixed clock and the CRWV fixtures,
 * next to the page's loader on the same fixtures.
 * - Its literals equal src/lib/free/requests/crwv.ts's values.
 * - It sends exactly the loader's default requests (recorded in
 *   fixtures/crwv/loader-requests.json): the ISIN search, the main
 *   valuation, DV01 and the 21 sweep calls, and no other call.
 * - It returns the service outputs the loader receives, each from its own
 *   call: the fake answers every call with different values.
 * - The key comes from $FINTEKKERS_API_KEY only, and never reaches its
 *   output; with none it stops before building a client.
 * - It makes read-only calls only, through the wrappers, never gRPC itself.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  // The sample's wrappers.
  searchSecurity: vi.fn(),
  runValuation: vi.fn(),
  constructed: [] as string[],
  // The loader's gRPC clients.
  clientSearch: vi.fn(),
  clientRunValuation: vi.fn(),
}));

vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  () => ({
    SecurityService: class {
      constructor(apiKey?: string) {
        mocks.constructed.push(`security:${apiKey}`);
      }
      searchSecurity = mocks.searchSecurity;
    },
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/valuation-service/ValuationService",
  () => ({
    ValuationService: class {
      constructor(apiKey?: string) {
        mocks.constructed.push(`valuation:${apiKey}`);
      }
      runValuation = mocks.runValuation;
    },
  })
);
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({
    url: "localhost:0",
    credentials: {},
    interceptors: [],
    clientOptions: {},
  }),
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: vi.fn().mockImplementation(() => ({
      search: mocks.clientSearch,
    })),
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: vi.fn().mockImplementation(() => ({
      runValuation: mocks.clientRunValuation,
    })),
  })
);

import type { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import type { ValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js";
import type { ValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js";
import type { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { fromDecimalProto } from "$lib/decimal";
import {
  CALC_FACE,
  CALC_MEASURE_NAMES,
  CRWV_ISIN,
  CRWV_SETTLEMENT,
  DEFAULT_CLEAN_PRICE,
  DV01_FACE,
  DV01_MEASURE_NAMES,
  SWEEP_MEASURE_NAMES,
  SWEEP_PRICES,
  defaultTradeDate,
} from "$lib/free/requests/crwv";
import {
  crwvSecurity,
  requestKey,
  searchResponse,
  valuationResponse,
} from "./fixtures/crwv/responses";
import { fixClock, plainRequest } from "./helpers/captureRequests";

const { MeasureProto } = measure_pkg;

const SAMPLE = path.resolve("src/lib/free/samples/crwv.ts");
const FIXTURE = path.resolve("src/tests/fixtures/crwv/loader-requests.json");
// The clock the fixture was recorded at.
const NOW = new Date("2026-11-28T15:00:00Z");
const SAMPLE_KEY = "sk-test-SENTINEL-424";
const OTHER_KEY = "sentinel-api-key-env-424";
// Each run re-imports the sample and ledger-models, which can pass Vitest's
// 5 s default on a loaded host.
const RUN_TIMEOUT_MS = 30_000;

type Results = {
  security: unknown;
  valuation: ValuationResponseProto;
  dv01: ValuationResponseProto;
  sweep: ValuationResponseProto[];
};

/** Requests in a fixed order, as the capture test sorts them. */
function sorted(requests: unknown[]): unknown[] {
  const key = (r: unknown) => JSON.stringify(r);
  return [...requests].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** The sample's calls, as the loader's search and valuation requests. */
interface Recorded {
  search: unknown[];
  valuation: unknown[];
}

/** Makes the sample's wrappers answer from the fixtures and record. */
function fakeWrappers(failAt?: string): Recorded {
  const recorded: Recorded = { search: [], valuation: [] };
  mocks.searchSecurity.mockImplementation(
    async (asOf: LocalTimestampProto, filter: PositionFilter) => {
      recorded.search.push({
        asOf: plainRequest(asOf),
        searchSecurityInput: plainRequest(filter.toProto()),
      });
      return [Security.create(crwvSecurity())];
    }
  );
  mocks.runValuation.mockImplementation(
    async (request: ValuationRequestProto) => {
      recorded.valuation.push(plainRequest(request));
      if (failAt && requestKey(request) === failAt) {
        throw new Error("14 UNAVAILABLE: No connection established");
      }
      return valuationResponse(request);
    }
  );
  return recorded;
}

/** The sample as a fresh module, so its top-level calls run again. */
async function runSample(): Promise<typeof import("$lib/free/samples/crwv")> {
  vi.resetModules();
  return import("$lib/free/samples/crwv");
}

/** A cold loader run on the fixtures: what it received, by request. */
async function runLoader() {
  vi.resetModules();
  const { fetchFreeCorporateBond } = await import(
    "$lib/server/free-corporate-bond"
  );
  const received = new Map<string, ValuationResponseProto>();
  mocks.clientSearch.mockImplementation(() => {
    const stream = new EventEmitter();
    setTimeout(() => {
      stream.emit("data", searchResponse());
      stream.emit("end");
    });
    return stream;
  });
  mocks.clientRunValuation.mockImplementation(
    (request: ValuationRequestProto, ...rest: unknown[]) => {
      const response = valuationResponse(request);
      received.set(requestKey(request), response);
      (rest[rest.length - 1] as (e: null, r: unknown) => void)(null, response);
    }
  );
  const data = await fetchFreeCorporateBond(
    "sentinel-homepage-key-424",
    new URLSearchParams(),
    NOW
  );
  return { data, received };
}

/** The requestKey of a call the module describes. */
function keyOf(
  names: readonly (keyof typeof MeasureProto)[],
  price: string,
  face: string
): string {
  return `${names.map((n) => MeasureProto[n]).join(",")}@${price}x${face}`;
}

/** What the loader received, laid out as the sample's results. */
function loaderResults(received: Map<string, ValuationResponseProto>) {
  const at = (key: string) => {
    const response = received.get(key);
    expect(response, key).toBeDefined();
    return response;
  };
  return {
    valuation: at(keyOf(CALC_MEASURE_NAMES, DEFAULT_CLEAN_PRICE, CALC_FACE)),
    dv01: at(keyOf(DV01_MEASURE_NAMES, DEFAULT_CLEAN_PRICE, DV01_FACE)),
    sweep: SWEEP_PRICES.map((p) =>
      at(keyOf(SWEEP_MEASURE_NAMES, p, CALC_FACE))
    ),
  };
}

function measureValue(
  response: ValuationResponseProto,
  measure: number
): string | undefined {
  const entry = response
    .getMeasureResultsList()
    .find((e) => e.getMeasure() === measure);
  return fromDecimalProto(entry?.getMeasureDecimalValue());
}

const saved = { ...process.env };
let restoreClock = () => undefined as void;
let output: string[] = [];

beforeEach(() => {
  restoreClock = fixClock(NOW);
  for (const fn of Object.values(mocks))
    if (vi.isMockFunction(fn)) fn.mockReset();
  mocks.constructed.length = 0;
  output = [];
  const capture = (...args: unknown[]) => {
    output.push(args.map(String).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  delete process.env.API_KEY;
  delete process.env.FINTEKKERS_API_KEY;
});

afterEach(() => {
  restoreClock();
  vi.restoreAllMocks();
  for (const name of ["API_KEY", "FINTEKKERS_API_KEY"] as const) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe("CRWV TypeScript sample, run (samples/crwv.ts)", () => {
  test(
    "its literals are the request module's values (metric 2)",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeWrappers();
      const sample = await runSample();
      expect(sample.ISIN).toBe(CRWV_ISIN);
      expect(sample.PRICE).toBe(DEFAULT_CLEAN_PRICE);
      expect(sample.CALC_FACE).toBe(CALC_FACE);
      expect(sample.DV01_FACE).toBe(DV01_FACE);
      expect(sample.CALC_MEASURES).toEqual(CALC_MEASURE_NAMES);
      expect(sample.DV01_MEASURES).toEqual(DV01_MEASURE_NAMES);
      expect(sample.SWEEP_MEASURES).toEqual(SWEEP_MEASURE_NAMES);
      expect(sample.SWEEP_PRICES).toEqual(SWEEP_PRICES);
      expect(sample.SETTLEMENT).toEqual(CRWV_SETTLEMENT);
      expect(sample.TRADE_DATE).toBe(defaultTradeDate(NOW));
    },
    RUN_TIMEOUT_MS
  );

  test(
    "sends the loader's default requests with $FINTEKKERS_API_KEY, and no other call (metric 2)",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const recorded = fakeWrappers();
      await runSample();

      expect(mocks.constructed.sort()).toEqual([
        `security:${SAMPLE_KEY}`,
        `valuation:${SAMPLE_KEY}`,
      ]);
      const loader = JSON.parse(readFileSync(FIXTURE, "utf8")).defaults as {
        search: QuerySecurityRequestProto.AsObject[];
        valuation: unknown[];
      };
      // The wrapper builds the search request; the sample gives its as-of
      // and filter, which must be the loader's.
      expect(recorded.search).toHaveLength(1);
      expect(recorded.search[0]).toEqual({
        asOf: loader.search[0].asOf,
        searchSecurityInput: loader.search[0].searchSecurityInput,
      });
      // ISIN, faces, measures, prices, trade date and settlement: whole.
      expect(recorded.valuation).toHaveLength(23);
      expect(sorted(recorded.valuation)).toEqual(loader.valuation);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "returns the service outputs the loader receives, each from its own call (metric 3)",
    async () => {
      const { data, received } = await runLoader();
      expect(data.calc.status).toBe("ok");
      const expected = loaderResults(received);

      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeWrappers();
      const { results } = (await runSample()) as { results: Results };

      // Raw outputs: the search's security and the three kinds of response.
      expect(Object.keys(results)).toEqual([
        "security",
        "valuation",
        "dv01",
        "sweep",
      ]);
      expect(
        (results.security as ReturnType<typeof crwvSecurity>).toObject()
      ).toEqual(crwvSecurity().toObject());
      expect(results.valuation).toBe(expected.valuation);
      expect(results.dv01).toBe(expected.dv01);
      expect(results.sweep).toHaveLength(SWEEP_PRICES.length);
      results.sweep.forEach((r, i) => expect(r).toBe(expected.sweep[i]));

      // The figures the page shows come from those same responses.
      if (data.calc.status !== "ok") throw new Error("no calc");
      expect(data.calc.data.dv01?.value).toBe(
        measureValue(results.dv01, MeasureProto.DV01)
      );
      expect(data.calc.data.ytm?.value).toBe(
        measureValue(results.valuation, MeasureProto.YIELD_TO_MATURITY)
      );
      if (data.sweep.status !== "ok") throw new Error("no sweep");
      expect(
        data.sweep.points
          .filter((p) => SWEEP_PRICES.includes(p.price))
          .map((p) => p.ytm)
      ).toEqual(
        results.sweep.map((r) =>
          measureValue(r, MeasureProto.YIELD_TO_MATURITY)
        )
      );

      // Every call's answer is distinct: DV01 is not the 100-face run's...
      expect(measureValue(results.dv01, MeasureProto.DV01)).not.toBe(
        measureValue(results.valuation, MeasureProto.DV01)
      );
      expect(
        new Set(
          results.sweep.map((r) =>
            measureValue(r, MeasureProto.YIELD_TO_MATURITY)
          )
        ).size
      ).toBe(SWEEP_PRICES.length);
      // ...so two swapped sweep prices no longer match (negative control).
      const swapped = [...results.sweep];
      [swapped[3], swapped[4]] = [swapped[4], swapped[3]];
      expect(swapped).not.toEqual(expected.sweep);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "prints the search, valuation, DV01 and sweep results and never the key",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeWrappers();
      const { results } = (await runSample()) as { results: Results };
      const text = output.join("\n");

      expect(text).toContain(`security ${CRWV_ISIN}`);
      expect(text).toContain(
        `valuation YIELD_TO_MATURITY ${measureValue(
          results.valuation,
          MeasureProto.YIELD_TO_MATURITY
        )}`
      );
      expect(text).toContain(
        `dv01 DV01 ${measureValue(results.dv01, MeasureProto.DV01)}`
      );
      expect(text).toContain(
        `sweep 110 YIELD_TO_MATURITY ${measureValue(
          results.sweep[20],
          MeasureProto.YIELD_TO_MATURITY
        )}`
      );
      expect(text).not.toContain("SENTINEL-424");
    },
    RUN_TIMEOUT_MS
  );

  test(
    "a failed call rejects with the service's error, and the key is in neither it nor the output",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeWrappers(keyOf(SWEEP_MEASURE_NAMES, "85", CALC_FACE));
      const error = await runSample().then(
        () => null,
        (e: Error) => e
      );
      expect(error?.message).toContain("UNAVAILABLE");
      expect(`${error?.message}\n${error?.stack}`).not.toContain(
        "SENTINEL-424"
      );
      expect(output.join("\n")).not.toContain("SENTINEL-424");
    },
    RUN_TIMEOUT_MS
  );

  test(
    "with $FINTEKKERS_API_KEY unset, stops before any client and never uses $API_KEY",
    async () => {
      process.env.API_KEY = OTHER_KEY;
      fakeWrappers();
      await expect(runSample()).rejects.toThrow("FINTEKKERS_API_KEY");
      expect(mocks.constructed).toEqual([]);
      expect(mocks.searchSecurity).not.toHaveBeenCalled();
      expect(mocks.runValuation).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT_MS
  );
});

describe("CRWV TypeScript sample, source", () => {
  const source = readFileSync(SAMPLE, "utf8");
  const imports = [...source.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]);

  test("imports only ledger-models wrappers and models: no gRPC or service stubs", () => {
    expect(imports.length).toBeGreaterThan(0);
    for (const specifier of imports) {
      expect(specifier).toMatch(/^@fintekkers\/ledger-models\//);
      expect(specifier).not.toMatch(/grpc|_grpc_pb/);
    }
    expect(source).not.toMatch(/@grpc|credentials/);
  });

  test("reads the key from $FINTEKKERS_API_KEY only, and holds no key", () => {
    expect(source.match(/\benv\.\w+/g)).toEqual(["env.FINTEKKERS_API_KEY"]);
    expect(source).not.toMatch(/argv/);
    expect(source).not.toMatch(/['"][A-Za-z0-9_-]{32,}['"]/);
  });

  test("calls only search and valuation methods: read-only", () => {
    const calls = [
      ...source.matchAll(/\b(?:securities|valuations)\.(\w+)\s*\(/g),
    ].map((m) => m[1]);
    expect([...new Set(calls)].sort()).toEqual([
      "runValuation",
      "searchSecurity",
    ]);
    expect(source).not.toMatch(
      /\.(create|validate|upsert|update|delete)\w*\(/i
    );
  });
});
