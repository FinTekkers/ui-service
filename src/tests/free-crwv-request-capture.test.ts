/**
 * US-424: every request /free/corporate-bond/crwv-2030's loader sends (the
 * Security.Search by ISIN and each Valuation.RunValuation), recorded at the
 * gRPC client with a fixed clock: at the defaults, with a visitor ?price=
 * and with a visitor ?tradeDate=. fixtures/crwv/loader-requests.json was
 * recorded from the loader before its values moved to
 * src/lib/free/requests/crwv.ts, and must match unchanged after: the move
 * changed no request. The test only reads the fixture: a missing fixture
 * fails, and it is never rewritten here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  runValuation: vi.fn(),
  getServiceConnection: vi.fn((_apiKey?: string) => ({
    url: "localhost:0",
    credentials: {},
    interceptors: [],
    clientOptions: {},
  })),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: vi.fn().mockImplementation(() => ({
      search: mocks.search,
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

import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import type { ValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js";
import { searchResponse, valuationResponse } from "./fixtures/crwv/responses";
import { fixClock, plainRequest } from "./helpers/captureRequests";

const FIXTURE = path.resolve(__dirname, "fixtures/crwv/loader-requests.json");

const KEY = "sentinel-homepage-key-424";
// A Saturday afternoon in New York: the default trade date is 2026-11-28.
const NOW = new Date("2026-11-28T15:00:00Z");

/** The page's three visitor cases, by name, as query strings. */
const CASES: Record<string, string> = {
  defaults: "",
  price: "price=95",
  tradeDate: "tradeDate=2026-11-20",
};

interface LoaderRequests {
  search: unknown[];
  valuation: unknown[];
}

/** Valuation requests in a fixed order (the sweep runs five at a time). */
function sorted(requests: unknown[]): unknown[] {
  const key = (r: unknown) => JSON.stringify(r);
  return [...requests].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** The loader's requests for one cold page view with `query`. */
async function loaderRequests(query: string): Promise<LoaderRequests> {
  // A fresh module: the found security is cached for ten minutes.
  vi.resetModules();
  const { fetchFreeCorporateBond } = await import(
    "$lib/server/free-corporate-bond"
  );
  const search: unknown[] = [];
  const valuation: unknown[] = [];
  mocks.search.mockImplementation((request: QuerySecurityRequestProto) => {
    search.push(plainRequest(request));
    const stream = new EventEmitter();
    setTimeout(() => {
      stream.emit("data", searchResponse());
      stream.emit("end");
    });
    return stream;
  });
  mocks.runValuation.mockImplementation(
    (request: ValuationRequestProto, ...rest: unknown[]) => {
      valuation.push(plainRequest(request));
      const done = rest[rest.length - 1] as (e: null, r: unknown) => void;
      done(null, valuationResponse(request));
    }
  );
  const data = await fetchFreeCorporateBond(
    KEY,
    new URLSearchParams(query),
    NOW
  );
  expect(data.calc.status).toBe("ok");
  expect(data.sweep.status).toBe("ok");
  // Every call carries the server-held key.
  expect(mocks.getServiceConnection.mock.calls.every(([k]) => k === KEY)).toBe(
    true
  );
  return { search, valuation: sorted(valuation) };
}

let restoreClock: () => void;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.search.mockReset();
  mocks.runValuation.mockReset();
  mocks.getServiceConnection.mockClear();
});

afterEach(() => restoreClock());

describe("/free/corporate-bond/crwv-2030 loader's requests", () => {
  test("the recording exists (it is never written by this test)", () => {
    expect(() => readFileSync(FIXTURE, "utf8")).not.toThrow();
  });

  test.each(Object.keys(CASES))(
    "%s: match the recording made before the request module",
    async (name) => {
      const recorded = JSON.parse(readFileSync(FIXTURE, "utf8")) as Record<
        string,
        LoaderRequests
      >;
      const requests = await loaderRequests(CASES[name]);
      // One search, then the main call, DV01 and 21 sweep points.
      expect(requests.search).toHaveLength(1);
      expect(requests.valuation).toHaveLength(23);
      expect(requests).toEqual(recorded[name]);
    }
  );
});
