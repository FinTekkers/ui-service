/**
 * US-450: /data/prices shows a stock's or ETF's closes from
 * Security.GetPriceSeries, one per day: split-adjusted (PRICE_RETURN) by
 * default, as traded (RAW) with ?view=as-traded, behind a two-link
 * "Price view" switch. The as-of line and the table title name the view
 * showing. Bonds and other securities still read Price.Search, with no
 * switch. A failed series shows its error with no rows and never falls
 * back to the stored rows.
 *
 * The security lookups, the broker SecurityClient and the price Search
 * are stubbed; no call leaves the process.
 */
import { render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  BROKER: { url: "broker.sentinel:8085", credentials: { broker: true } },
  createPriceSearch: vi.fn(),
  FetchSecurity: vi.fn(),
  FetchSecurityUniverse: vi.fn(),
  getServiceConnection: vi.fn(),
  SecurityClient: vi.fn(),
  getPriceSeries: vi.fn(),
  newPlot: vi.fn(),
}));

vi.mock("$lib/security", () => ({
  FetchSecurity: mocks.FetchSecurity,
  FetchSecurityUniverse: mocks.FetchSecurityUniverse,
}));
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock("$lib/server/closes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/closes")>()),
  createPriceSearch: mocks.createPriceSearch,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({ SecurityClient: mocks.SecurityClient })
);
// Under Vitest, `svelte` resolves to its SSR build, whose onMount is a
// no-op; the page draws its chart in onMount, so use the real hook.
vi.mock("svelte", async (importOriginal) => {
  const internal = await import("svelte/internal");
  return {
    ...(await importOriginal<typeof import("svelte")>()),
    onMount: internal.onMount,
  };
});
vi.mock("plotly.js-dist", () => ({
  // US-525: the page draws through the shared PlotlyChart (Plotly.react).
  react: mocks.newPlot,
  purge: () => {},
  default: { react: mocks.newPlot, purge: () => {} },
}));

import { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { load } from "../routes/(authenticated)/data/prices/+page.server";
import PricesPage from "../routes/(authenticated)/data/prices/+page.svelte";
import { toDecimalProto } from "$lib/decimal";
import { fakeSearch, row } from "./helpers/fakePriceSearch";

const { PriceSeriesBasisProto, PriceSeriesProto, PriceSeriesPointProto } =
  price_series_pkg;

const KEY = "key-450";

function uuidHex(fill: number): string {
  return Buffer.from(
    new UUIDProto().setRawUuid(new Uint8Array(16).fill(fill)).serializeBinary()
  ).toString("hex");
}

const AAPL = {
  identifier: "AAPL",
  issuerName: "Apple Inc.",
  productType: "COMMON_STOCK",
  uuidHex: uuidHex(0x45),
};
const AAPL_ID = "45454545-4545-4545-4545-454545454545";
const BOND = {
  identifier: "91282CMM0",
  issuerName: "US Treasury",
  productType: "TREASURY_NOTE",
  couponRate: "4.25",
  uuidHex: uuidHex(0x46),
};

function point(date: string, value: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(value));
}

// AAPL around its 4-for-1 split (ex-date 2020-08-31) and on 18 Dec 2026,
// a day Price.Search holds twice. Out of date order on purpose.
const SERIES: Record<number, ReturnType<typeof point>[]> = {
  [PriceSeriesBasisProto.PRICE_RETURN]: [
    point("2020-08-31", "129.039993"),
    point("2026-12-18", "271.42"),
    point("2020-08-28", "124.80750275"),
    point("2026-12-17", "270.06"),
  ],
  [PriceSeriesBasisProto.RAW]: [
    point("2020-08-31", "129.039993"),
    point("2026-12-18", "271.42"),
    point("2020-08-28", "499.230011"),
    point("2026-12-17", "270.06"),
  ],
};

/** GetPriceSeries: one series per requested basis. */
function seriesResponse(request: PriceSeriesRequestProto) {
  return new PriceSeriesResponseProto().setSeriesList(
    request
      .getBasesList()
      .map((b) =>
        new PriceSeriesProto().setBasis(b).setPointsList(SERIES[b] ?? [])
      )
  );
}

function grpcError(code: number, details: string) {
  return Object.assign(new Error(`${code} ${details}`), { code, details });
}

function loadPage(query: string) {
  return load({
    locals: { user: { apiKey: KEY } },
    request: { url: `https://example.test/data/prices?${query}` },
  } as any);
}

function renderPage(data: Awaited<ReturnType<typeof load>>) {
  return render(PricesPage, {
    props: { data: { ...data, universe: Promise.resolve([]) } as any },
  });
}

function tableRows(container: HTMLElement): [string, string][] {
  return Array.from(container.querySelectorAll("tbody tr")).map((tr) => {
    const [date, price] = Array.from(tr.querySelectorAll("td")).map(
      (td) => td.textContent?.trim() ?? ""
    );
    return [date, price];
  });
}

function requestedBases(): number[][] {
  return mocks.getPriceSeries.mock.calls.map(([request]) =>
    (request as PriceSeriesRequestProto).getBasesList()
  );
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.FetchSecurity.mockReset().mockResolvedValue([AAPL]);
  mocks.FetchSecurityUniverse.mockReset().mockResolvedValue([]);
  mocks.getServiceConnection.mockReset().mockReturnValue(mocks.BROKER);
  mocks.getPriceSeries.mockReset().mockImplementation(seriesResponse);
  mocks.SecurityClient.mockReset().mockImplementation(() => ({
    getPriceSeries: (
      request: PriceSeriesRequestProto,
      cb: (err: unknown, response?: unknown) => void
    ) => {
      Promise.resolve()
        .then(() => mocks.getPriceSeries(request))
        .then(
          (response) => cb(null, response),
          (err) => cb(err)
        );
    },
  }));
  const fake = fakeSearch([
    row(Date.parse("2026-12-18T20:00:00Z") / 1000, "99.42", 1),
  ]);
  mocks.createPriceSearch.mockReset().mockImplementation(() => fake.search);
  // A drawn graph div carries .on, as the real Plotly sets it.
  mocks.newPlot.mockReset().mockImplementation(async (el: any) => {
    el.on = vi.fn();
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("metric 1: a stock's default view is split-adjusted, one row per date", () => {
  test("the loader asks GetPriceSeries for PRICE_RETURN only and returns one row per date, newest first", async () => {
    const data = await loadPage("type=ticker&id=AAPL");

    expect(data.priceError).toBe("");
    expect(data.view).toBe("split-adjusted");
    expect(data.viewSwitch).toBe(true);
    expect(requestedBases()).toEqual([[PriceSeriesBasisProto.PRICE_RETURN]]);
    const request = mocks.getPriceSeries.mock
      .calls[0][0] as PriceSeriesRequestProto;
    expect(UUID.fromUUIDProto(request.getSecurityId()!)?.toString()).toBe(
      AAPL_ID
    );
    expect(mocks.getServiceConnection).toHaveBeenCalledWith(KEY);
    expect(mocks.createPriceSearch).not.toHaveBeenCalled();

    const dates = data.prices.map((p) => p.date);
    expect(new Set(dates).size).toBe(dates.length);
    expect(dates).toEqual([
      "2026-12-18",
      "2026-12-17",
      "2020-08-31",
      "2020-08-28",
    ]);
    expect(data.prices.find((p) => p.date === "2020-08-28")?.price).toBe(
      124.80750275
    );
  });

  test("the table shows 124.81 on 2020-08-28 and 129.04 on 2020-08-31, each date once, and the chart gets the same values", async () => {
    const data = await loadPage("type=ticker&id=AAPL");
    const { container } = renderPage(data);

    const rows = tableRows(container);
    expect(rows).toEqual([
      ["2026-12-18", "271.42"],
      ["2026-12-17", "270.06"],
      ["2020-08-31", "129.04"],
      ["2020-08-28", "124.81"],
    ]);
    expect(container.querySelector("thead")?.textContent).toContain("Close");

    await waitFor(() => expect(mocks.newPlot).toHaveBeenCalledTimes(1));
    const [, traces] = mocks.newPlot.mock.calls[0];
    expect(traces[0].x).toEqual([
      "2020-08-28",
      "2020-08-31",
      "2026-12-17",
      "2026-12-18",
    ]);
    expect(traces[0].y).toEqual([124.80750275, 129.039993, 270.06, 271.42]);
  });

  test("the as-of line and the table title say split-adjusted, and that link is current", async () => {
    const { container } = renderPage(await loadPage("type=ticker&id=AAPL"));

    expect(container.querySelector(".as-of")?.textContent).toMatch(
      /Showing\s+split-adjusted closes\s+·\s+4\s+days/
    );
    // US-525: the table title is the card's heading.
    expect(
      screen.getByRole("heading", { name: "Daily closes · split-adjusted" })
    ).toBeTruthy();
    const group = screen.getByRole("group", { name: "Price view" });
    const adjusted = within(group).getByRole("link", {
      name: "Split-adjusted",
    });
    const asTraded = within(group).getByRole("link", { name: "As traded" });
    expect(adjusted.getAttribute("aria-current")).toBe("true");
    expect(asTraded.hasAttribute("aria-current")).toBe(false);
    expect(adjusted.getAttribute("href")).toBe(
      "/data/prices?type=ticker&id=AAPL"
    );
    expect(asTraded.getAttribute("href")).toBe(
      "/data/prices?type=ticker&id=AAPL&view=as-traded"
    );
  });

  test("an ETF takes the series path too", async () => {
    mocks.FetchSecurity.mockResolvedValue([
      { ...AAPL, identifier: "SPY", productType: "ETF" },
    ]);
    const data = await loadPage("type=ticker&id=SPY");
    expect(data.view).toBe("split-adjusted");
    expect(mocks.getPriceSeries).toHaveBeenCalledTimes(1);
    expect(mocks.createPriceSearch).not.toHaveBeenCalled();
  });
});

describe("metric 2: ?view=as-traded shows the as-traded closes", () => {
  test("RAW only; 499.23 on 2020-08-28 and 129.04 on 2020-08-31; both labels say as traded", async () => {
    const data = await loadPage("type=ticker&id=AAPL&view=as-traded");

    expect(data.view).toBe("as-traded");
    expect(requestedBases()).toEqual([[PriceSeriesBasisProto.RAW]]);
    expect(mocks.createPriceSearch).not.toHaveBeenCalled();

    const { container } = renderPage(data);
    const rows = tableRows(container);
    expect(rows).toContainEqual(["2020-08-28", "499.23"]);
    expect(rows).toContainEqual(["2020-08-31", "129.04"]);
    expect(new Set(rows.map(([d]) => d)).size).toBe(rows.length);

    expect(container.querySelector(".as-of")?.textContent).toMatch(
      /Showing\s+as-traded closes/
    );
    expect(
      screen.getByRole("heading", { name: "Daily closes · as traded" })
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/split-adjusted closes/);
    const group = screen.getByRole("group", { name: "Price view" });
    expect(
      within(group)
        .getByRole("link", { name: "As traded" })
        .getAttribute("aria-current")
    ).toBe("true");
    expect(
      within(group)
        .getByRole("link", { name: "Split-adjusted" })
        .hasAttribute("aria-current")
    ).toBe(false);
  });

  test("any other view value is split-adjusted", async () => {
    const data = await loadPage("type=ticker&id=AAPL&view=junk");
    expect(data.view).toBe("split-adjusted");
    expect(requestedBases()).toEqual([[PriceSeriesBasisProto.PRICE_RETURN]]);
  });
});

describe("metric 3: a bond still reads Price.Search, with no switch", () => {
  test.each([
    "type=cusip&id=91282CMM0",
    "type=cusip&id=91282CMM0&view=as-traded",
  ])(
    "%s: Price.Search, never GetPriceSeries, no switch or view label",
    async (query) => {
      mocks.FetchSecurity.mockResolvedValue([BOND]);
      const data = await loadPage(query);

      expect(mocks.createPriceSearch).toHaveBeenCalledWith(KEY);
      expect(mocks.getPriceSeries).not.toHaveBeenCalled();
      expect(mocks.SecurityClient).not.toHaveBeenCalled();
      expect(data.view).toBeNull();
      expect(data.viewSwitch).toBe(false);
      expect(data.prices).toEqual([
        expect.objectContaining({ date: "2026-12-18", price: 99.42 }),
      ]);

      const { container } = renderPage(data);
      expect(screen.queryByRole("group", { name: "Price view" })).toBeNull();
      expect(container.querySelector(".as-of")).toBeNull();
      // US-525: the card always has a heading; with no switch it names no
      // view.
      expect(
        screen.getByRole("heading", { name: "Daily closes" })
      ).toBeTruthy();
      expect(container.textContent).not.toMatch(/split-adjusted/);
      expect(container.textContent).not.toMatch(/as traded/);
      expect(tableRows(container)).toEqual([["2026-12-18", "99.420000"]]);
    }
  );
});

describe("guardrail 2: a failed series shows its error, never the stored rows", () => {
  test.each([
    [
      "split-adjusted",
      "type=ticker&id=AAPL",
      "Couldn't load split-adjusted closes for AAPL: broker down",
    ],
    [
      "as-traded",
      "type=ticker&id=AAPL&view=as-traded",
      "Couldn't load as-traded closes for AAPL: broker down",
    ],
  ])(
    "%s: UNAVAILABLE gives an error naming the view, no rows, the switch still shown",
    async (_, query, message) => {
      mocks.getPriceSeries.mockRejectedValue(grpcError(14, "broker down"));
      const data = await loadPage(query);

      expect(data.priceError).toBe(message);
      expect(data.prices).toEqual([]);
      expect(data.viewSwitch).toBe(true);
      expect(mocks.createPriceSearch).not.toHaveBeenCalled();

      const { container } = renderPage(data);
      expect(container.querySelector(".error-banner")?.textContent).toBe(
        message
      );
      expect(container.querySelectorAll("tbody tr")).toHaveLength(0);
      expect(screen.getByRole("group", { name: "Price view" })).toBeTruthy();
    }
  );

  test("NOT_FOUND gives 'No split-adjusted closes for AAPL', no rows, the switch still shown", async () => {
    mocks.getPriceSeries.mockRejectedValue(
      grpcError(5, "no closes in the range")
    );
    const data = await loadPage("type=ticker&id=AAPL");

    expect(data.priceError).toBe("No split-adjusted closes for AAPL");
    expect(data.prices).toEqual([]);
    expect(mocks.createPriceSearch).not.toHaveBeenCalled();

    const { container } = renderPage(data);
    expect(container.textContent).not.toMatch(/Couldn't load/);
    expect(container.querySelectorAll("tbody tr")).toHaveLength(0);
    expect(screen.getByRole("group", { name: "Price view" })).toBeTruthy();
  });

  test("a series with two points on one date is an error, not de-duplicated", async () => {
    mocks.getPriceSeries.mockResolvedValue(
      new PriceSeriesResponseProto().setSeriesList([
        new PriceSeriesProto()
          .setBasis(PriceSeriesBasisProto.PRICE_RETURN)
          .setPointsList([
            point("2026-12-18", "271.42"),
            point("2026-12-18", "270.11"),
          ]),
      ])
    );
    const data = await loadPage("type=ticker&id=AAPL");

    expect(data.priceError).toMatch(
      /^Couldn't load split-adjusted closes for AAPL: GetPriceSeries returned two split-adjusted points/
    );
    expect(data.prices).toEqual([]);
    expect(mocks.createPriceSearch).not.toHaveBeenCalled();
  });
});
