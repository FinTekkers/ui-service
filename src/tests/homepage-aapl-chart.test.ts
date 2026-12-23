/**
 * US-250: the homepage "Live from the price service" chart. The loader
 * (src/routes/+page.server.ts) fetches AAPL's daily closes with the
 * server-held FT_HOMEPAGE_API_KEY, never the visitor's key, and the page
 * draws them oldest first or shows the empty state.
 *
 * US-450: the closes are AAPL's split-adjusted (PRICE_RETURN) series from
 * Security.GetPriceSeries, never the stored Price.Search rows, so there is
 * no false drop at the 31 Aug 2020 4-for-1 split.
 *
 * The security search and the broker SecurityClient are stubbed; the e2e
 * journey in tests/e2e/home-sections.spec.ts covers the real backend.
 */
import { render, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  FetchSecurity: vi.fn(),
  FetchSecurityUniverse: vi.fn(),
  BROKER: { url: "broker.sentinel:8085", credentials: { broker: true } },
  getServiceConnection: vi.fn(),
  PriceClient: vi.fn(),
  SecurityClient: vi.fn(),
  getPriceSeries: vi.fn(),
  SecurityService: vi.fn(),
  newPlot: vi.fn(),
}));

vi.mock("$lib/security", () => ({
  FetchSecurity: mocks.FetchSecurity,
  FetchSecurityUniverse: mocks.FetchSecurityUniverse,
}));
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  () => ({ PriceClient: mocks.PriceClient })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({ SecurityClient: mocks.SecurityClient })
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  () => ({ SecurityService: mocks.SecurityService })
);
// Under Vitest, `svelte` resolves to its SSR build, whose onMount is a
// no-op; GraphSection draws in onMount, so use the real lifecycle hooks.
vi.mock("svelte", async (importOriginal) => {
  const internal = await import("svelte/internal");
  return {
    ...(await importOriginal<typeof import("svelte")>()),
    onMount: internal.onMount,
    afterUpdate: internal.afterUpdate,
  };
});
// GraphSection calls newPlot on the dynamic import's namespace.
vi.mock("plotly.js-dist", () => ({
  newPlot: mocks.newPlot,
  default: { newPlot: mocks.newPlot },
}));

import { load } from "../routes/+page.server";
import HomePage from "../routes/+page.svelte";
import LiveData from "../components/home/LiveData.svelte";
import { toDecimalProto } from "$lib/decimal";
import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";

const { PriceSeriesBasisProto, PriceSeriesProto, PriceSeriesPointProto } =
  price_series_pkg;

const SENTINEL = "sentinel-homepage-key-xyz";
const VISITOR_KEY = "visitor-key";
const AAPL = {
  identifier: "AAPL",
  uuidHex: "0a10c0ffee",
  uuidStr: "0a10c0ff-ee00-4000-8000-000000000001",
};

function point(date: string, close: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(close));
}

/** A GetPriceSeries response holding one PRICE_RETURN series. */
function priceReturn(points: ReturnType<typeof point>[]) {
  return new PriceSeriesResponseProto().setSeriesList([
    new PriceSeriesProto()
      .setBasis(PriceSeriesBasisProto.PRICE_RETURN)
      .setPointsList(points),
  ]);
}

// Shuffled on purpose: the reader must sort, not just reverse. The 2020
// values are AAPL's split-adjusted closes around the 31 Aug 2020 split.
const SHUFFLED = [
  point("2020-08-31", "129.039993"),
  point("2026-10-13", "247.66"),
  point("2020-08-28", "124.80750275"),
  point("2026-07-01", "214.2"),
];
const SORTED_DATES = ["2020-08-28", "2020-08-31", "2026-07-01", "2026-10-13"];
const SORTED_CLOSES = [124.80750275, 129.039993, 214.2, 247.66];

type LoadEvent = { locals?: { user?: { apiKey: string } } };
const loggedOut: LoadEvent = {};
const signedIn: LoadEvent = { locals: { user: { apiKey: VISITOR_KEY } } };

function callLoad(event: LoadEvent = loggedOut) {
  // The loader takes no arguments; the event proves nothing from it is read.
  return (load as (e: LoadEvent) => ReturnType<typeof load>)(event);
}

function renderHome(data: Awaited<ReturnType<typeof load>>) {
  return render(HomePage, { props: { data: data as any } });
}

function expectEmptyState(container: HTMLElement) {
  const live = container.querySelector('[data-section="live"]')!;
  expect(live.querySelector(".empty")).not.toBeNull();
  expect(live.querySelector("#plot")).toBeNull();
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
  mocks.FetchSecurity.mockResolvedValue([AAPL]);
  mocks.getPriceSeries.mockResolvedValue(priceReturn(SHUFFLED));
  mocks.getServiceConnection.mockReturnValue(mocks.BROKER);
  mocks.SecurityClient.mockImplementation(() => ({
    getPriceSeries: (
      request: PriceSeriesRequestProto,
      cb: (err: unknown, response?: unknown) => void
    ) => {
      Promise.resolve(mocks.getPriceSeries(request)).then(
        (response) => cb(null, response),
        (err) => cb(err)
      );
    },
  }));
});

afterEach(() => {
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe("homepage AAPL chart, logged out", () => {
  test("draws exactly N closes, oldest to newest", async () => {
    const data = await callLoad();
    expect(data.closes).toHaveLength(SHUFFLED.length);

    renderHome(data);
    await waitFor(() => expect(mocks.newPlot).toHaveBeenCalledTimes(1));
    const [target, traces] = mocks.newPlot.mock.calls[0];
    expect(target).toBe("plot");
    expect(traces).toHaveLength(1);
    expect(traces[0].x).toEqual(SORTED_DATES);
    expect(traces[0].y).toEqual(SORTED_CLOSES);
  });

  test("US-450 metric 4: the split-adjusted close, 124.80750275 on 2020-08-28", async () => {
    const data = await callLoad();
    expect(data.closes).toContainEqual({
      date: "2020-08-28",
      close: 124.80750275,
    });
    expect(data.closes).toContainEqual({
      date: "2020-08-31",
      close: 129.039993,
    });
  });

  test("one GetPriceSeries call for PRICE_RETURN with FT_HOMEPAGE_API_KEY, no Price.Search, no universe load, key not in the data", async () => {
    const data = await callLoad();

    expect(mocks.FetchSecurity).toHaveBeenCalledTimes(1);
    const args = mocks.FetchSecurity.mock.calls[0];
    expect(args.slice(2, 4)).toEqual(["AAPL", "EXCH_TICKER"]);
    expect(args[6]).toBe(SENTINEL);
    expect(mocks.getServiceConnection).toHaveBeenCalledTimes(1);
    expect(mocks.getServiceConnection).toHaveBeenCalledWith(SENTINEL);
    expect(mocks.SecurityClient).toHaveBeenCalledTimes(1);
    expect(mocks.getPriceSeries).toHaveBeenCalledTimes(1);
    const request = mocks.getPriceSeries.mock
      .calls[0][0] as PriceSeriesRequestProto;
    expect(UUID.fromUUIDProto(request.getSecurityId()!)?.toString()).toBe(
      AAPL.uuidStr
    );
    expect(request.getBasesList()).toEqual([
      PriceSeriesBasisProto.PRICE_RETURN,
    ]);
    expect(mocks.PriceClient).not.toHaveBeenCalled();
    expect(mocks.SecurityService).not.toHaveBeenCalled();
    expect(mocks.FetchSecurityUniverse).not.toHaveBeenCalled();

    expect(JSON.stringify(data)).not.toContain(SENTINEL);
    const { container } = renderHome(data);
    expect(container.innerHTML).not.toContain(SENTINEL);
  });

  test.each([
    [
      "GetPriceSeries rejects",
      () =>
        mocks.getPriceSeries.mockRejectedValue(
          Object.assign(new Error("14 UNAVAILABLE"), { code: 14 })
        ),
    ],
    [
      "GetPriceSeries finds no closes (NOT_FOUND)",
      () =>
        mocks.getPriceSeries.mockRejectedValue(
          Object.assign(new Error("5 NOT_FOUND: no closes"), { code: 5 })
        ),
    ],
    [
      "the series has no points",
      () => mocks.getPriceSeries.mockResolvedValue(priceReturn([])),
    ],
  ])(
    "empty state, and no Price.Search fallback, when %s",
    async (_, arrange) => {
      arrange();
      const data = await callLoad();
      expect(data).toEqual({ closes: [] });
      expect(mocks.PriceClient).not.toHaveBeenCalled();
      expectEmptyState(renderHome(data).container);
    }
  );

  test.each([
    [
      "the AAPL lookup rejects",
      () =>
        mocks.FetchSecurity.mockRejectedValue(new Error("16 UNAUTHENTICATED")),
    ],
    [
      "no AAPL match has a UUID",
      () => mocks.FetchSecurity.mockResolvedValue([{ identifier: "AAPL" }]),
    ],
  ])("empty state, and no series read, when %s", async (_, arrange) => {
    arrange();
    const data = await callLoad();
    expect(data).toEqual({ closes: [] });
    expect(mocks.getPriceSeries).not.toHaveBeenCalled();
    expectEmptyState(renderHome(data).container);
  });
});

describe("homepage AAPL chart, signed in", () => {
  test("uses FT_HOMEPAGE_API_KEY, never the visitor's key", async () => {
    const data = await callLoad(signedIn);
    expect(data.closes).toHaveLength(SHUFFLED.length);
    expect(mocks.FetchSecurity.mock.calls[0][6]).toBe(SENTINEL);
    expect(mocks.getServiceConnection).toHaveBeenCalledWith(SENTINEL);
    const allArgs = JSON.stringify([
      mocks.FetchSecurity.mock.calls,
      mocks.getServiceConnection.mock.calls,
    ]);
    expect(allArgs).not.toContain(VISITOR_KEY);
  });

  test("FT_HOMEPAGE_API_KEY unset: empty state and no calls at all", async () => {
    delete process.env.FT_HOMEPAGE_API_KEY;
    const data = await callLoad(signedIn);
    expect(data).toEqual({ closes: [] });
    expect(mocks.FetchSecurity).not.toHaveBeenCalled();
    expect(mocks.SecurityClient).not.toHaveBeenCalled();
    expect(mocks.getPriceSeries).not.toHaveBeenCalled();
    expectEmptyState(renderHome(data).container);
  });
});

describe("LiveData copy", () => {
  test.each([
    ["with closes", [{ date: "2026-10-13", close: 247.66 }]],
    ["empty", []],
  ])("mentions AAPL, not SOMA (%s)", (_, data) => {
    const { container } = render(LiveData, { props: { data } });
    const live = container.querySelector('[data-section="live"]')!;
    for (const selector of [".eyebrow", "h2", ".lead", ".card-head .title"]) {
      expect(live.querySelector(selector)?.textContent).toMatch(/AAPL/);
    }
    expect(live.textContent).not.toMatch(/SOMA/);
    expect(live.querySelector('a[href="/login"]')).toBeNull();
    expect(live.textContent).not.toMatch(/sign in/i);
  });
});
