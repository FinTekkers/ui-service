/**
 * US-507: /free/treasury-book-yield's server load
 * (src/routes/free/treasury-book-yield/+page.server.ts, via
 * src/lib/server/free-soma-coupon.ts).
 *
 * - Guardrail 2: the trades load makes the page's two Transaction
 *   searches (somaTransactionRequests, BUY and SELL) and never the
 *   Position search; two page loads in one SOMA week make two
 *   streamTransactions calls, and a new week makes two more.
 * - Guardrail 1 (read only): the fetch takes only Transaction searches
 *   and a security lookup, and calls nothing else; the price it reads is
 *   the trade's own raw price, never a quote.
 * - Metric 3 (loader level): when the search fails, the route still
 *   renders its title, tabs and picker, and the card shows
 *   somaBookYieldUnavailable. The HTTP-level cases live in
 *   tests/e2e/free-soma-notes.spec.ts.
 * - No key: the card is unavailable and no call is made.
 *
 * The Transaction searches, the security lookup and the public reads are
 * stubbed; nothing here reaches the broker or the outside sites.
 */
import { render, screen, within } from "@testing-library/svelte";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  streamTransactions: vi.fn(),
  fetchSomaLatestTrade: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$lib/server/income", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  streamTransactions: mocks.streamTransactions,
}));
vi.mock("$lib/server/free-soma", async (importOriginal) => ({
  ...((await importOriginal()) as object),
  fetchSomaLatestTrade: mocks.fetchSomaLatestTrade,
}));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import type { QueryTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { TransactionTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";

const { FieldProto } = field_pkg;
import { somaBookYieldUnavailable } from "$lib/free/soma";
import {
  fetchSomaBookYieldWeeks,
  loadSomaCouponPage,
  resetSomaBookYieldCache,
  SOMA_COUPON_TIMEOUT_MS,
  SOMA_GETBYIDS_CHUNK,
  type SomaBookYieldDeps,
} from "$lib/server/free-soma-coupon";
import {
  SOMA_BOOK_YIELD_EXCLUDED_TYPE,
  SOMA_PORTFOLIO_NAME,
  SOMA_TRANSACTIONS_LIMIT,
  somaTransactionRequest,
  somaTransactionRequests,
} from "$lib/server/requests/soma";
import { resetRatesCaches, type FetchImpl } from "$lib/server/rates-public";
import { load as loadCoupon } from "../routes/free/treasury-book-yield/+page.server";
import CouponPage from "../routes/free/treasury-book-yield/+page.svelte";
import nyfedRates from "./fixtures/rates-nyfed-effr.json";
import fiscalRates from "./fixtures/rates-fiscal-debt.json";
import type { SomaTradeTransaction } from "./fixtures/soma-coupon-data";
import {
  SOMA_TRADE_LM,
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

/** A streamTransactions stub over `protos` (built from `trades`, in
 * order): each search streams only its own TRANSACTION_TYPE, mapping
 * each trade as it arrives like production. */
function streamImplFor(
  protos: TransactionProto[],
  trades: SomaTradeTransaction[]
) {
  return (
    request: QueryTransactionRequestProto,
    _key: string,
    onTx: (tx: TransactionProto) => void
  ) => {
    const filters = request.getSearchTransactionInput()?.getFiltersList() ?? [];
    const typeFilter = filters.find(
      (f) => f.getField() === FieldProto.TRANSACTION_TYPE
    );
    const wanted = typeFilter
      ? Object.entries(TransactionTypeProto).find(
          ([, v]) => v === typeFilter.getEnumValue()
        )?.[0] ?? null
      : null;
    const matching = wanted
      ? protos.filter((_, i) => trades[i].transactionType === wanted)
      : protos;
    for (const tx of matching) onTx(tx);
    return { done: Promise.resolve(), cancel: vi.fn() };
  };
}

/** The mocked searches stream `trades`, filtered by each request's
 * TRANSACTION_TYPE, mapping each trade as it arrives like production. */
function mockStreamWith(trades: SomaTradeTransaction[]) {
  mocks.streamTransactions.mockImplementation(
    streamImplFor(somaTradeTransactionsOf(trades), trades)
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.searchPositions.mockReset();
  mocks.streamTransactions.mockReset();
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

describe("guardrail 2: the book-yield load's two searches", () => {
  test("a cold load makes the BUY and SELL searches and reads the two public series; a second load in the week makes no new search", async () => {
    mockStreamWith(CONTROL_TRADES);
    const { calls, fetchImpl } = stubRates();

    const cold = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect(cold.asOf).toBe(LATEST_WEEK);
    const bookYield = await cold.streamed.bookYield;
    if (!bookYield.ok) throw new Error(bookYield.message);
    expect(bookYield.data.fed.length).toBeGreaterThan(0);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(2);
    const expected = somaTransactionRequests(LATEST_WEEK);
    for (let i = 0; i < 2; i++) {
      const [request, key] = mocks.streamTransactions.mock.calls[i] as [
        QueryTransactionRequestProto,
        string,
        (tx: TransactionProto) => void
      ];
      expect(key).toBe(SENTINEL);
      expect(request.getSearchTransactionInput()!.toObject()).toEqual(
        expected[i].getSearchTransactionInput()!.toObject()
      );
      expect(request.getAsOf()!.toObject()).toEqual(
        expected[i].getAsOf()!.toObject()
      );
      expect(request.getLimit()).toBe(SOMA_TRANSACTIONS_LIMIT);
    }
    expect(calls).toHaveLength(2);
    expect(calls.join(" ")).toContain("/effr/");
    expect(calls.join(" ")).toContain("avg_interest_rates");
    // The trades load never searches positions: no position search runs
    // on this path at all.
    expect(mocks.searchPositions).not.toHaveBeenCalled();

    const warm = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    const held = await warm.streamed.bookYield;
    expect(held.ok).toBe(true);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(2);
    expect(mocks.fetchSomaLatestTrade).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
  });

  test("in a new week the probe's newer trade date makes two more searches", async () => {
    mockStreamWith(CONTROL_TRADES);
    const { fetchImpl } = stubRates();
    const cold = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    expect((await cold.streamed.bookYield).ok).toBe(true);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(2);

    // A week later the probe finds a newer SOMA trade date.
    mocks.fetchSomaLatestTrade.mockResolvedValue("2026-11-11");
    const nextWeek = new Date(NOW.getTime() + 7 * 24 * 60 * 60_000);
    vi.setSystemTime(nextWeek);
    const warm = loadSomaCouponPage(SENTINEL, null, nextWeek, fetchImpl);
    expect((await warm.streamed.bookYield).ok).toBe(true);
    expect(mocks.fetchSomaLatestTrade).toHaveBeenCalledTimes(1);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(4);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
  });

  test("with no key the card is unavailable and no search or public read starts", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("must not be called");
    }) as unknown as FetchImpl;
    const data = loadSomaCouponPage(undefined, null, NOW, fetchImpl);
    expect(mocks.streamTransactions).not.toHaveBeenCalled();
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await data.streamed.bookYield).toEqual({
      ok: false,
      message: somaBookYieldUnavailable("Nov 4, 2026"),
    });
  });

  test("the route reads FT_HOMEPAGE_API_KEY when called and snaps ?asOf= to its week", async () => {
    mockStreamWith(CONTROL_TRADES);
    // The route uses the global fetch for the public series: stub it so
    // the test reaches nothing outside.
    vi.stubGlobal("fetch", stubRates().fetchImpl);
    process.env.FT_HOMEPAGE_API_KEY = ` ${SENTINEL} `;
    const data = await loadCoupon({
      url: new URL("http://localhost/free/treasury-book-yield?asOf=2026-10-16"),
    });
    // A Friday: the page shows its week's Wednesday.
    expect(data.asOf).toBe("2026-10-14");
    expect(mocks.streamTransactions.mock.calls[0][1]).toBe(SENTINEL);
    expect(mocks.streamTransactions.mock.calls[1][1]).toBe(SENTINEL);
  });
});

describe("guardrail 1: the fetch is read-only", () => {
  function deps(
    trades: SomaTradeTransaction[],
    securities: SecurityProto[] = []
  ): {
    deps: SomaBookYieldDeps;
    getByIds: ReturnType<typeof vi.fn>;
    stream: ReturnType<typeof vi.fn>;
  } {
    const protos = somaTradeTransactionsOf(trades);
    const stream = vi.fn(streamImplFor(protos, trades));
    const getByIds = vi.fn(async () => securities);
    return {
      deps: { streamTransactions: stream, getSecuritiesByIds: getByIds },
      getByIds,
      stream,
    };
  }

  test("with full securities only the Transaction searches run: no lookup, no position search, no write", async () => {
    const { deps: only, getByIds, stream } = deps(CONTROL_TRADES);
    expect(Object.keys(only).sort()).toEqual([
      "getSecuritiesByIds",
      "streamTransactions",
    ]);
    const computed = await fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, only);
    expect(computed?.value.weeks.length).toBeGreaterThan(0);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(stream.mock.calls[0][1]).toBe(SENTINEL);
    expect(stream.mock.calls[1][1]).toBe(SENTINEL);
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
      [a, b, again],
      [somaTradeSecurityOf(a, uuidA), somaTradeSecurityOf(b, uuidB)]
    );
    const computed = await fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, only);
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
      ids.map((securityLink, i) => ({
        ...CONTROL_TRADES[0],
        tradeDate: `2019-01-${String((i % 28) + 1).padStart(2, "0")}`,
        cusip: `500L${String(i).padStart(5, "0")}`,
        securityLink,
      })),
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
    const { deps: only } = deps([
      { ...CONTROL_TRADES[0], securityLink: uuidA },
    ]);
    only.getSecuritiesByIds = vi.fn(async () => {
      throw new Error("14 UNAVAILABLE");
    });
    await expect(
      fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, only)
    ).resolves.toBeNull();
  });
});

describe("the fetch reads each trade as production does", () => {
  function fetchOf(
    protos: TransactionProto[],
    trades: SomaTradeTransaction[],
    securities: SecurityProto[] = []
  ) {
    const stream = vi.fn(streamImplFor(protos, trades));
    const getByIds = vi.fn(async () => securities);
    return fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, {
      streamTransactions: stream,
      getSecuritiesByIds: getByIds,
    });
  }

  test("the control trades read with their dates, prices, coupons and faces: 100 then 200 of face, fully covered, averaging between the coupons", async () => {
    const computed = await fetchOf(
      somaTradeTransactionsOf(CONTROL_TRADES),
      CONTROL_TRADES
    );
    expect(computed?.value.badFrom).toBeNull();
    const byWeek = new Map(computed?.value.weeks.map((w) => [w.week, w]));
    // The trade dates read: the second lot joins at its week.
    expect(byWeek.get("2019-01-02")?.face).toBe("100");
    const later = byWeek.get("2020-01-08");
    expect(later?.face).toBe("200");
    expect(later?.coveredPct).toBe(100);
    // The prices and coupons read: below par at a 2% coupon yields over
    // 2%, above par at 3% yields under 3%, so the mean sits between.
    expect(later?.avgYieldPct).toBeGreaterThan(2);
    expect(later?.avgYieldPct).toBeLessThan(3);
  });

  test("a negative quantity counts as its absolute face", async () => {
    const trades: SomaTradeTransaction[] = [
      CONTROL_TRADES[0],
      {
        ...CONTROL_TRADES[0],
        tradeDate: "2019-02-05",
        transactionType: "SELL",
        quantity: "-100",
      },
    ];
    const computed = await fetchOf(somaTradeTransactionsOf(trades), trades);
    expect(computed?.value.badFrom).toBeNull();
    const byWeek = new Map(computed?.value.weeks.map((w) => [w.week, w]));
    expect(byWeek.get("2019-01-30")?.face).toBe("100");
    expect(byWeek.get("2019-02-06")?.face).toBe("0");
  });

  test("a price the trade does not carry is never read from its bid: the purchase blanks every week", async () => {
    const trades: SomaTradeTransaction[] = [
      { ...CONTROL_TRADES[0], price: null },
    ];
    const [tx] = somaTradeTransactionsOf(trades);
    const bidOnly = new SOMA_TRADE_LM.PriceProto();
    bidOnly.setBid(
      SOMA_TRADE_LM.encodeDecimal(SOMA_TRADE_LM.parseDecimalString("99.50"))
    );
    tx.setPrice(bidOnly);
    // Had the 99.50 bid been read as the price, the purchase would
    // price and the fetch would hold weeks.
    await expect(fetchOf([tx], trades)).resolves.toBeNull();
  });

  test("an unresolvable link blanks every week: its security fields stay null", async () => {
    const trades: SomaTradeTransaction[] = [
      {
        ...CONTROL_TRADES[0],
        securityLink: "51000000-0000-4000-8000-000000000004",
      },
    ];
    await expect(
      fetchOf(somaTradeTransactionsOf(trades), trades, [])
    ).resolves.toBeNull();
  });

  test("an unmapped transaction type blanks every week, never skipped silently", async () => {
    const [tx] = somaTradeTransactionsOf([CONTROL_TRADES[0]]);
    tx.setTransactionType(99 as TransactionTypeProto);
    await expect(fetchOf([tx], [CONTROL_TRADES[0]])).resolves.toBeNull();
  });

  test("when one search fails, the other is cancelled", async () => {
    const cancelSell = vi.fn();
    mocks.streamTransactions
      .mockImplementationOnce(() => ({
        done: Promise.reject(new Error("14 UNAVAILABLE")),
        cancel: vi.fn(),
      }))
      .mockImplementationOnce(() => ({
        done: new Promise<void>(() => undefined),
        cancel: cancelSell,
      }));
    await expect(
      fetchSomaBookYieldWeeks(SENTINEL, LATEST_WEEK, {
        streamTransactions: mocks.streamTransactions,
        getSecuritiesByIds: vi.fn(async () => []),
      })
    ).resolves.toBeNull();
    expect(cancelSell).toHaveBeenCalledTimes(1);
  });
});

describe("metric 3 (loader level): the Transaction searches fail", () => {
  test("the page still opens: the title, tabs and picker show, and the card shows its error", async () => {
    mocks.streamTransactions.mockImplementation(() => ({
      done: Promise.reject(new Error("14 UNAVAILABLE")),
      cancel: vi.fn(),
    }));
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
    expect(card.textContent).toContain(somaBookYieldUnavailable("Nov 4, 2026"));
    expect(container.querySelector("[data-testid=coupon-plot]")).toBeNull();
  });
});

describe("metric 3: the 30 s limit covers the searches and the lookups", () => {
  const UNAVAILABLE = {
    ok: false as const,
    message: somaBookYieldUnavailable("Nov 4, 2026"),
  };

  function withTimeoutTimers() {
    // Re-installed: beforeEach fakes Date only.
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(NOW);
  }

  test("a search that never ends gives the card's error at 30 s, and the next load tries again", async () => {
    withTimeoutTimers();
    const cancels = [vi.fn(), vi.fn()];
    let n = 0;
    mocks.streamTransactions.mockImplementation(() => ({
      done: new Promise<void>(() => undefined),
      cancel: cancels[n++ % 2],
    }));
    const { fetchImpl } = stubRates();

    const first = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    let settled: unknown = "pending";
    first.streamed.bookYield.then((v) => (settled = v));
    await vi.advanceTimersByTimeAsync(SOMA_COUPON_TIMEOUT_MS - 1);
    expect(settled).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual(UNAVAILABLE);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(2);
    expect(cancels[0]).toHaveBeenCalledTimes(1);
    expect(cancels[1]).toHaveBeenCalledTimes(1);

    // The timed-out fetch is never cached: the next load searches again.
    const second = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    let settledAgain: unknown = "pending";
    second.streamed.bookYield.then((v) => (settledAgain = v));
    await vi.advanceTimersByTimeAsync(SOMA_COUPON_TIMEOUT_MS);
    expect(settledAgain).toEqual(UNAVAILABLE);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(4);
  });

  test("a lookup that never answers gives the card's error at 30 s, and the next load tries again", async () => {
    withTimeoutTimers();
    const uuid = "51000000-0000-4000-8000-000000000005";
    const trades: SomaTradeTransaction[] = [
      { ...CONTROL_TRADES[0], securityLink: uuid },
    ];
    const protos = somaTradeTransactionsOf(trades);
    const stream = vi.fn(streamImplFor(protos, trades));
    const getByIds = vi.fn(() => new Promise<SecurityProto[]>(() => undefined));
    const { fetchImpl } = stubRates();
    const deps: SomaBookYieldDeps = {
      streamTransactions: stream,
      getSecuritiesByIds: getByIds,
    };

    const first = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl, deps);
    let settled: unknown = "pending";
    first.streamed.bookYield.then((v) => (settled = v));
    await vi.advanceTimersByTimeAsync(SOMA_COUPON_TIMEOUT_MS - 1);
    expect(settled).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual(UNAVAILABLE);
    expect(stream).toHaveBeenCalledTimes(2);
    expect(getByIds).toHaveBeenCalledTimes(1);

    const second = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl, deps);
    let settledAgain: unknown = "pending";
    second.streamed.bookYield.then((v) => (settledAgain = v));
    await vi.advanceTimersByTimeAsync(SOMA_COUPON_TIMEOUT_MS);
    expect(settledAgain).toEqual(UNAVAILABLE);
    expect(stream).toHaveBeenCalledTimes(4);
    expect(getByIds).toHaveBeenCalledTimes(2);
  });
});

describe("the requests", () => {
  test.each(["BUY", "SELL"] as const)(
    "somaTransactionRequest filters SOMA %s trades on or before the week, other than mortgage securities",
    (type) => {
      const request = somaTransactionRequest(LATEST_WEEK, type);
      expect(request.getLimit()).toBe(SOMA_TRANSACTIONS_LIMIT);
      const input = request.getSearchTransactionInput()!;
      expect(input).toBeTruthy();
      const filters = input.getFiltersList();
      expect(filters.map((f) => f.getField())).toEqual([
        FieldProto.PORTFOLIO_NAME,
        FieldProto.TRADE_DATE,
        FieldProto.TRANSACTION_TYPE,
        FieldProto.PRODUCT_TYPE,
      ]);
      expect(filters.map((f) => f.getOperator())).toEqual([
        PositionFilterOperator.EQUALS,
        PositionFilterOperator.LESS_THAN_OR_EQUALS,
        PositionFilterOperator.EQUALS,
        PositionFilterOperator.NOT_EQUALS,
      ]);
      expect(filters[2].getEnumValue()).toBe(TransactionTypeProto[type]);
      expect(filters[3].getStringValue()).toBe(SOMA_BOOK_YIELD_EXCLUDED_TYPE);
      expect(SOMA_BOOK_YIELD_EXCLUDED_TYPE).toBe("MORTGAGE_BACKED");
      expect(request.getAsOf()).toBeTruthy();
      expect(SOMA_PORTFOLIO_NAME).toBe("Federal Reserve SOMA Holdings");
    }
  );

  test("somaTransactionRequests returns the BUY and SELL searches in order", () => {
    const [buy, sell] = somaTransactionRequests(LATEST_WEEK);
    const typeOf = (request: QueryTransactionRequestProto) =>
      request
        .getSearchTransactionInput()!
        .getFiltersList()
        .find((f) => f.getField() === FieldProto.TRANSACTION_TYPE)!
        .getEnumValue();
    expect(typeOf(buy)).toBe(TransactionTypeProto.BUY);
    expect(typeOf(sell)).toBe(TransactionTypeProto.SELL);
  });
});
