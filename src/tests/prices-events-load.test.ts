/**
 * US-460: /data/prices' load streams the chart's events, and the page
 * draws them. The security lookups, GetPriceSeries, the price Search,
 * SearchCorporateActions and RunCashflowSchedule are stubbed; the events
 * module, the cashflow-support check and the page are real. No call leaves
 * the process.
 */
import { render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

// Plain functions, not vi.fn() rejections: Vitest 0.34's spy reports a
// rejection it passes through as a failure even when the caller catches it.
const mocks = vi.hoisted(() => ({
  securities: [] as unknown[],
  versions: {} as Record<string, unknown>,
  versionError: null as Error | null,
  versionCalls: [] as unknown[][],
  actions: null as unknown,
  actionsError: null as Error | null,
  actionsCalls: [] as unknown[][],
  cashflowRows: [] as unknown[],
  cashflowError: null as Error | null,
  cashflowCalls: [] as unknown[][],
  cashflowGate: null as Promise<void> | null,
  priceSearch: null as unknown,
  getPriceSeries: null as unknown,
  // US-525: the page draws through the shared PlotlyChart (Plotly.react),
  // rebuilding the spec when the events land — no newPlot/addTraces.
  react: null as any,
  relayout: null as any,
  restyle: null as any,
}));

vi.mock("$lib/security", () => ({
  FetchSecurity: async () => mocks.securities,
  FetchSecurityUniverse: async () => [],
  fetchSecurityVersion: async (...args: unknown[]) => {
    mocks.versionCalls.push(args);
    if (mocks.versionError) throw mocks.versionError;
    return mocks.versions[args[0] as string];
  },
}));
vi.mock("$lib/server/corporate-actions", () => ({
  fetchCorporateActions: async (...args: unknown[]) => {
    mocks.actionsCalls.push(args);
    if (mocks.actionsError) throw mocks.actionsError;
    return mocks.actions;
  },
}));
vi.mock("$lib/valuation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/valuation")>()),
  RunCashflowSchedule: async (...args: unknown[]) => {
    mocks.cashflowCalls.push(args);
    if (mocks.cashflowGate) await mocks.cashflowGate;
    if (mocks.cashflowError) throw mocks.cashflowError;
    return mocks.cashflowRows;
  },
}));
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({
    url: "broker.sentinel:8085",
    credentials: {},
  }),
}));
vi.mock("$lib/server/closes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/closes")>()),
  createPriceSearch: () => mocks.priceSearch,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: function () {
      return {
        getPriceSeries: (request: unknown, cb: Function) => {
          Promise.resolve()
            .then(() => (mocks.getPriceSeries as Function)(request))
            .then(
              (response) => cb(null, response),
              (err) => cb(err)
            );
        },
      };
    },
  })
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
vi.mock("plotly.js-dist", () => {
  const plotly = {
    react: (...args: unknown[]) => mocks.react(...args),
    relayout: (...args: unknown[]) => mocks.relayout(...args),
    restyle: (...args: unknown[]) => mocks.restyle(...args),
    purge: () => {},
  };
  return { ...plotly, default: plotly };
});

import { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import type { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { toDecimalProto } from "$lib/decimal";
import type { CorporateActions } from "$lib/securityExtras";
import type { CashflowRow } from "$lib/valuation";
import { load } from "../routes/(authenticated)/data/prices/+page.server";
import PricesPage from "../routes/(authenticated)/data/prices/+page.svelte";
import { fakeSearch, row } from "./helpers/fakePriceSearch";
import { us417Proto } from "./helpers/us417Securities";
import { lookedUp } from "./fixtures/pricer-securities";

const { PriceSeriesProto, PriceSeriesPointProto } = price_series_pkg;

const KEY = "key-460";

function uuidHex(fill: number): string {
  return Buffer.from(
    new UUIDProto().setRawUuid(new Uint8Array(16).fill(fill)).serializeBinary()
  ).toString("hex");
}
const idOf = (fill: number) => {
  const h = fill.toString(16).padStart(2, "0").repeat(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(
    16,
    20
  )}-${h.slice(20)}`;
};

const cards = (fixedIncome: boolean) => ({
  fixedIncome,
  equity: !fixedIncome,
  cash: false,
});
const AAPL = {
  identifier: "AAPL",
  issuerName: "Apple Inc.",
  productType: "COMMON_STOCK",
  uuidHex: uuidHex(0x60),
  cards: cards(false),
};
const BTC = {
  identifier: "BTC",
  issuerName: "Bitcoin",
  productType: "CRYPTO",
  uuidHex: uuidHex(0x61),
  cards: { fixedIncome: false, equity: false, cash: false },
};
const INDEX = {
  identifier: "CPIAUCNS",
  issuerName: "BLS",
  productType: "INDEX",
  uuidHex: uuidHex(0x62),
  cards: { fixedIncome: false, equity: false, cash: false },
};
const BOND = {
  identifier: "91282CMM0",
  issuerName: "US Government",
  productType: "TREASURY_NOTE",
  couponRate: "4.625",
  uuidHex: uuidHex(0x63),
  cards: cards(true),
};
const BOND_ID = idOf(0x63);

const ACTIONS: CorporateActions = {
  dividends: [
    {
      uuid: null,
      exDate: "2026-11-10",
      amount: "0.26",
      currency: null,
      taxSplits: [],
    },
    {
      uuid: null,
      exDate: "2020-08-07",
      amount: null,
      currency: null,
      taxSplits: [],
    },
  ],
  splits: [{ exDate: "2020-08-31", from: "1.000000", to: "4.000000" }],
  sharesHeld: null,
};

const COUPONS: CashflowRow[] = [
  { date: "2025-08-15", coupon: true, fvAmount: "23.125000" },
  { date: "2026-02-15", coupon: true, fvAmount: "23.125000" },
  { date: "2026-08-15", coupon: true, fvAmount: "23.125000" },
  { date: "2027-02-15", coupon: true, fvAmount: "23.125000" },
  { date: "2035-02-15", coupon: false, fvAmount: "1000.0" },
];

function point(date: string, value: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(value));
}

function seriesResponse(request: PriceSeriesRequestProto) {
  return new PriceSeriesResponseProto().setSeriesList(
    request
      .getBasesList()
      .map((b) =>
        new PriceSeriesProto()
          .setBasis(b)
          .setPointsList([
            point("2020-08-03", "108.94"),
            point("2020-08-31", "129.04"),
            point("2026-12-21", "271.42"),
          ])
      )
  );
}

const OLDEST_S = Date.parse("2025-03-03T20:00:00Z") / 1000;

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

function priceRows(container: HTMLElement): string[] {
  return Array.from(
    container.querySelectorAll(
      '[aria-label="Daily closes"] tbody tr td:first-child'
    )
  ).map((td) => td.textContent?.trim() ?? "");
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.securities = [AAPL];
  mocks.versions = { [BOND_ID]: { security: {}, proto: us417Proto("bond") } };
  mocks.versionError = null;
  mocks.versionCalls = [];
  mocks.actions = ACTIONS;
  mocks.actionsError = null;
  mocks.actionsCalls = [];
  mocks.cashflowRows = COUPONS;
  mocks.cashflowError = null;
  mocks.cashflowCalls = [];
  mocks.cashflowGate = null;
  mocks.getPriceSeries = seriesResponse;
  mocks.priceSearch = fakeSearch([
    row(Date.parse("2026-12-21T20:00:00Z") / 1000, "97.7890625", 2),
    row(OLDEST_S, "99.1875000", 1),
  ]).search;
  mocks.react = vi.fn(async (el: any, traces: unknown[]) => {
    el.data = [...traces];
    el.layout = {};
    el.on = vi.fn();
  });
  mocks.relayout = vi.fn(async () => undefined);
  mocks.restyle = vi.fn(async () => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("metric 1: only stocks, ETFs and bonds get events", () => {
  test.each([
    ["BTC", BTC],
    ["an index", INDEX],
  ])("%s: events is null and nothing is read", async (_name, sec) => {
    mocks.securities = [sec];
    const data = await loadPage(`type=ticker&id=${sec.identifier}`);

    expect(data.prices.length).toBe(2);
    expect(data.streamed.events).toBeNull();
    expect(mocks.actionsCalls).toHaveLength(0);
    expect(mocks.versionCalls).toHaveLength(0);
    expect(mocks.cashflowCalls).toHaveLength(0);
  });

  test("BTC's page has no checkbox, legend or events table; the price table shows", async () => {
    mocks.securities = [BTC];
    const { container } = renderPage(await loadPage("type=ticker&id=BTC"));

    await waitFor(() => expect(mocks.react).toHaveBeenCalledTimes(1));
    expect(priceRows(container)).toEqual(["2026-12-21", "2025-03-03"]);
    expect(screen.queryByRole("checkbox", { name: "Show events" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Chart markers" })).toBeNull();
    expect(container.querySelector(".events-table")).toBeNull();
    expect(container.textContent).not.toMatch(/Dividend|Coupon/);
    // No events, so the spec never rebuilds: still one draw.
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.react).toHaveBeenCalledTimes(1);
  });

  test("a stock's dividends and splits show as markers, legend and table, newest first", async () => {
    const data = await loadPage("type=ticker&id=AAPL");
    expect(await data.streamed.events).toMatchObject({
      status: "ok",
      family: "corporate-actions",
      nextCoupon: null,
    });
    expect(mocks.actionsCalls).toEqual([[idOf(0x60), KEY]]);

    const { container } = renderPage(data);
    const box = await screen.findByRole("checkbox", { name: "Show events" });
    expect((box as HTMLInputElement).checked).toBe(true);
    const legend = screen.getByRole("list", { name: "Chart markers" });
    expect(
      within(legend)
        .getAllByRole("listitem")
        .map((li) => li.textContent?.replace(/\s+/g, " ").trim())
    ).toEqual(["D Dividend", "S Split"]);

    const table = screen.getByRole("table", { name: "Dividends and splits" });
    const cells = within(table)
      .getAllByRole("row")
      .slice(1)
      .map((r) =>
        Array.from(r.querySelectorAll("td")).map((td) => td.textContent?.trim())
      );
    expect(cells).toEqual([
      ["10 Nov 2026", "Dividend", "$0.26 per share"],
      ["31 Aug 2020", "Split", "4-for-1"],
      ["7 Aug 2020", "Dividend", "—"],
    ]);
    // The price table is unchanged.
    expect(priceRows(container)).toEqual([
      "2026-12-21",
      "2020-08-31",
      "2020-08-03",
    ]);

    // The markers: the spec carries the events trace on the strip axis;
    // the price trace as drawn. (One draw or two depends on whether the
    // events beat the Plotly import; the events draw is the one with two
    // traces either way.)
    await waitFor(() => {
      const draws = mocks.react.mock.calls.filter(
        ([, data]) => (data as unknown[]).length === 2
      );
      expect(draws.length).toBeGreaterThan(0);
    });
    const [, withEvents, layout] = mocks.react.mock.calls.find(
      ([, data]) => (data as unknown[]).length === 2
    ) as unknown[];
    expect(withEvents).toHaveLength(2);
    expect((withEvents as any[])[0].x).toEqual([
      "2020-08-03",
      "2020-08-31",
      "2026-12-21",
    ]);
    expect((withEvents as any[])[0].y).toEqual([108.94, 129.04, 271.42]);
    expect((withEvents as any[])[1]).toMatchObject({
      yaxis: "y2",
      text: ["D", "S", "D"],
      x: ["2026-11-10", "2020-08-31", "2020-08-07"],
      visible: true,
    });
    expect((layout as any).yaxis2).toMatchObject({
      anchor: "x",
      domain: [0, 0.1],
    });
    expect((layout as any).yaxis2.overlaying).toBeUndefined();
    expect((layout as any).yaxis.domain).toEqual([0.14, 1]);
    expect((layout as any).shapes).toHaveLength(1);
    expect((layout as any).shapes[0]).toMatchObject({
      x0: "2020-08-31",
      yref: "paper",
      visible: true,
    });

    // Unticking hides the marker trace and the split line; the table stays.
    mocks.relayout.mockClear();
    box.click();
    await waitFor(() =>
      expect(mocks.restyle).toHaveBeenCalledWith(
        expect.anything(),
        { visible: false },
        [1]
      )
    );
    expect(mocks.relayout).toHaveBeenCalledWith(expect.anything(), {
      "shapes[0].visible": false,
    });
    expect(
      screen.getByRole("table", { name: "Dividends and splits" })
    ).toBeTruthy();
  });
});

describe("metric 2: a bond's coupons from one valuation", () => {
  test("a fixed-coupon bond shows C markers, the next coupon and the table", async () => {
    // Today fixed at 23 Dec 2026; only Date is faked, timers stay real.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T15:00:00Z"));
    mocks.securities = [BOND];
    const data = await loadPage("type=cusip&id=91282CMM0");
    vi.useRealTimers();
    const ev: any = await data.streamed.events;
    expect(ev.status).toBe("ok");
    expect(ev.family).toBe("coupons");
    expect(ev.events.map((e: any) => e.date)).toEqual([
      "2026-08-15",
      "2026-02-15",
      "2025-08-15",
    ]);
    expect(ev.nextCoupon).toBe("Next coupon: 15 Feb 2027, $2.3125 per $100");

    renderPage(data);
    expect(
      await screen.findByText("Next coupon: 15 Feb 2027, $2.3125 per $100")
    ).toBeTruthy();
    const legend = screen.getByRole("list", { name: "Chart markers" });
    expect(legend.textContent?.replace(/\s+/g, " ").trim()).toBe("C Coupon");
    const table = screen.getByRole("table", { name: "Coupon payments" });
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getAllByText("$2.3125 per $100")).toHaveLength(3);
  });

  test("an MBS keeps the plain chart: null, with no valuation call", async () => {
    mocks.securities = [{ ...BOND, productType: "MBS" }];
    mocks.versions = { [BOND_ID]: { security: {}, proto: lookedUp("MBS") } };
    const data = await loadPage("type=cusip&id=91282CMM0");

    expect(await data.streamed.events).toBeNull();
    expect(mocks.versionCalls).toHaveLength(1);
    expect(mocks.cashflowCalls).toHaveLength(0);
  });
});

describe("metric 3: a failed events read leaves the prices and chart", () => {
  test.each([
    ["SearchCorporateActions", "Couldn't load dividends and splits"],
    ["Security/GetByIds", "Couldn't load coupon payments"],
    ["RunCashflowSchedule", "Couldn't load coupon payments"],
  ])("%s fails: resolves to %j", async (which, message) => {
    const failure = Object.assign(new Error("UNAVAILABLE: down"), {
      code: 14,
    });
    if (which === "SearchCorporateActions") mocks.actionsError = failure;
    else mocks.securities = [BOND];
    if (which === "Security/GetByIds") mocks.versionError = failure;
    if (which === "RunCashflowSchedule") mocks.cashflowError = failure;

    const data = await loadPage(
      which === "SearchCorporateActions"
        ? "type=ticker&id=AAPL"
        : "type=cusip&id=91282CMM0"
    );
    expect(data.priceError).toBe("");
    const pricesBefore = JSON.stringify(data.prices);
    await expect(data.streamed.events).resolves.toEqual({
      status: "error",
      message,
    });
    expect(JSON.stringify(data.prices)).toBe(pricesBefore);
    expect(data.prices.length).toBeGreaterThan(0);
  });

  test("the page shows the error line, the chart and the price table, and never says there are no events", async () => {
    mocks.actionsError = new Error("UNAVAILABLE: down");
    const { container } = renderPage(await loadPage("type=ticker&id=AAPL"));

    expect(
      await screen.findByText("Couldn't load dividends and splits")
    ).toBeTruthy();
    await waitFor(() => expect(mocks.react).toHaveBeenCalledTimes(1));
    expect(priceRows(container)).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: "Show events" })).toBeNull();
    expect(container.querySelector(".events-table")).toBeNull();
    expect(container.textContent).not.toMatch(
      /no (dividends|splits|coupons|events)/i
    );
    // A failed read draws nothing more: still one draw.
    await new Promise((r) => setTimeout(r, 0));
    expect(mocks.react).toHaveBeenCalledTimes(1);
  });

  test("no stored events: no checkbox, legend, table or no-events text", async () => {
    mocks.actions = { dividends: [], splits: [], sharesHeld: null };
    const data = await loadPage("type=ticker&id=AAPL");
    expect(await data.streamed.events).toMatchObject({
      status: "ok",
      events: [],
    });
    const { container } = renderPage(data);

    await waitFor(() => expect(mocks.react).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    expect(priceRows(container)).toHaveLength(3);
    expect(screen.queryByRole("checkbox", { name: "Show events" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Chart markers" })).toBeNull();
    expect(container.querySelector(".events-table")).toBeNull();
    expect(container.textContent).not.toMatch(
      /no (dividends|splits|coupons|events)/i
    );
    expect(mocks.react).toHaveBeenCalledTimes(1);
  });
});

describe("guardrail 3: prices first, at most one valuation call", () => {
  test("events is still pending when load returns; one call at the oldest price as stored, as of its date", async () => {
    let release!: () => void;
    mocks.cashflowGate = new Promise((r) => (release = r));
    mocks.securities = [BOND];

    const data = await loadPage("type=cusip&id=91282CMM0");
    expect(data.prices.map((p) => p.date)).toEqual([
      "2026-12-21",
      "2025-03-03",
    ]);
    expect(data.streamed.events).toBeInstanceOf(Promise);
    let settled = false;
    data.streamed.events!.then(() => (settled = true));
    await new Promise((r) => setTimeout(r, 20));
    expect(settled).toBe(false);

    release();
    expect((await data.streamed.events)?.status).toBe("ok");
    expect(mocks.versionCalls).toEqual([[BOND_ID, KEY]]);
    expect(mocks.cashflowCalls).toHaveLength(1);
    const [proto, price, apiKey, opts] = mocks.cashflowCalls[0] as [
      unknown,
      string,
      string,
      { asOf: ZonedDateTime }
    ];
    expect(proto).toBe((mocks.versions[BOND_ID] as any).proto);
    // The raw value, not Number("99.1875000").
    expect(price).toBe("99.1875000");
    expect(apiKey).toBe(KEY);
    expect(opts.asOf.toDateTime().toMillis()).toBe(OLDEST_S * 1000);
  });
});
