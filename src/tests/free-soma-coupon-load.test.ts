/**
 * US-505: /free/soma-coupon's server load
 * (src/routes/free/soma-coupon/+page.server.ts, via
 * src/lib/server/free-soma-coupon.ts).
 *
 * - Metric 3 (R10): a cold load makes the page's one data search
 *   (somaCouponSearch) and reads the two public series; past the caches'
 *   check interval it probes for a newer week instead of searching again.
 * - Metric 3 (R11): when the search fails, the route still renders its
 *   title, tabs and picker, and the card shows somaCouponUnavailable.
 * - No key: the card is unavailable and no call is made.
 *
 * The position search and the public reads are stubbed; nothing here
 * reaches the broker or the outside sites.
 */
import { render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { dateIn } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";
import { somaCouponUnavailable } from "$lib/free/soma";
import {
  loadSomaCouponPage,
  resetSomaCouponCache,
} from "$lib/server/free-soma-coupon";
import {
  SOMA_COUPON_FIELDS,
  SOMA_COUPON_MEASURES,
  SOMA_PROBE_FIELDS,
} from "$lib/server/requests/soma";
import { SOMA_LATEST_PROBE_MS } from "$lib/server/soma-cache";
import { resetRatesCaches, type FetchImpl } from "$lib/server/rates-public";
import { load as loadCoupon } from "../routes/free/soma-coupon/+page.server";
import CouponPage from "../routes/free/soma-coupon/+page.svelte";
import nyfedRates from "./fixtures/rates-nyfed-effr.json";
import fiscalRates from "./fixtures/rates-fiscal-debt.json";
import type { SomaCouponTrade } from "./fixtures/soma-coupon-data";
import { somaCouponPositionsOf } from "./helpers/somaCoupon";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

const SENTINEL = "sentinel-homepage-key-505";
// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-11-05T15:00:00Z");
const LATEST_WEEK = "2026-11-04";

// Two notes held for years: the control load's card draws.
const CONTROL_TRADES: SomaCouponTrade[] = [
  {
    tradeDate: "2019-01-02",
    productType: "TREASURY_NOTE",
    cusip: "500L00001",
    maturityDate: "2030-01-15",
    couponPct: "2.00",
    directedQuantity: "100",
  },
  {
    tradeDate: "2020-01-02",
    productType: "TREASURY_NOTE",
    cusip: "500L00002",
    maturityDate: "2030-01-15",
    couponPct: "3.00",
    directedQuantity: "100",
  },
];

/** The recorded public series, answered by URL, recording its calls. */
function stubRates() {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify(
          url.includes("avg_interest_rates") ? fiscalRates : nyfedRates
        ),
    };
  }) as unknown as FetchImpl;
  return { calls, fetchImpl };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.searchPositions.mockReset();
  mocks.goto.mockReset();
  resetSomaCouponCache();
  resetRatesCaches();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetSomaCouponCache();
  resetRatesCaches();
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe("metric 3 (R10): the coupon load's searches", () => {
  test("a cold load makes the one coupon search and reads the two public series; past the check interval it probes instead", async () => {
    const control = somaCouponPositionsOf(CONTROL_TRADES);
    // The probe reads trade dates off the same rows: nothing newer.
    mocks.searchPositions.mockResolvedValue(control);
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const { calls, fetchImpl } = stubRates();

    const cold = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect(cold.asOf).toBe(LATEST_WEEK);
    const coupon = await cold.streamed.coupon;
    if (!coupon.ok) throw new Error(coupon.message);
    expect(coupon.data.fed.length).toBeGreaterThan(0);
    expect(mocks.searchPositions).toHaveBeenCalledTimes(1);
    const [request, key] = mocks.searchPositions.mock.calls[0];
    expect(key).toBe(SENTINEL);
    expect(request.getFieldsList()).toEqual(SOMA_COUPON_FIELDS);
    expect(request.getFieldsList()).toEqual([
      FieldProto.TRADE_DATE,
      FieldProto.PRODUCT_TYPE,
      FieldProto.SECURITY,
    ]);
    expect(request.getMeasuresList()).toEqual(SOMA_COUPON_MEASURES);
    expect(request.getMeasuresList()).toEqual([
      MeasureProto.DIRECTED_QUANTITY,
    ]);
    expect(dateIn(request.getAsOf()!)).toBe(LATEST_WEEK);
    expect(calls).toHaveLength(2);
    expect(calls.join(" ")).toContain("/effr/");
    expect(calls.join(" ")).toContain("avg_interest_rates");

    const later = new Date(NOW.getTime() + SOMA_LATEST_PROBE_MS + 60_000);
    vi.setSystemTime(later);
    const warm = loadSomaCouponPage(SENTINEL, null, later, fetchImpl);
    const held = await warm.streamed.coupon;
    expect(held.ok).toBe(true);
    // The probe only: the cached weeks are served, the public series too.
    expect(mocks.searchPositions).toHaveBeenCalledTimes(2);
    expect(mocks.searchPositions.mock.calls[1][0].getFieldsList()).toEqual(
      SOMA_PROBE_FIELDS
    );
    expect(calls).toHaveLength(2);
  });

  test("with no key the card is unavailable and no search or public read starts", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("must not be called");
    }) as unknown as FetchImpl;
    const data = loadSomaCouponPage(undefined, null, NOW, fetchImpl);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await data.streamed.coupon).toEqual({
      ok: false,
      message: somaCouponUnavailable("Nov 4, 2026"),
    });
  });

  test("the route reads FT_HOMEPAGE_API_KEY when called and snaps ?asOf= to its week", async () => {
    mocks.searchPositions.mockResolvedValue(
      somaCouponPositionsOf(CONTROL_TRADES)
    );
    // The route uses the global fetch for the public series: stub it so
    // the test reaches nothing outside.
    vi.stubGlobal("fetch", stubRates().fetchImpl);
    process.env.FT_HOMEPAGE_API_KEY = ` ${SENTINEL} `;
    const data = await loadCoupon({
      url: new URL("http://localhost/free/soma-coupon?asOf=2026-10-16"),
    });
    // A Friday: the page shows its week's Wednesday.
    expect(data.asOf).toBe("2026-10-14");
    expect(mocks.searchPositions.mock.calls[0][1]).toBe(SENTINEL);
  });
});

describe("metric 3 (R11): the coupon search fails", () => {
  test("the page still opens: the title, tabs and picker show, and the card shows its error", async () => {
    mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE"));
    const { fetchImpl } = stubRates();
    const data = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect(await data.streamed.coupon).toEqual({
      ok: false,
      message: somaCouponUnavailable("Nov 4, 2026"),
    });

    const { container } = render(CouponPage, { props: { data } });
    await tick();
    await tick();
    expect(
      screen.getByRole("heading", {
        name: "Federal Reserve SOMA average coupon",
      })
    ).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "SOMA pages" });
    expect(
      within(tabs).getByRole("link", { name: "Average coupon" })
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Business date")).toBeTruthy();
    const card = screen.getByRole("region", {
      name: "What the Fed's Treasury debt pays",
    });
    expect(card.textContent).toContain(somaCouponUnavailable("Nov 4, 2026"));
    expect(container.querySelector("[data-testid=coupon-plot]")).toBeNull();
  });
});
