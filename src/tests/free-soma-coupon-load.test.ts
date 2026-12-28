/**
 * US-507: /free/soma-coupon's server load
 * (src/routes/free/soma-coupon/+page.server.ts, via
 * src/lib/server/free-soma-coupon.ts).
 *
 * - Guardrail 2: the trades load makes the page's one Transaction search
 *   (somaTransactionRequest) and never the Position search; two page
 *   loads in one SOMA week make one searchTransactions call, and a new
 *   week makes a second.
 * - Guardrail 1 (read only): the fetch takes only a Transaction search
 *   and a security lookup, and calls nothing else; the price it reads is
 *   the trade's own raw price, never a quote.
 * - Metric 3 (loader level): when the search fails, the route still
 *   renders its title, tabs and picker, and the card shows
 *   somaBookYieldUnavailable. The HTTP-level cases live in
 *   tests/e2e/free-soma-notes.spec.ts.
 * - No key: the card is unavailable and no call is made.
 *
 * The Transaction search, the security lookup and the public reads are
 * stubbed; nothing here reaches the broker or the outside sites.
 */
import { render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  searchTransactions: vi.fn(),
  fetchSomaLatestTrade: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$lib/server/income", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  searchTransactions: mocks.searchTransactions,
}));
vi.mock("$lib/server/free-soma", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  fetchSomaLatestTrade: mocks.fetchSomaLatestTrade,
}));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";

const { FieldProto } = field_pkg;
import { somaBookYieldUnavailable } from "$lib/free/soma";
import {
  fetchSomaBookYieldWeeks,
  loadSomaCouponPage,
  resetSomaBookYieldCache,
  somaTradeRowOf,
  SOMA_GETBYIDS_CHUNK,
  type SomaBookYieldDeps,
} from "$lib/server/free-soma-coupon";
import {
  SOMA_PORTFOLIO_NAME,
  SOMA_TRANSACTIONS_LIMIT,
  somaTransactionRequest,
} from "$lib/server/requests/soma";
import { resetRatesCaches, type FetchImpl } from "$lib/server/rates-public";
import { load as loadCoupon } from "../routes/free/soma-coupon/+page.server";
import CouponPage from "../routes/free/soma-coupon/+page.svelte";
import nyfedRates from "./fixtures/rates-nyfed-effr.json";
import fiscalRates from "./fixtures/rates-fiscal-debt.json";
import type { SomaTradeTransaction } from "./fixtures/soma-coupon-data";
import {
  SOMA_TRADE_LM,
  somaTradeRowsOf,
  somaTradeSecurityOf,
  somaTradeTransactionsOf,
} from "./helpers/somaCoupon";

const SENTINEL = "sentinel-homepage-key-507";
// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-11-05T15:00:00Z");
const LATEST_WEEK = "2026-11-04";

// Two notes held for years: the control load's card draws.
const CONTROL_TRADES: SomaTradeTransaction[] = [
  {
    tradeDate: "2019-01-02",
    transactionType: "BUY",
    productType: "TREASURY_NOTE",
    cusip: "500L00001",
    maturityDate: "2030-01-15",
    couponPct: "2.00",
    price: "99.00",
    quantity: "100",
  },
  {
    tradeDate: "2020-01-02",
    transactionType: "BUY",
    productType: "TREASURY_NOTE",
    cusip: "500L00002",
    maturityDate: "2030-01-15",
    couponPct: "3.00",
    price: "101.00",
    quantity: "100",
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
  mocks.searchTransactions.mockReset();
  mocks.fetchSomaLatestTrade.mockReset();
  mocks.fetchSomaLatestTrade.mockResolvedValue(null);
  mocks.goto.mockReset();
  resetSomaBookYieldCache();
  resetRatesCaches();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetSomaBookYieldCache();
  resetRatesCaches();
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe("guardrail 2: the book-yield load's one search", () => {
  test("a cold load makes the one Transaction search and reads the two public series; a second load in the week makes no new search", async () => {
    mocks.searchTransactions.mockResolvedValue(
      somaTradeTransactionsOf(CONTROL_TRADES)
    );
    const { calls, fetchImpl } = stubRates();

    const cold = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect(cold.asOf).toBe(LATEST_WEEK);
    const bookYield = await cold.streamed.bookYield;
    if (!bookYield.ok) throw new Error(bookYield.message);
    expect(bookYield.data.fed.length).toBeGreaterThan(0);
    expect(mocks.searchTransactions).toHaveBeenCalledTimes(1);
    const [request, key] = mocks.searchTransactions.mock.calls[0] as [
      ReturnType<typeof somaTransactionRequest>,
      string,
    ];
    expect(key).toBe(SENTINEL);
    const expected = somaTransactionRequest(LATEST_WEEK);
    expect(request.getSearchTransactionInput()!.toObject()).toEqual(
      expected.getSearchTransactionInput()!.toObject()
    );
    expect(request.getAsOf()!.toObject()).toEqual(
      expected.getAsOf()!.toObject()
    );
    expect(request.getLimit()).toBe(SOMA_TRANSACTIONS_LIMIT);
    expect(calls).toHaveLength(2);
    expect(calls.join(" ")).toContain("/effr/");
    expect(calls.join(" ")).toContain("avg_interest_rates");
    // The trades load never searches positions: no position search runs
    // on this path at all.
    expect(mocks.searchPositions).not.toHaveBeenCalled();

    const warm = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    const held = await warm.streamed.bookYield;
    expect(held.ok).toBe(true);
    expect(mocks.searchTransactions).toHaveBeenCalledTimes(1);
    expect(mocks.fetchSomaLatestTrade).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  test("in a new week the probe's newer trade date makes a second search", async () => {
    mocks.searchTransactions.mockResolvedValue(
      somaTradeTransactionsOf(CONTROL_TRADES)
    );
    const { fetchImpl } = stubRates();
    const cold = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect((await cold.streamed.bookYield).ok).toBe(true);
    expect(mocks.searchTransactions).toHaveBeenCalledTimes(1);

    // A week later the probe finds a newer SOMA trade date.
    mocks.fetchSomaLatestTrade.mockResolvedValue("2026-11-11");
    const nextWeek = new Date(NOW.getTime() + 7 * 24 * 60 * 60_000);
    vi.setSystemTime(nextWeek);
    const warm = loadSomaCouponPage(SENTINEL, null, nextWeek, fetchImpl);
    expect((await warm.streamed.bookYield).ok).toBe(true);
    expect(mocks.fetchSomaLatestTrade).toHaveBeenCalledTimes(1);
    expect(mocks.searchTransactions).toHaveBeenCalledTimes(2);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
  });

  test("with no key the card is unavailable and no search or public read starts", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("must not be called");
    }) as unknown as FetchImpl;
    const data = loadSomaCouponPage(undefined, null, NOW, fetchImpl);
    expect(mocks.searchTransactions).not.toHaveBeenCalled();
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await data.streamed.bookYield).toEqual({
      ok: false,
      message: somaBookYieldUnavailable("Nov 4, 2026"),
    });
  });

  test("the route reads FT_HOMEPAGE_API_KEY when called and snaps ?asOf= to its week", async () => {
    mocks.searchTransactions.mockResolvedValue(
      somaTradeTransactionsOf(CONTROL_TRADES)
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
    expect(mocks.searchTransactions.mock.calls[0][1]).toBe(SENTINEL);
  });
});

describe("guardrail 1: the fetch is read-only", () => {
  function deps(
    transactions: TransactionProto[],
    securities: SecurityProto[] = []
  ): { deps: SomaBookYieldDeps; getByIds: ReturnType<typeof vi.fn> } {
    const search = vi.fn(async () => transactions);
    const getByIds = vi.fn(async () => securities);
    return {
      deps: { searchTransactions: search, getSecuritiesByIds: getByIds },
      getByIds,
    };
  }

  test("with full securities only the Transaction search runs: no lookup, no position search, no write", async () => {
    const { deps: only, getByIds } = deps(
      somaTradeTransactionsOf(CONTROL_TRADES)
    );
    expect(Object.keys(only).sort()).toEqual([
      "getSecuritiesByIds",
      "searchTransactions",
    ]);
    const computed = await fetchSomaBookYieldWeeks(
      SENTINEL,
      LATEST_WEEK,
      only
    );
    expect(computed?.value.weeks.length).toBeGreaterThan(0);
    expect(only.searchTransactions).toHaveBeenCalledTimes(1);
    expect(
      (only.searchTransactions as ReturnType<typeof vi.fn>).mock.calls[0][1]
    ).toBe(SENTINEL);
    expect(getByIds).not.toHaveBeenCalled();
    expect(mocks.searchPositions).not.toHaveBeenCalled();
  });

  test("securities carried as links are resolved once, deduped, through the broker", async () => {
    const uuidA = "51000000-0000-4000-8000-000000000001";
    const uuidB = "51000000-0000-4000-8000-000000000002";
    const a: SomaTradeTransaction = {
      ...CONTROL_TRADES[0],
      securityLink: uuidA,
    };
    const b: SomaTradeTransaction = {
      ...CONTROL_TRADES[1],
      securityLink: uuidB,
    };
    const again: SomaTradeTransaction = {
      ...CONTROL_TRADES[0],
      tradeDate: "2019-02-05",
      cusip: "500L00001",
      securityLink: uuidA,
    };
    const { deps: only, getByIds } = deps(
      somaTradeTransactionsOf([a, b, again]),
      [somaTradeSecurityOf(a, uuidA), somaTradeSecurityOf(b, uuidB)]
    );
    const computed = await fetchSomaBookYieldWeeks(
      SENTINEL,
      LATEST_WEEK,
      only
    );
    expect(computed?.value.badFrom).toBeNull();
    expect(getByIds).toHaveBeenCalledTimes(1);
    expect(getByIds.mock.calls[0][0].sort()).toEqual([uuidA, uuidB].sort());
    expect(getByIds.mock.calls[0][1]).toBe(SENTINEL);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
  });

  test("more links than one call takes are resolved in chunks", async () => {
    const ids = Array.from(
      { length: SOMA_GETBYIDS_CHUNK + 1 },
      (_, i) => `51000000-0000-4000-8000-${String(i).padStart(12, "0")}`
    );
    const { deps: only, getByIds } = deps(
      somaTradeTransactionsOf(
        ids.map((securityLink, i) => ({
          ...CONTROL_TRADES[0],
          tradeDate: `2019-01-${String((i % 28) + 1).padStart(2, "0")}`,
          cusip: `500L${String(i).padStart(5, "0")}`,
          securityLink,
        }))
      ),
      []
    );
    await fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, only);
    expect(getByIds).toHaveBeenCalledTimes(2);
    expect(getByIds.mock.calls[0][0]).toHaveLength(SOMA_GETBYIDS_CHUNK);
    expect(getByIds.mock.calls[1][0]).toHaveLength(1);
    // Every link resolved exactly once, in order.
    expect(getByIds.mock.calls.flatMap((call) => call[0] as string[])).toEqual(
      ids
    );
  });

  test("a failed lookup makes the card unavailable, never a throw", async () => {
    const uuidA = "51000000-0000-4000-8000-000000000003";
    const { deps: only } = deps(
      somaTradeTransactionsOf([
        { ...CONTROL_TRADES[0], securityLink: uuidA },
      ])
    );
    only.getSecuritiesByIds = vi.fn(async () => {
      throw new Error("14 UNAVAILABLE");
    });
    await expect(
      fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, only)
    ).resolves.toBeNull();
  });
});

describe("somaTradeRowOf", () => {
  test("reads the trade date, type, absolute quantity, raw price and the security's type, coupon, maturity and CUSIP", () => {
    const [row] = somaTradeRowsOf([CONTROL_TRADES[0]]);
    expect(row).toEqual({
      tradeDate: "2019-01-02",
      transactionType: "BUY",
      productType: "TREASURY_NOTE",
      cusip: "500L00001",
      maturityDate: "2030-01-15",
      couponPct: "2.00",
      price: "99.00",
      quantity: "100",
    });
  });

  test("a negative MATURATION quantity reads as its absolute face", () => {
    const [row] = somaTradeRowsOf([
      {
        ...CONTROL_TRADES[0],
        transactionType: "MATURATION",
        quantity: "-100",
      },
    ]);
    expect(row.transactionType).toBe("MATURATION");
    expect(row.quantity).toBe("100");
  });

  test("a price the trade does not carry stays null: no bid, ask or midpoint is read", () => {
    const [tx] = somaTradeTransactionsOf([
      { ...CONTROL_TRADES[0], price: null },
    ]);
    const bidOnly = new SOMA_TRADE_LM.PriceProto();
    bidOnly.setBid(
      SOMA_TRADE_LM.encodeDecimal(SOMA_TRADE_LM.parseDecimalString("99.50"))
    );
    tx.setPrice(bidOnly);
    expect(somaTradeRowOf(tx, new Map()).price).toBeNull();
  });

  test("a link resolves through the map; an unresolvable link leaves the security fields null", () => {
    const uuid = "51000000-0000-4000-8000-000000000004";
    const linked: SomaTradeTransaction = {
      ...CONTROL_TRADES[0],
      securityLink: uuid,
    };
    const [tx] = somaTradeTransactionsOf([linked]);
    const resolved = somaTradeRowOf(
      tx,
      new Map([[uuid, somaTradeSecurityOf(linked, uuid)]])
    );
    expect(resolved.productType).toBe("TREASURY_NOTE");
    expect(resolved.cusip).toBe("500L00001");
    expect(resolved.maturityDate).toBe("2030-01-15");
    expect(resolved.couponPct).toBe("2.00");
    const missing = somaTradeRowOf(tx, new Map());
    expect(missing.productType).toBeNull();
    expect(missing.cusip).toBeNull();
    expect(missing.maturityDate).toBeNull();
    expect(missing.couponPct).toBeNull();
  });

  test("an unmapped transaction type reads as its number, so the maths blanks from its date", () => {
    const [tx] = somaTradeTransactionsOf([CONTROL_TRADES[0]]);
    tx.setTransactionType(99);
    const [row] = [somaTradeRowOf(tx, new Map())];
    expect(row.transactionType).toBe("99");
  });
});

describe("metric 3 (loader level): the Transaction search fails", () => {
  test("the page still opens: the title, tabs and picker show, and the card shows its error", async () => {
    mocks.searchTransactions.mockRejectedValue(new Error("14 UNAVAILABLE"));
    const { fetchImpl } = stubRates();
    const data = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect(await data.streamed.bookYield).toEqual({
      ok: false,
      message: somaBookYieldUnavailable("Nov 4, 2026"),
    });

    const { container } = render(CouponPage, { props: { data } });
    await tick();
    await tick();
    expect(
      screen.getByRole("heading", {
        name: "Federal Reserve SOMA book yield",
      })
    ).toBeTruthy();
    const tabs = screen.getByRole("navigation", { name: "SOMA pages" });
    expect(
      within(tabs).getByRole("link", { name: "Book yield" })
    ).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Business date")).toBeTruthy();
    const card = screen.getByRole("region", {
      name: "The Fed's book yield and the Treasury's marketable rate",
    });
    expect(card.textContent).toContain(
      somaBookYieldUnavailable("Nov 4, 2026")
    );
    expect(container.querySelector("[data-testid=coupon-plot]")).toBeNull();
  });
});

describe("the request", () => {
  test("somaTransactionRequest filters SOMA trades on or before the week", () => {
    const request = somaTransactionRequest(LATEST_WEEK);
    expect(request.getLimit()).toBe(SOMA_TRANSACTIONS_LIMIT);
    const input = request.getSearchTransactionInput()!;
    expect(input).toBeTruthy();
    const filters = input.getFiltersList();
    expect(filters.map((f) => f.getField())).toEqual([
      FieldProto.PORTFOLIO_NAME,
      FieldProto.TRADE_DATE,
    ]);
    expect(filters.map((f) => f.getOperator())).toEqual([
      PositionFilterOperator.EQUALS,
      PositionFilterOperator.LESS_THAN_OR_EQUALS,
    ]);
    expect(request.getAsOf()).toBeTruthy();
    expect(SOMA_PORTFOLIO_NAME).toBe("Federal Reserve SOMA Holdings");
  });
});
