/**
 * US-422: the TypeScript samples /free/btc-vs-spy, /free/tech-vs-sp500 and
 * /free/sigma-moves show (src/lib/free/samples/<page>.ts), run with a fixed
 * clock on the price-series fixtures, next to the pages' loaders on the
 * same fixtures.
 *
 * Each sample runs through the real ledger-models SecurityService wrapper;
 * only its gRPC client is swapped for the fake the loaders' client also
 * answers from. So the requests compared are the ones that go on the wire,
 * after the wrapper turns the sample's strings into protos.
 * - Metric 2: it searches the loader's tickers (one EXCH_TICKER search
 *   each) and sends, per ticker, exactly priceSeriesRequest(id, range) and
 *   the loader's own requests: btc-vs-spy over fetchRange(asOf), the others
 *   from FULL_HISTORY_START, both to today in UTC (also just after UTC
 *   midnight, while it is still the day before in New York).
 * - Metric 3: its results are the points the loader receives, per basis:
 *   [date, value] is the loader's { date, close }, PRICE_RETURN its price
 *   and TOTAL_RETURN its total, in the same order, values as numbers. An
 *   empty series is [].
 * - The key comes from $FINTEKKERS_API_KEY only, and never reaches its
 *   output; with none it stops before building a client.
 * - It calls only searchSecurity and getPriceSeries, through the wrappers,
 *   and stops at the points.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  getPriceSeries: vi.fn(),
  constructed: [] as (string | undefined)[],
}));

// The real wrapper, with its gRPC client swapped for the fake.
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService")
    >();
    return {
      SecurityService: class extends actual.SecurityService {
        constructor(apiKey?: string) {
          super(apiKey);
          mocks.constructed.push(apiKey);
          const self = this as unknown as {
            client: { close?: () => void } & Record<string, unknown>;
          };
          self.client.close?.();
          self.client = {
            search: mocks.search,
            getPriceSeries: mocks.getPriceSeries,
          };
        }
      },
    };
  }
);
// The loaders' client.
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
    // A class, not a vi.fn: restoreAllMocks would drop a vi.fn's body.
    SecurityClient: class {
      search = mocks.search;
      getPriceSeries = mocks.getPriceSeries;
    },
  })
);

import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import { BTC_TICKER, SPY_TICKER, fetchRange } from "$lib/free/btcVsSpy";
import { MARKET_TICKER, TECH_TICKER } from "$lib/free/techVsSp500";
import { SIGMA_TICKERS } from "$lib/free/sigma";
import {
  FULL_HISTORY_START,
  fetchPriceSeries,
  priceSeriesRequest,
} from "$lib/server/price-series";
import type { CloseDateRange } from "$lib/server/closes";
import { load as btcVsSpyLoad } from "../routes/free/btc-vs-spy/+page.server";
import { load as techVsSp500Load } from "../routes/free/tech-vs-sp500/+page.server";
import { load as sigmaMovesLoad } from "../routes/free/sigma-moves/+page.server";
import {
  TICKER_IDS,
  priceSeriesResponse,
  searchStream,
  searchedTicker,
} from "./fixtures/price-series/samples";
import { fixClock, plainRequest } from "./helpers/captureRequests";

type Basis = "PRICE_RETURN" | "TOTAL_RETURN";
type Results = Record<string, Record<Basis, [string, number][]>>;
interface Sample {
  TICKERS: string[];
  BASES: readonly Basis[];
  START: string;
  END: string;
  results: Results;
}

const SAMPLE_KEY = "sk-test-SENTINEL-422";
const OTHER_KEY = "sentinel-api-key-env-422";
const LOADER_KEY = "sentinel-homepage-key-422";
// Each run re-imports the sample and ledger-models, which can pass Vitest's
// 5 s default on a loaded host.
const RUN_TIMEOUT_MS = 30_000;

/** Each page: its loader, its tickers and the range it reads on `asOf`. */
const PAGES = {
  "btc-vs-spy": {
    run: () => import("$lib/free/samples/btc-vs-spy"),
    load: btcVsSpyLoad,
    tickers: [BTC_TICKER, SPY_TICKER],
    range: (asOf: string): CloseDateRange => fetchRange(asOf),
  },
  "tech-vs-sp500": {
    run: () => import("$lib/free/samples/tech-vs-sp500"),
    load: techVsSp500Load,
    tickers: [TECH_TICKER, MARKET_TICKER],
    range: (asOf: string) => ({ start: FULL_HISTORY_START, end: asOf }),
  },
  "sigma-moves": {
    run: () => import("$lib/free/samples/sigma-moves"),
    load: sigmaMovesLoad,
    tickers: SIGMA_TICKERS.map((t) => t.ticker),
    range: (asOf: string) => ({ start: FULL_HISTORY_START, end: asOf }),
  },
} as const;

type Page = keyof typeof PAGES;
const NAMES = Object.keys(PAGES) as Page[];

/** Mid-afternoon, and just after UTC midnight: 22 Dec in New York, 23 Dec
 * in UTC. Both the sample and the loader read today in UTC. */
const CLOCKS = [
  ["2026-12-22T15:00:00Z", "2026-12-22"],
  ["2026-12-23T00:30:00Z", "2026-12-23"],
] as const;

interface Recorded {
  search: QuerySecurityRequestProto[];
  getPriceSeries: PriceSeriesRequestProto[];
}

/** Makes the fake client answer from the fixtures, and records. */
function fakeClient(empty: ReadonlySet<string> = new Set()): Recorded {
  const recorded: Recorded = { search: [], getPriceSeries: [] };
  mocks.search.mockImplementation((request: QuerySecurityRequestProto) => {
    recorded.search.push(request);
    return searchStream(request);
  });
  mocks.getPriceSeries.mockImplementation(
    (request: PriceSeriesRequestProto, ...rest: unknown[]) => {
      recorded.getPriceSeries.push(request);
      const done = rest[rest.length - 1] as (e: null, r: unknown) => void;
      done(null, priceSeriesResponse(request, empty));
    }
  );
  return recorded;
}

/** The sample as a fresh module, so its top-level calls run again. */
async function runSample(page: Page): Promise<Sample> {
  vi.resetModules();
  return (await PAGES[page].run()) as unknown as Sample;
}

/** Requests as plain objects, in a fixed order. */
function sorted(requests: { toObject(): unknown }[]): unknown[] {
  const key = (r: unknown) => JSON.stringify(r);
  return requests
    .map((r) => plainRequest(r))
    .sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

const saved = { ...process.env };
let restoreClock = () => undefined as void;
let output: string[] = [];

beforeEach(() => {
  mocks.search.mockReset();
  mocks.getPriceSeries.mockReset();
  mocks.constructed.length = 0;
  output = [];
  const capture = (...args: unknown[]) => {
    output.push(args.map((a) => JSON.stringify(a)).join(" "));
  };
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
  vi.spyOn(console, "warn").mockImplementation(capture);
  delete process.env.API_KEY;
  delete process.env.FINTEKKERS_API_KEY;
  delete process.env.FT_HOMEPAGE_API_KEY;
});

afterEach(() => {
  restoreClock();
  restoreClock = () => undefined;
  vi.restoreAllMocks();
  for (const name of [
    "API_KEY",
    "FINTEKKERS_API_KEY",
    "FT_HOMEPAGE_API_KEY",
  ] as const) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

describe.each(NAMES)("/free/%s TypeScript sample, run", (page) => {
  const { tickers, range } = PAGES[page];

  test.each(CLOCKS)(
    "at %s, sends the loader's tickers, bases and range on the wire (metric 2)",
    async (now, today) => {
      restoreClock = fixClock(new Date(now));

      // The loader's requests on the same clock.
      process.env.FT_HOMEPAGE_API_KEY = LOADER_KEY;
      const loader = fakeClient();
      await PAGES[page].load();

      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const recorded = fakeClient();
      const sample = await runSample(page);

      // The literals: the loader's tickers and the range it reads today.
      const expected = range(today);
      expect(sample.TICKERS).toEqual(tickers);
      expect(sample.BASES).toEqual(["PRICE_RETURN", "TOTAL_RETURN"]);
      expect(sample.START).toBe(expected.start);
      expect(sample.END).toBe(today);
      expect(expected.end).toBe(today);
      expect(mocks.constructed).toEqual([SAMPLE_KEY]);

      // One EXCH_TICKER search per ticker, as the loader's.
      expect(recorded.search.map(searchedTicker)).toEqual(tickers);
      expect(sorted(recorded.search)).toEqual(sorted(loader.search));

      // Per ticker, exactly priceSeriesRequest(id, range), and the
      // loader's own GetPriceSeries requests.
      expect(sorted(recorded.getPriceSeries)).toEqual(
        sorted(tickers.map((t) => priceSeriesRequest(TICKER_IDS[t], expected)))
      );
      expect(sorted(recorded.getPriceSeries)).toEqual(
        sorted(loader.getPriceSeries)
      );
    },
    RUN_TIMEOUT_MS
  );

  test.each([
    ["both tickers' series", [] as string[]],
    [`an empty ${tickers[1]} series`, [tickers[1]]],
  ])(
    "returns the points the loader receives, with %s (metric 3)",
    async (_, emptyTickers) => {
      const today = "2026-12-22";
      restoreClock = fixClock(new Date(`${today}T15:00:00Z`));
      const empty = new Set(emptyTickers);

      fakeClient(empty);
      const received = Object.fromEntries(
        await Promise.all(
          tickers.map(
            async (t) =>
              [t, await fetchPriceSeries(t, LOADER_KEY, range(today))] as const
          )
        )
      );

      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeClient(empty);
      const { results } = await runSample(page);

      expect(Object.keys(results)).toEqual(tickers);
      for (const t of tickers) {
        expect(Object.keys(results[t])).toEqual([
          "PRICE_RETURN",
          "TOTAL_RETURN",
        ]);
        // [date, value] is the loader's { date, close }, same order.
        const asCloses = (points: [string, number][]) =>
          points.map(([date, close]) => ({ date, close }));
        expect(asCloses(results[t].PRICE_RETURN)).toStrictEqual(
          received[t].price
        );
        expect(asCloses(results[t].TOTAL_RETURN)).toStrictEqual(
          received[t].total
        );
        for (const [, value] of results[t].PRICE_RETURN) {
          expect(typeof value).toBe("number");
        }
      }

      const [first, second] = tickers;
      if (empty.has(second)) {
        expect(results[second]).toEqual({ PRICE_RETURN: [], TOTAL_RETURN: [] });
      } else {
        expect(results[second].PRICE_RETURN).toHaveLength(3);
      }
      // Each ticker and basis has its own values (negative control), and
      // the points come back oldest first, as the loader sorts them.
      expect(results[first].PRICE_RETURN).toHaveLength(3);
      expect(results[first].PRICE_RETURN).not.toEqual(
        results[first].TOTAL_RETURN
      );
      expect(results[first].PRICE_RETURN.map(([d]) => d)).toEqual([
        "2026-12-16",
        "2026-12-17",
        "2026-12-18",
      ]);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "prints each series' count and ends, and never the key",
    async () => {
      restoreClock = fixClock(new Date("2026-12-22T15:00:00Z"));
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      fakeClient();
      const { results } = await runSample(page);
      const text = output.join("\n");

      for (const t of tickers) {
        const points = results[t].TOTAL_RETURN;
        expect(text).toContain(
          [t, "TOTAL_RETURN", 3, "points", points[0], points[2]]
            .map((a) => JSON.stringify(a))
            .join(" ")
        );
      }
      expect(text).not.toContain("SENTINEL-422");
    },
    RUN_TIMEOUT_MS
  );

  test(
    "with $FINTEKKERS_API_KEY unset, stops before any client and never uses $API_KEY",
    async () => {
      process.env.API_KEY = OTHER_KEY;
      fakeClient();
      await expect(runSample(page)).rejects.toThrow("FINTEKKERS_API_KEY");
      expect(mocks.constructed).toEqual([]);
      expect(mocks.search).not.toHaveBeenCalled();
      expect(mocks.getPriceSeries).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT_MS
  );
});

describe.each(NAMES)("/free/%s TypeScript sample, source", (page) => {
  const source = readFileSync(
    path.resolve(`src/lib/free/samples/${page}.ts`),
    "utf8"
  );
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

  test("calls only searchSecurity and getPriceSeries: read-only", () => {
    const calls = [...source.matchAll(/\bsecurities\.(\w+)\s*\(/g)].map(
      (m) => m[1]
    );
    expect([...new Set(calls)].sort()).toEqual([
      "getPriceSeries",
      "searchSecurity",
    ]);
    expect(source).not.toMatch(
      /\.(create|validate|upsert|update|delete)\w*\(/i
    );
  });

  test("stops at the points: no drawdown, sigma, chop, ratio or alignment", () => {
    expect(source).not.toMatch(/drawdown|sigma|σ|chop|ratio|align|Math\./i);
  });
});
