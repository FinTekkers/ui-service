/**
 * US-422 metric 1: every request /free/btc-vs-spy's, /free/tech-vs-sp500's
 * and /free/sigma-moves's loaders send (each ticker's Security.Search by
 * EXCH_TICKER and its Security.GetPriceSeries), recorded at the gRPC
 * client with a fixed clock and the server-held key. For /free/sigma-moves
 * that includes the chop panel's memoised SPY read, so SPY is read once.
 * fixtures/price-series/<page>.loader-requests.json were recorded from the
 * loaders before the pages' code samples were added, and must match
 * unchanged after: adding them changed no request. The test only reads the
 * fixtures: a missing one fails, and none is ever rewritten here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  getPriceSeries: vi.fn(),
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
      getPriceSeries: mocks.getPriceSeries,
    })),
  })
);

import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import { load as btcVsSpyLoad } from "../routes/free/btc-vs-spy/+page.server";
import { load as techVsSp500Load } from "../routes/free/tech-vs-sp500/+page.server";
import { load as sigmaMovesLoad } from "../routes/free/sigma-moves/+page.server";
import {
  priceSeriesResponse,
  searchStream,
} from "./fixtures/price-series/samples";
import { fixClock, plainRequest } from "./helpers/captureRequests";

const KEY = "sentinel-homepage-key-422";
const NOW = new Date("2026-12-22T15:00:00Z");

const PAGES = {
  "btc-vs-spy": btcVsSpyLoad,
  "tech-vs-sp500": techVsSp500Load,
  "sigma-moves": sigmaMovesLoad,
} as const;

type Page = keyof typeof PAGES;

interface LoaderRequests {
  search: unknown[];
  getPriceSeries: unknown[];
}

/** Requests in a fixed order (each page reads its tickers concurrently). */
function sorted(requests: unknown[]): unknown[] {
  const key = (r: unknown) => JSON.stringify(r);
  return [...requests].sort((a, b) => (key(a) < key(b) ? -1 : 1));
}

/** The loader's requests for one page view. */
async function loaderRequests(page: Page): Promise<LoaderRequests> {
  const search: unknown[] = [];
  const getPriceSeries: unknown[] = [];
  mocks.search.mockImplementation((request: QuerySecurityRequestProto) => {
    search.push(plainRequest(request));
    return searchStream(request);
  });
  mocks.getPriceSeries.mockImplementation(
    (request: PriceSeriesRequestProto, ...rest: unknown[]) => {
      getPriceSeries.push(plainRequest(request));
      const done = rest[rest.length - 1] as (e: null, r: unknown) => void;
      done(null, priceSeriesResponse(request));
    }
  );
  await PAGES[page]();
  // Every call carries the server-held key.
  expect(mocks.getServiceConnection.mock.calls.length).toBeGreaterThan(0);
  expect(mocks.getServiceConnection.mock.calls.every(([k]) => k === KEY)).toBe(
    true
  );
  return { search: sorted(search), getPriceSeries: sorted(getPriceSeries) };
}

const fixture = (page: Page) =>
  path.resolve(__dirname, `fixtures/price-series/${page}.loader-requests.json`);

let restoreClock: () => void;
const savedKey = process.env.FT_HOMEPAGE_API_KEY;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  process.env.FT_HOMEPAGE_API_KEY = KEY;
  mocks.search.mockReset();
  mocks.getPriceSeries.mockReset();
  mocks.getServiceConnection.mockClear();
});

afterEach(() => {
  restoreClock();
  if (savedKey === undefined) delete process.env.FT_HOMEPAGE_API_KEY;
  else process.env.FT_HOMEPAGE_API_KEY = savedKey;
});

describe.each(Object.keys(PAGES) as Page[])(
  "/free/%s loader's requests",
  (page) => {
    test("the recording exists (it is never written by this test)", () => {
      expect(() => readFileSync(fixture(page), "utf8")).not.toThrow();
    });

    test("match the recording made before the code samples", async () => {
      const recorded = JSON.parse(
        readFileSync(fixture(page), "utf8")
      ) as LoaderRequests;
      const requests = await loaderRequests(page);
      // Two tickers: one search and one GetPriceSeries each (sigma-moves's
      // chop panel shares the SPY read).
      expect(requests.search).toHaveLength(2);
      expect(requests.getPriceSeries).toHaveLength(2);
      expect(requests).toEqual(recorded);
    });
  }
);
