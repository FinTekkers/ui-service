/**
 * US-423: /free/tips's TypeScript sample (src/lib/free/samples/tips.ts),
 * run through the real ledger-models SecurityService, PriceService (LM-661)
 * and ValuationService, with only their gRPC clients swapped for the TIPS
 * fixtures' fake backend, a fixed clock, and next to the page's loader on
 * the same fixtures.
 * - Its literals equal src/lib/free/requests/tips.ts's values.
 * - It sends the loader's requests (fixtures/tips/loader-requests.json),
 *   whole: the CUSIP and RATES searches, the TIPS price read, CPI-U's two
 *   month windows and PRICE_HORIZON_MAX read, and the three valuations.
 * - It returns the prices, CPI-U readings and valuation responses the
 *   loader receives, and values the row the loader picks.
 * - It stops on a full price read, never returning a short history.
 * - The key comes from $FINTEKKERS_API_KEY only, and never reaches its
 *   output; with none it stops before building a client.
 * - It makes read-only calls only, through the wrappers, never gRPC itself.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  securitySearch: vi.fn(),
  priceSearch: vi.fn(),
  runValuation: vi.fn(),
  constructed: [] as string[],
}));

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
      search: mocks.securitySearch,
    })),
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  () => ({
    PriceClient: vi.fn().mockImplementation(() => ({
      search: mocks.priceSearch,
    })),
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: vi.fn().mockImplementation(() => ({
      runValuation: mocks.runValuation,
    })),
  })
);
// The wrappers build their own gRPC clients, which Vitest can't replace:
// each keeps its real request building, with the fake client swapped in.
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  async (importOriginal) => {
    const real = await importOriginal<
      typeof import("@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService")
    >();
    return {
      SecurityService: class extends real.SecurityService {
        constructor(apiKey?: string) {
          super(apiKey);
          mocks.constructed.push(`security:${apiKey}`);
          Object.assign(this, { client: { search: mocks.securitySearch } });
        }
      },
    };
  }
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/price-service/PriceService",
  async (importOriginal) => {
    const real = await importOriginal<
      typeof import("@fintekkers/ledger-models/node/wrappers/services/price-service/PriceService")
    >();
    return {
      ...real,
      PriceService: class extends real.PriceService {
        constructor(apiKey?: string) {
          super(apiKey);
          mocks.constructed.push(`price:${apiKey}`);
          Object.assign(this, { client: { search: mocks.priceSearch } });
        }
      },
    };
  }
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/valuation-service/ValuationService",
  async (importOriginal) => {
    const real = await importOriginal<
      typeof import("@fintekkers/ledger-models/node/wrappers/services/valuation-service/ValuationService")
    >();
    return {
      ValuationService: class extends real.ValuationService {
        constructor(apiKey?: string) {
          super(apiKey);
          mocks.constructed.push(`valuation:${apiKey}`);
          Object.assign(this, {
            client: { runValuation: mocks.runValuation },
          });
        }
      },
    };
  }
);

import type { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import type { ValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js";
import { PriceHorizonProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import {
  ACCRUAL_MEASURE_NAMES,
  CPI_READING_LAGS,
  CPI_U_NSA_SERIES_ID,
  CPI_YEAR_AGO_FILLS,
  MAIN_MEASURE_NAMES,
  PRICE_SEARCH_LIMIT,
  PROJECTION_MEASURE_NAMES,
  TIPS_CUSIP,
  cpiMonthWindow,
  cpiReadingMonths,
  priceSearchAsOf,
  valuationAsOf,
} from "$lib/free/requests/tips";
import {
  NOW,
  row,
  sorted,
  tipsBackend,
  tipsPrices,
  type TipsBackendOptions,
  type TipsRequests,
} from "./fixtures/tips/responses";
import { fixClock } from "./helpers/captureRequests";
import { nyEndOfDay } from "./helpers/nyEndOfDay";
import { endOfDay } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";

const { MeasureProto } = measure_pkg;

const SAMPLE = path.resolve("src/lib/free/samples/tips.ts");
const FIXTURE = path.resolve("src/tests/fixtures/tips/loader-requests.json");
const SAMPLE_KEY = "sk-test-SENTINEL-423";
const OTHER_KEY = "sentinel-api-key-env-423";
// Each run re-imports the sample and ledger-models, which can pass Vitest's
// 5 s default on a loaded host.
const RUN_TIMEOUT_MS = 30_000;

type Results = {
  security: unknown;
  prices: PriceProto[];
  cpi: { year: number; month: number; value: string }[];
  cpiHistory: PriceProto[];
  inflationRate: string;
  valuation: ValuationResponseProto;
  accrued: ValuationResponseProto;
  projection: ValuationResponseProto;
};

/** Points the gRPC clients at a fresh fake backend. */
function useBackend(options: TipsBackendOptions = {}) {
  const backend = tipsBackend(options);
  mocks.securitySearch.mockImplementation(backend.securitySearch);
  mocks.priceSearch.mockImplementation(backend.priceSearch);
  mocks.runValuation.mockImplementation(backend.runValuation);
  return backend;
}

/** `file` (default: the sample) as a fresh module, so its top-level calls
 * run again. */
async function runSample(file = SAMPLE): Promise<Record<string, unknown>> {
  vi.resetModules();
  return import(/* @vite-ignore */ file);
}

/** A cold loader run on the fixtures. */
async function runLoader() {
  vi.resetModules();
  const { fetchFreeTips } = await import("$lib/server/free-tips");
  const backend = useBackend();
  const data = await fetchFreeTips("sentinel-homepage-key-423", NOW);
  return { data, backend };
}

function recorded(): TipsRequests {
  return JSON.parse(readFileSync(FIXTURE, "utf8")).complete;
}

/** Each distinct request once: the loader finds the CPI-U series twice. */
function distinct(list: unknown[]): unknown[] {
  const seen = new Map(list.map((r) => [JSON.stringify(r), r]));
  return [...seen.values()];
}

type PlainPrice = {
  asOf: { timestamp: { seconds: number } };
  limit: number;
  horizon: number;
  dateRange?: {
    start: { timestamp: { seconds: number } };
    end: { timestamp: { seconds: number } };
  };
};
type PlainValuation = {
  measuresList: number[];
  asofDatetime: {
    timestamp: { seconds: number; nanos: number };
    timeZone: string;
  };
};

const seconds = (iso: string) => Date.parse(iso) / 1000;
const names = (list: readonly (keyof typeof MeasureProto)[]) =>
  list.map((n) => MeasureProto[n]);

const saved = { ...process.env };
let restoreClock = () => undefined as void;
let output: string[] = [];

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.securitySearch.mockReset();
  mocks.priceSearch.mockReset();
  mocks.runValuation.mockReset();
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

describe("TIPS TypeScript sample, run (samples/tips.ts)", () => {
  test(
    "its literals are the request module's values (metric 2)",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      useBackend();
      const sample = await runSample();
      expect(sample.CUSIP).toBe(TIPS_CUSIP);
      expect(sample.PRICE_LIMIT).toBe(PRICE_SEARCH_LIMIT);
      expect(sample.CPI_SERIES_ID).toBe(CPI_U_NSA_SERIES_ID);
      expect(sample.CPI_LAGS).toEqual([...CPI_READING_LAGS]);
      expect(sample.TREASURY_FILLS).toEqual(CPI_YEAR_AGO_FILLS);
      expect(sample.MAIN_MEASURES).toEqual(MAIN_MEASURE_NAMES);
      expect(sample.ACCRUAL_MEASURES).toEqual(ACCRUAL_MEASURE_NAMES);
      expect(sample.PROJECTION_MEASURES).toEqual(PROJECTION_MEASURE_NAMES);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "sends the loader's requests, built from the module's values, with $FINTEKKERS_API_KEY (metric 2)",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const backend = useBackend();
      await runSample();

      expect([...mocks.constructed].sort()).toEqual([
        `price:${SAMPLE_KEY}`,
        `security:${SAMPLE_KEY}`,
        `valuation:${SAMPLE_KEY}`,
      ]);
      const sample = sorted(backend.requests);
      const loader = recorded();
      // Whole requests: services, methods, CUSIP, windows, dates, measures.
      expect(sample.security).toEqual(distinct(loader.security));
      expect(sample.price).toEqual(loader.price);
      expect(sample.valuation).toEqual(loader.valuation);

      // ...and those are the module's values.
      const packed = (
        sample.security as {
          searchSecurityInput: {
            filtersList: { fieldValuePacked?: { value: string } }[];
          };
        }[]
      ).map((r) =>
        Buffer.from(
          r.searchSecurityInput.filtersList[0].fieldValuePacked?.value ?? "",
          "base64"
        ).toString("latin1")
      );
      expect(packed.filter((p) => p.includes(TIPS_CUSIP))).toHaveLength(1);
      const prices = backend.requests.price as PlainPrice[];
      const [tipsRead, ...cpiReads] = prices;
      expect(tipsRead.limit).toBe(PRICE_SEARCH_LIMIT);
      expect(tipsRead.dateRange).toBeUndefined();
      expect(tipsRead.asOf.timestamp.seconds).toBe(
        seconds(priceSearchAsOf(NOW))
      );
      const windows = cpiReadingMonths("2026-10-23").map(cpiMonthWindow);
      expect(
        cpiReads
          .filter((r) => r.dateRange)
          .map((r) => ({
            start: r.dateRange!.start.timestamp.seconds,
            end: r.dateRange!.end.timestamp.seconds,
          }))
      ).toEqual(
        windows.map((w) => ({ start: seconds(w.start), end: seconds(w.end) }))
      );
      expect(
        cpiReads.filter((r) => !r.dateRange).map((r) => r.horizon)
      ).toEqual([PriceHorizonProto.PRICE_HORIZON_MAX]);
      const valuations = backend.requests.valuation as PlainValuation[];
      expect(valuations.map((v) => v.measuresList)).toEqual([
        names(MAIN_MEASURE_NAMES),
        names(ACCRUAL_MEASURE_NAMES),
        names(PROJECTION_MEASURE_NAMES),
      ]);
      const { date, timeZone } = valuationAsOf("2026-10-23");
      const end = endOfDay(date, timeZone).toMillis();
      for (const v of valuations) {
        expect(v.asofDatetime).toEqual({
          timestamp: {
            seconds: Math.floor(end / 1000),
            nanos: (end % 1000) * 1_000_000,
          },
          timeZone,
        });
      }
    },
    RUN_TIMEOUT_MS
  );

  test(
    "US-488: a price on 24 Dec 2026 is valued as of the end of 24 Dec in New York",
    async () => {
      restoreClock();
      restoreClock = fixClock(new Date("2026-12-28T15:00:00Z"));
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      // Stamped 21:00Z, the close: its UTC date is still 24 Dec. CPI-U for
      // m-3 and m-2 (September and October); October 2025, the year-ago
      // level, is Treasury's fill.
      const backend = useBackend({
        tipsRows: [row("2026-12-24T21:00:00Z", { price: "99.5" })],
        cpiRows: [
          row("2026-09-11T12:30:00Z", { price: "331.050" }),
          row("2026-10-15T12:30:00Z", { price: "332.111" }),
        ],
      });
      await runSample();
      const valuations = backend.requests.valuation as PlainValuation[];
      expect(valuations).toHaveLength(3);
      const expected = nyEndOfDay("2026-12-24");
      for (const v of valuations) {
        expect({
          seconds: v.asofDatetime.timestamp.seconds,
          nanos: v.asofDatetime.timestamp.nanos,
          timeZone: v.asofDatetime.timeZone,
        }).toEqual(expected);
      }
    },
    RUN_TIMEOUT_MS
  );

  test(
    "a sample whose CPI window ends a day late no longer matches (negative control)",
    async () => {
      const source = readFileSync(SAMPLE, "utf8");
      const shifted = source.replace(
        "Date.UTC(year, month - lag, 1)",
        "Date.UTC(year, month - lag, 2)"
      );
      expect(shifted).not.toBe(source);
      const file = path.resolve(
        "src/tests/fixtures/tips/shifted-sample.tmp.ts"
      );
      writeFileSync(file, shifted);
      try {
        process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
        const backend = useBackend();
        await runSample(file);
        const sample = sorted(backend.requests);
        expect(sample.price).not.toEqual(recorded().price);
        // Only the window moved: the other requests still match.
        expect(sample.security).toEqual(distinct(recorded().security));
      } finally {
        rmSync(file, { force: true });
      }
    },
    RUN_TIMEOUT_MS
  );

  test(
    "returns the prices, CPI-U readings and valuation results the loader receives (metric 3)",
    async () => {
      const { data, backend: loader } = await runLoader();
      expect(data.valuation.ok && data.projection.ok).toBe(true);
      if (!data.price.ok || !data.cpi.ok) throw new Error("no price or CPI");

      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const sample = useBackend();
      const { results } = (await runSample()) as { results: Results };

      // Inputs: the same valuation requests, so the same price, as-of, CPI
      // readings, face and measures. The newest row is inside the page's 7
      // days, so it is the row the page values.
      expect(sorted(sample.requests).valuation).toEqual(
        sorted(loader.requests).valuation
      );
      const newest = tipsPrices()[2].getAsOf()!.getTimestamp()!.getSeconds();
      expect(new Date(newest * 1000).toISOString().slice(0, 10)).toBe(
        data.price.data.date
      );
      expect(Date.parse(data.price.data.date)).toBeGreaterThanOrEqual(
        NOW.getTime() - 7 * 86_400_000
      );

      // Outputs: the TIPS's price rows, as received.
      expect(results.prices.map((p) => p.toObject())).toEqual(
        loader.received.prices[0].map((p) => p.toObject())
      );
      // The CPI-U readings the page shows.
      expect(results.cpi.map((r) => r.value)).toEqual(
        data.cpi.data.readings.map((r) => r.value)
      );
      expect(results.cpi.map((r) => `${r.year}-${r.month}`)).toEqual([
        "2026-7",
        "2026-8",
      ]);
      // The very response objects the loader received, call by call.
      for (const [name, response] of [
        ["valuation", results.valuation],
        ["accrued", results.accrued],
        ["projection", results.projection],
      ] as const) {
        const key = [...sample.received.valuations].find(
          ([, r]) => r === response
        )?.[0];
        expect(key, name).toBeDefined();
        expect(loader.received.valuations.get(key!), name).toBe(response);
      }
      expect(results.valuation).not.toBe(results.projection);
      expect(results.projection.getCashflowsList()).toHaveLength(3);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "prints the security, prices, CPI-U and each valuation, and never the key",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      useBackend();
      const { results } = (await runSample()) as { results: Results };
      const text = output.join("\n");

      expect(text).toContain(`security ${TIPS_CUSIP}`);
      expect(text).toContain("price 2026-10-23T00:00:00.000Z 98.4375");
      expect(text).toContain("cpi 2026-8 328.222");
      expect(text).toContain(
        `cpi 12-month change 2026-09 ${results.inflationRate}`
      );
      expect(text).toContain("valuation MARKET_VALUE 1003.8505");
      expect(text).toContain("accrued ACCRUED_INTEREST 5.1734");
      expect(text).toContain("projection cashflow 2036-1-15 1253.11");
      expect(text).not.toContain("SENTINEL-423");
    },
    RUN_TIMEOUT_MS
  );

  test(
    "stops on a full price read, never returning a short history (guardrail 2)",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const [row] = tipsPrices();
      const full = Array.from({ length: PRICE_SEARCH_LIMIT }, () => row);
      const backend = useBackend({ tipsRows: full, truncateFirstRead: true });
      await expect(runSample()).rejects.toThrow(
        `${PRICE_SEARCH_LIMIT} prices: more may be stored`
      );
      expect(backend.requests.valuation).toEqual([]);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "a failed call rejects with the service's error, and the key is in neither it nor the output",
    async () => {
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      useBackend();
      mocks.runValuation.mockImplementation((...args: unknown[]) => {
        const done = args[args.length - 1] as (e: Error) => void;
        done(new Error("14 UNAVAILABLE: No connection established"));
      });
      const error = await runSample().then(
        () => null,
        (e: Error) => e
      );
      expect(error?.message).toContain("UNAVAILABLE");
      expect(`${error?.message}\n${error?.stack}`).not.toContain(
        "SENTINEL-423"
      );
      expect(output.join("\n")).not.toContain("SENTINEL-423");
    },
    RUN_TIMEOUT_MS
  );

  test(
    "with $FINTEKKERS_API_KEY unset, stops before any client and never uses $API_KEY",
    async () => {
      process.env.API_KEY = OTHER_KEY;
      useBackend();
      await expect(runSample()).rejects.toThrow("FINTEKKERS_API_KEY");
      expect(mocks.constructed).toEqual([]);
      expect(mocks.securitySearch).not.toHaveBeenCalled();
      expect(mocks.priceSearch).not.toHaveBeenCalled();
      expect(mocks.runValuation).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT_MS
  );
});

describe("TIPS TypeScript sample, source", () => {
  const source = readFileSync(SAMPLE, "utf8");
  const imports = [...source.matchAll(/\bfrom\s+'([^']+)'/g)].map((m) => m[1]);

  test("imports only ledger-models wrappers and models: no gRPC, $lib or page code", () => {
    expect(imports.length).toBeGreaterThan(0);
    for (const specifier of imports) {
      expect(specifier).toMatch(/^@fintekkers\/ledger-models\//);
      expect(specifier).not.toMatch(/grpc|_grpc_pb/);
    }
    expect(source).not.toMatch(/@grpc|credentials|\$lib/);
  });

  test("has no 7-day latest-price pick: that stays in the page (guardrail 3)", () => {
    expect(source).not.toMatch(
      /LOOKBACK|86_?400|7\s*\*\s*24|setUTCDate|-\s*7\b/
    );
  });

  test("reads the key from $FINTEKKERS_API_KEY only, and holds no key", () => {
    expect(source.match(/\benv\.\w+/g)).toEqual(["env.FINTEKKERS_API_KEY"]);
    expect(source).not.toMatch(/argv/);
    expect(source).not.toMatch(/['"][A-Za-z0-9_-]{32,}['"]/);
  });

  test("calls only search and valuation methods: read-only", () => {
    const calls = [
      ...source.matchAll(/\b(?:securities|prices|valuations)\.(\w+)\s*\(/g),
    ].map((m) => m[1]);
    expect([...new Set(calls)].sort()).toEqual([
      "runValuation",
      "search",
      "searchSecurity",
    ]);
    expect(source).not.toMatch(
      /\.(create|validate|upsert|update|delete|insert)\w*\(/i
    );
  });
});
