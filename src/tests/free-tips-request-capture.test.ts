/**
 * US-423: every request /free/tips's loader sends, recorded at the gRPC
 * clients with a fixed clock: the Security.Search by CUSIP and for the
 * RATES securities (the CPI-U series), each Price.Search (the TIPS's
 * prices, CPI-U's two month windows and its PRICE_HORIZON_MAX read) and the
 * three Valuation.RunValuation calls. Two cases: the TIPS's first price
 * read comes back complete, or marked truncated, so the loader reads on in
 * date windows.
 *
 * fixtures/tips/loader-requests.json was recorded from the loader before
 * its values moved to src/lib/free/requests/tips.ts, and must match
 * unchanged after: the move changed no request. US-488 changed one value by
 * hand: each valuation's as-of, now the end of the price date in New York
 * (2026-10-24T03:59:59.999Z, was 2026-10-23T00:00:00Z). The test only reads
 * the fixture: a missing fixture fails, and it is never rewritten here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  securitySearch: vi.fn(),
  priceSearch: vi.fn(),
  runValuation: vi.fn(),
  keys: [] as (string | undefined)[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: (apiKey?: string) => {
    mocks.keys.push(apiKey);
    return {
      url: "localhost:0",
      credentials: {},
      interceptors: [],
      clientOptions: {},
    };
  },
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
// $lib/cpi finds the CPI-U series through the wrapper, whose own gRPC
// client Vitest can't replace: swap the client for the fake one.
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
          mocks.keys.push(apiKey);
          Object.assign(this, { client: { search: mocks.securitySearch } });
        }
      },
    };
  }
);

import {
  NOW,
  sorted,
  tipsBackend,
  type TipsBackendOptions,
  type TipsRequests,
} from "./fixtures/tips/responses";
import { fixClock } from "./helpers/captureRequests";

const FIXTURE = path.resolve(__dirname, "fixtures/tips/loader-requests.json");

const KEY = "sentinel-homepage-key-423";

/** The two price-read cases, by name. */
const CASES: Record<string, TipsBackendOptions> = {
  complete: {},
  truncated: { truncateFirstRead: true },
};

/** The loader's requests for one cold page view, in a fixed order. */
async function loaderRequests(
  options: TipsBackendOptions
): Promise<TipsRequests> {
  vi.resetModules();
  const { fetchFreeTips } = await import("$lib/server/free-tips");
  const backend = tipsBackend(options);
  mocks.securitySearch.mockImplementation(backend.securitySearch);
  mocks.priceSearch.mockImplementation(backend.priceSearch);
  mocks.runValuation.mockImplementation(backend.runValuation);

  const data = await fetchFreeTips(KEY, NOW);
  expect(data.valuation.ok).toBe(true);
  expect(data.projection.ok).toBe(true);
  // Every call carries the server-held key.
  expect(mocks.keys.length).toBeGreaterThan(0);
  expect(mocks.keys.every((k) => k === KEY)).toBe(true);
  return sorted(backend.requests);
}

let restoreClock: () => void;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.securitySearch.mockReset();
  mocks.priceSearch.mockReset();
  mocks.runValuation.mockReset();
  mocks.keys.length = 0;
});

afterEach(() => restoreClock());

describe("/free/tips loader's requests", () => {
  test("the recording exists (it is never written by this test)", () => {
    expect(() => readFileSync(FIXTURE, "utf8")).not.toThrow();
  });

  test.each(Object.keys(CASES))(
    "%s first price read: match the recording made before the request module",
    async (name) => {
      const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<
        string,
        TipsRequests
      >;
      const requests = await loaderRequests(CASES[name]);
      // The CUSIP search and two RATES searches (CPI readings and the
      // 12-month change each find the series); three valuations.
      expect(requests.security).toHaveLength(3);
      expect(requests.valuation).toHaveLength(3);
      // The TIPS read (three when the first is truncated: the open read, a
      // date window, the open read before it), two CPI-U months and one
      // PRICE_HORIZON_MAX read.
      expect(requests.price).toHaveLength(name === "truncated" ? 6 : 4);
      expect(requests).toEqual(recorded[name]);
    },
    30_000
  );
});
