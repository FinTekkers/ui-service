/**
 * US-413: the curve pages read each constituent's market price for the
 * requested date through ledger-models' marketPriceDecimal (LM-632): the
 * bid/ask mid, else one side, else `price`. A date with no stored price
 * shows as missing, never an earlier day's price.
 *
 * Only the index resolver, the security bodies and PriceClient.search are
 * stubbed. The price rows are real PriceProtos. They are stamped at 22:30Z,
 * after the route's T12:00 as-of, so the old on-or-before read would also
 * have skipped a same-day row that has a `price`. (The stored FedInvest rows
 * for 912810UY2 are stamped 00:00Z; their 12-18 row has no `price`, which is
 * how the old price-only read fell back to 12-17.)
 */
import { render } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  /** Price rows by security UUID string. */
  rows: {} as Record<string, unknown[]>,
  constituentCalls: 0,
}));

// Plain functions, not vi.fn(): afterEach's restoreAllMocks would reset them.
vi.mock("plotly.js-dist", () => ({ default: { newPlot: () => {} } }));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));

vi.mock("$lib/runCurve", () => ({
  runCurveParYieldsByTenor: async () => new Map(),
}));

vi.mock("$lib/indexLookthrough", async () => {
  const { securities } = await import("./fixtures/treasury-curve-constituents");
  return {
    TREASURY_CURVE_INDEX_UUID: "8a6dba91-832a-501c-8d78-dc887e3acb30",
    fetchIndexConstituentUuids: async () => {
      mocks.constituentCalls++;
      return securities().map((s) => s.getID().toString());
    },
    fetchSecuritiesByUuids: async () => securities(),
  };
});

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    const { UUID } = await import(
      "@fintekkers/ledger-models/node/wrappers/models/utils/uuid"
    );
    return {
      PriceClient: function () {
        return {
          search: (request: any) => {
            const stream = new EventEmitter();
            setTimeout(() => {
              const bytes = Buffer.from(request.serializeBinary());
              const uuid = Object.keys(mocks.rows).find((u) =>
                bytes.includes(Buffer.from(UUID.fromString(u)))
              );
              stream.emit("data", {
                getPriceResponseList: () => (uuid ? mocks.rows[uuid] : []),
              });
              stream.emit("end");
            }, 0);
            return stream;
          },
        };
      },
    };
  }
);

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: function () {
      return {
        runCurve: (_req: unknown, cb: (err: Error) => void) =>
          cb(new Error("RunCurve not under test")),
      };
    },
  })
);

import {
  CONSTITUENTS,
  THIRTY_YEAR,
  TWENTY_YEAR,
  priceRow,
} from "./fixtures/treasury-curve-constituents";
import { load as treasuryCurveLoad } from "../routes/(authenticated)/data/treasury_curve/+page.server";
import { load as curvesLoad } from "../routes/(authenticated)/data/curves/+page.server";
import TreasuryCurvePage from "../routes/(authenticated)/data/treasury_curve/+page.svelte";
import {
  findLatestBuildableDate,
  loadTreasuryCurveBundle,
} from "$lib/treasuryCurveData";

const locals = { user: { apiKey: "key-413" } } as any;

function loadTreasuryCurve(date: string) {
  return treasuryCurveLoad({
    url: new URL(`https://example.test/data/treasury_curve?date=${date}`),
    locals,
  });
}

/** 912810UY2's sides as stored for 12-17 (flat 100 end-of-day) and 12-18 (quotes only). */
function thirtyYearRows() {
  return [
    priceRow("2026-12-17", { price: "100.0" }),
    priceRow("2026-12-18", { bid: "100.0", ask: "100.015625" }),
  ];
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-22T15:00:00Z"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.rows = {};
  mocks.constituentCalls = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("/data/treasury_curve reads the market price on the requested date", () => {
  test("2026-12-18: the 30Y shows the bid/ask mid, not the 12-17 price or 100", async () => {
    mocks.rows[THIRTY_YEAR.uuid] = thirtyYearRows();

    const data = await loadTreasuryCurve("2026-12-18");

    expect(data.selectedDate).toBe("2026-12-18");
    const row = data.curveData.find((r) => r.tenor === "30Y");
    expect(row?.cusip).toBe("912810UY2");
    expect(row?.cleanPrice).toBe(100.0078125);
    expect(row?.cleanPrice).not.toBe(100);
  });

  test("a constituent priced on 12-17 only is missing on 12-18, not borrowed", async () => {
    mocks.rows[THIRTY_YEAR.uuid] = thirtyYearRows();
    mocks.rows[TWENTY_YEAR.uuid] = [
      priceRow("2026-12-17", { price: "101.5", bid: "101.5", ask: "101.5625" }),
    ];

    const data = await loadTreasuryCurve("2026-12-18");
    expect(data.curveData.find((r) => r.tenor === "20Y")?.cleanPrice).toBe(
      null
    );

    const bundle = await loadTreasuryCurveBundle(
      new Date("2026-12-18T12:00:00Z")
    );
    expect(bundle.pricedCount).toBe(1);
    expect(
      bundle.constituents.find((c) => c.tenor === "20Y")?.cleanPrice
    ).toBeNull();
  });

  test("the page shows — in the 30Y price cell when 12-18 has no price", async () => {
    mocks.rows[THIRTY_YEAR.uuid] = [priceRow("2026-12-17", { price: "100.0" })];

    const data = await loadTreasuryCurve("2026-12-18");
    const { container } = render(TreasuryCurvePage, { props: { data } });

    const row = [...container.querySelectorAll("tbody tr")].find(
      (tr) => tr.querySelector("td")?.textContent?.trim() === "30Y"
    );
    expect(row).toBeTruthy();
    expect(row?.querySelector(".price-cell")?.textContent?.trim()).toBe("—");
  });
});

describe("/data/curves keeps a missing price missing", () => {
  test("12-17-only constituent: warned on 12-18, and 12-18 is not fully priced", async () => {
    vi.setSystemTime(new Date("2026-12-18T23:00:00Z"));
    for (const c of CONSTITUENTS) {
      mocks.rows[c.uuid] = [
        priceRow("2026-12-17", { bid: "99.5", ask: "99.5625" }),
        priceRow("2026-12-18", { bid: "99.5", ask: "99.5625" }),
      ];
    }
    mocks.rows[TWENTY_YEAR.uuid] = [
      priceRow("2026-12-17", { bid: "101.5", ask: "101.5625" }),
    ];

    const data = await curvesLoad({
      url: new URL("https://example.test/data/curves?asof=2026-12-18"),
      locals,
    });

    expect(data.curveDate).toBe("2026-12-18");
    expect(data.warnings).toContain(
      `No price available for ${TWENTY_YEAR.cusip} (20Y)`
    );
    expect(data.warnings[0]).toBe(
      "Curve has 10/11 priced constituents — latest fully-priced date is 2026-12-17."
    );
    expect(data.latestBuildableDate).toBe("2026-12-17");
  });

  test("no exact-date match anywhere: the scan stops after maxDaysBack + 1 days", async () => {
    // Prices exist, but only after the seed: none is on a scanned date.
    for (const c of CONSTITUENTS) {
      mocks.rows[c.uuid] = [priceRow("2026-12-21", { bid: "99.5" })];
    }

    const latest = await findLatestBuildableDate(
      new Date("2026-12-20T12:00:00Z"),
      5
    );

    expect(latest.scannedDays).toBe(6);
    expect(mocks.constituentCalls).toBe(6);
    expect(latest.bundle?.fullyPriced).toBe(false);
    expect(latest.bundle?.pricedCount).toBe(0);
  });
});
