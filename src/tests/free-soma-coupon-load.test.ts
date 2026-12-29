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
import {
  somaBookYieldUnavailable,
  somaProjectionUnavailable,
  treasuryInterestUnavailable,
  TREASURY_INTEREST_NO_GDP,
  TREASURY_INTEREST_NO_INFLATION,
  TREASURY_INTEREST_NO_M2,
} from "$lib/free/soma";
import {
  fetchSomaBookYieldWeeks,
  growthTo,
  interestCostView,
  loadSomaCouponPage,
  resetSomaBookYieldCache,
  SOMA_COUPON_TIMEOUT_MS,
  SOMA_GETBYIDS_CHUNK,
  type SomaBookYieldDeps,
} from "$lib/server/free-soma-coupon";
import {
  interestProjection,
  projectYield,
} from "$lib/server/bookYieldProjection";
import { DEBT_PATHS, monthlyGrowthPath } from "$lib/server/debtPaths";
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

// Two notes held for years: the control load's cards draw.
const CONTROL_TRADES: SomaTradeTransaction[] = [
  {
    tradeDate: "2019-01-02",
    transactionType: "BUY",
    productType: "TREASURY_NOTE",
    cusip: "500L00001",
    maturityDate: "2030-01-15",
    issueDate: "2016-01-15",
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
    issueDate: "2016-01-15",
    couponPct: "3.00",
    price: "101.00",
    quantity: "100",
  },
];

// US-509: the new cards' stub sources: one 10y note at table_3's November
// record, two months of face, a full curve row, and the two FRED series.
const STUB_T3 = {
  data: [
    {
      record_date: "2026-11-30",
      security_class1_desc: "Notes",
      security_class2_desc: "912828ZQ6",
      issue_date: "2020-01-15",
      maturity_date: "2030-01-15",
      yield_pct: "2.0",
      issued_amt: "100",
      outstanding_amt: "500",
    },
  ],
  meta: { count: 1, "total-count": 1 },
};

const STUB_T1 = {
  data: ["2026-10-31", "2026-11-30"].flatMap((record_date) =>
    ["Bills", "Notes", "Bonds"].map((security_class_desc) => ({
      record_date,
      security_type_desc: "Marketable",
      security_class_desc,
      total_mil_amt: "100",
    }))
  ),
  meta: { count: 6, "total-count": 6 },
};

const STUB_CURVE = [
  'Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"',
  "12/28/2026,4.36,4.45,4.49,4.50,4.57,4.64,4.75,4.85,4.85,4.87,4.94,5.04,5.47,5.44",
].join("\n");

const STUB_T10YIE = "observation_date,T10YIE\n2026-12-28,2.17\n";

const STUB_GDPC1 = [
  "observation_date,GDPC1",
  "2025-07-01,24112.966",
  "2025-10-01,24125.479",
  "2026-01-01,24274.383",
  "2026-04-01,24408.011",
  "2026-07-01,24663.360",
].join("\n");

const STUB_M2SL = [
  "observation_date,M2SL",
  "2025-11-01,22253.2",
  "2026-11-01,23623.4",
].join("\n");

/** The recorded public series, answered by URL, recording its calls.
 * `drop` holds URL substrings that answer 500 instead; `curve`, `t3`
 * and `t1` replace those bodies. */
function stubRates(
  options: {
    drop?: string[];
    curve?: string;
    t3?: unknown;
    t1?: unknown;
  } = {}
) {
  const { drop = [], curve = STUB_CURVE, t3 = STUB_T3, t1 = STUB_T1 } = options;
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    if (drop.some((key) => url.includes(key))) {
      return {
        ok: false,
        status: 500,
        headers: { get: () => null },
        text: async () => "mock failure",
      };
    }
    const body = url.includes("avg_interest_rates")
      ? JSON.stringify(fiscalRates)
      : url.includes("mspd_table_3_market")
      ? JSON.stringify(t3)
      : url.includes("mspd_table_1")
      ? JSON.stringify(t1)
      : url.includes("daily-treasury-rates.csv")
      ? curve
      : url.includes("id=T10YIE")
      ? STUB_T10YIE
      : url.includes("id=GDPC1")
      ? STUB_GDPC1
      : url.includes("id=M2SL")
      ? STUB_M2SL
      : JSON.stringify(nyfedRates);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => body,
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
  test("a cold load makes the BUY and SELL searches and reads the eight public series; a second load in the week makes no new search", async () => {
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
    expect(calls).toHaveLength(8);
    for (const path of [
      "/effr/",
      "avg_interest_rates",
      "mspd_table_3_market",
      "mspd_table_1",
      "daily-treasury-rates.csv",
      "id=T10YIE",
      "id=GDPC1",
      "id=M2SL",
    ]) {
      expect(calls.join(" "), `reads ${path}`).toContain(path);
    }
    // The trades load never searches positions: no position search runs
    // on this path at all.
    expect(mocks.searchPositions).not.toHaveBeenCalled();

    const warm = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    const held = await warm.streamed.bookYield;
    expect(held.ok).toBe(true);
    expect(mocks.streamTransactions).toHaveBeenCalledTimes(2);
    expect(mocks.fetchSomaLatestTrade).not.toHaveBeenCalled();
    expect(calls).toHaveLength(8);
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

  test("with no key no search starts: the Fed cards are unavailable and the interest card still draws", async () => {
    const { fetchImpl } = stubRates();
    const data = loadSomaCouponPage(undefined, null, NOW, fetchImpl);
    expect(mocks.streamTransactions).not.toHaveBeenCalled();
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(mocks.fetchSomaLatestTrade).not.toHaveBeenCalled();
    expect(await data.streamed.bookYield).toEqual({
      ok: false,
      message: somaBookYieldUnavailable("Nov 4, 2026"),
    });
    expect(await data.streamed.projection).toEqual({
      ok: false,
      message: somaProjectionUnavailable(),
    });
    const interest = await data.streamed.interest;
    if (!interest.ok) throw new Error(interest.message);
    expect(interest.data.history.length).toBeGreaterThan(0);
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

describe("metric 3 (loader level): the new cards fail on their own", () => {
  async function streamsOf(fetchImpl: FetchImpl) {
    mockStreamWith(CONTROL_TRADES);
    const data = loadSomaCouponPage(SENTINEL, null, NOW, fetchImpl);
    return {
      bookYield: await data.streamed.bookYield,
      projection: await data.streamed.projection,
      interest: await data.streamed.interest,
    };
  }

  test("the control load draws all three cards", async () => {
    const { bookYield, projection, interest } = await streamsOf(
      stubRates().fetchImpl
    );
    expect(bookYield.ok).toBe(true);
    if (!projection.ok) throw new Error(projection.message);
    expect(projection.data.fed.points).toHaveLength(361);
    expect(projection.data.treasury.points).toHaveLength(361);
    expect(projection.data.dates).toEqual({
      fedWeek: LATEST_WEEK,
      mspd: "2026-11-30",
      curve: "2026-12-28",
    });
    if (!interest.ok) throw new Error(interest.message);
    expect(interest.data.history).toHaveLength(2);
    expect(interest.data.projection).toHaveLength(361);
    expect(interest.data.projection[0]).toEqual(
      interest.data.history[interest.data.history.length - 1]
    );
    expect(interest.data.needed).toHaveLength(30);
    expect(interest.data.gdp).not.toBeNull();
    expect(interest.data.missing).toEqual([]);
  });

  test.each([
    ["the curve", "daily-treasury-rates.csv", "projection", "interest"],
    ["table_3", "mspd_table_3_market", "projection", "interest"],
    ["table_1", "mspd_table_1", "interest"],
    ["the average rate", "avg_interest_rates", "interest"],
  ])(
    "when %s is missing only its own cards show a message",
    async (_what, dropped, ...blanked) => {
      const streams = await streamsOf(stubRates({ drop: [dropped] }).fetchImpl);
      expect(streams.bookYield.ok).toBe(true);
      for (const [name, stream] of Object.entries(streams)) {
        if (name === "bookYield") continue;
        expect(
          stream.ok,
          `${name} ${blanked.includes(name) ? "blanks" : "draws"}`
        ).toBe(!blanked.includes(name));
      }
      if (blanked.includes("projection")) {
        expect(streams.projection).toEqual({
          ok: false,
          message: somaProjectionUnavailable(),
        });
      }
      if (blanked.includes("interest")) {
        expect(streams.interest).toEqual({
          ok: false,
          message: treasuryInterestUnavailable(),
        });
      }
    }
  );

  test("when the searches fail the interest card still draws from its Treasury-only line", async () => {
    mocks.streamTransactions.mockImplementation(() => ({
      done: Promise.reject(new Error("14 UNAVAILABLE")),
      cancel: vi.fn(),
    }));
    const data = loadSomaCouponPage(SENTINEL, null, NOW, stubRates().fetchImpl);
    expect((await data.streamed.bookYield).ok).toBe(false);
    expect(await data.streamed.projection).toEqual({
      ok: false,
      message: somaProjectionUnavailable(),
    });
    const interest = await data.streamed.interest;
    if (!interest.ok) throw new Error(interest.message);
    expect(interest.data.projection).toHaveLength(361);
  });

  test("a held length with no curve yield blanks its cards: a missing 10y blanks both, a Fed-only 10y blanks the yield card", async () => {
    const no10y = STUB_CURVE.replace(',"10 Yr"', ',"10 YRX"');
    // Both hold a 10y note: both new cards blank, the first still draws.
    const both = await streamsOf(stubRates({ curve: no10y }).fetchImpl);
    expect(both.bookYield.ok).toBe(true);
    expect(both.projection.ok).toBe(false);
    expect(both.interest.ok).toBe(false);
    // Table_3 holds a 5y note instead: only the yield card blanks.
    resetRatesCaches();
    const t3 = {
      ...STUB_T3,
      data: [
        {
          ...STUB_T3.data[0],
          issue_date: "2021-11-15",
          maturity_date: "2026-12-15",
        },
      ],
    };
    const fedOnly = await streamsOf(stubRates({ curve: no10y, t3 }).fetchImpl);
    expect(fedOnly.bookYield.ok).toBe(true);
    expect(fedOnly.projection.ok).toBe(false);
    if (!fedOnly.interest.ok) throw new Error(fedOnly.interest.message);
    expect(fedOnly.interest.data.projection).toHaveLength(361);
  });

  test("when T10YIE is missing the interest chart still shows but the growth chart and its figures are left out", async () => {
    const streams = await streamsOf(
      stubRates({ drop: ["id=T10YIE"] }).fetchImpl
    );
    expect(streams.bookYield.ok).toBe(true);
    expect(streams.projection.ok).toBe(true);
    if (!streams.interest.ok) throw new Error(streams.interest.message);
    expect(streams.interest.data.history.length).toBeGreaterThan(0);
    expect(streams.interest.data.needed).toBeNull();
    expect(streams.interest.data.inflation).toBeNull();
    expect(streams.interest.data.gdp).not.toBeNull();
    expect(streams.interest.data.missing).toEqual([
      TREASURY_INTEREST_NO_INFLATION,
    ]);
    // US-515: with no inflation there is no new money either.
    for (const path of streams.interest.data.paths) {
      expect(path.newMoney).toBeNull();
      expect(path.newMoneyAt).toBeNull();
    }
  });

  test("when only GDPC1 is missing the level and its figure are left out, with a sentence", async () => {
    const streams = await streamsOf(
      stubRates({ drop: ["id=GDPC1"] }).fetchImpl
    );
    expect(streams.bookYield.ok).toBe(true);
    expect(streams.projection.ok).toBe(true);
    if (!streams.interest.ok) throw new Error(streams.interest.message);
    expect(streams.interest.data.needed).toHaveLength(30);
    expect(streams.interest.data.gdp).toBeNull();
    expect(streams.interest.data.missing).toEqual([TREASURY_INTEREST_NO_GDP]);
    // US-515: with no GDP there is no new money, but M2 loaded, so the
    // missing list carries no M2 line.
    for (const path of streams.interest.data.paths) {
      expect(path.newMoney).toBeNull();
      expect(path.newMoneyAt).toBeNull();
    }
    expect(streams.interest.data.m2?.dollars).toBeGreaterThan(0);
  });

  test("US-515: when only M2SL is missing the new-money dollars still show, with no share of M2", async () => {
    const streams = await streamsOf(stubRates({ drop: ["id=M2SL"] }).fetchImpl);
    expect(streams.bookYield.ok).toBe(true);
    expect(streams.projection.ok).toBe(true);
    if (!streams.interest.ok) throw new Error(streams.interest.message);
    expect(streams.interest.data.m2).toBeNull();
    expect(streams.interest.data.dates.m2).toBeNull();
    expect(streams.interest.data.missing).toEqual([TREASURY_INTEREST_NO_M2]);
    for (const path of streams.interest.data.paths) {
      expect(path.newMoney?.length).toBeGreaterThan(0);
      for (const point of path.newMoney ?? []) {
        expect(point.m2Pct).toBeNull();
      }
      for (const cell of path.newMoneyAt ?? []) {
        if (cell) expect(cell.m2Pct).toBeNull();
      }
      if (path.at) expect(path.at.m2Pct).toBeNull();
    }
  });

  test("now is the latest month face and rate share at or before the table_3 month", async () => {
    // Face and rate run through November, but table_3's record is
    // October: the lines meet in October.
    const t3 = {
      ...STUB_T3,
      data: [{ ...STUB_T3.data[0], record_date: "2026-10-31" }],
    };
    const streams = await streamsOf(stubRates({ t3 }).fetchImpl);
    if (!streams.interest.ok) throw new Error(streams.interest.message);
    expect(streams.interest.data.history.map((p) => p.month)).toEqual([
      "2026-10",
    ]);
    expect(streams.interest.data.projection[0].month).toBe("2026-10");
    expect(streams.interest.data.dates.mspd).toBe("2026-10-31");
  });

  test("two Business dates show the same projection and interest figures", async () => {
    mockStreamWith(CONTROL_TRADES);
    const { fetchImpl } = stubRates();
    const first = loadSomaCouponPage(SENTINEL, "2026-10-14", NOW, fetchImpl);
    const second = loadSomaCouponPage(SENTINEL, "2026-11-04", NOW, fetchImpl);
    expect(first.asOf).toBe("2026-10-14");
    expect(second.asOf).toBe("2026-11-04");
    expect(await first.streamed.projection).toEqual(
      await second.streamed.projection
    );
    expect(await first.streamed.interest).toEqual(
      await second.streamed.interest
    );
  });
});

describe("US-513: the interest card's debt paths", () => {
  test("the control load carries the 3% row and the three published paths, with stripped view points", async () => {
    mockStreamWith(CONTROL_TRADES);
    const data = loadSomaCouponPage(SENTINEL, null, NOW, stubRates().fetchImpl);
    const interest = await data.streamed.interest;
    if (!interest.ok) throw new Error(interest.message);
    const { paths } = interest.data;
    expect(paths.map((p) => p.key)).toEqual(["3pct", "cbo", "pwbm", "house"]);
    expect(paths.map((p) => p.projection.length)).toEqual([361, 359, 359, 119]);
    expect(paths.map((p) => p.needed?.length ?? null)).toEqual([30, 29, 29, 9]);
    // US-515: one new-money point per projection month, and the M2 date.
    expect(paths.map((p) => p.newMoney?.length ?? null)).toEqual([
      361, 359, 359, 119,
    ]);
    expect(paths.map((p) => p.newMoneyAt?.length ?? null)).toEqual([
      5, 5, 5, 5,
    ]);
    expect(interest.data.dates.m2).toBe("2026-11-01");
    // The 3% row is the existing projection, and no view point carries
    // the server-side face.
    expect(paths[0].projection).toEqual(interest.data.projection);
    for (const path of paths) {
      for (const point of path.projection) {
        expect("face" in point).toBe(false);
      }
    }
    for (const point of interest.data.projection) {
      expect("face" in point).toBe(false);
    }
    // The September 2036 rows, with the table's links and months.
    expect(paths.map((p) => p.at?.month ?? null)).toEqual([
      "2036-09",
      "2036-09",
      "2036-09",
      "2036-09",
    ]);
    for (const path of paths.slice(1)) {
      const tabled = DEBT_PATHS.find((p) => p.key === path.key);
      expect(path.published).toBe(tabled?.published);
      expect(path.url).toBe(tabled?.url);
      expect(path.at?.dollars).toBeGreaterThan(0);
    }
    expect(paths[0].published).toBeNull();
    expect(paths[0].url).toBeNull();
  });

  test("a record too early for the table leaves every published path out, keeping 3%", () => {
    const holdings = [
      {
        cusip: "A",
        face: 50e9,
        yieldPct: 3,
        issueDate: "2010-01-15",
        maturityDate: "2040-01-15",
      },
    ];
    const line = projectYield(holdings, "2020-11-30", { "30y": 5 });
    if (!line) throw new Error("no line");
    const view = interestCostView(
      {
        line,
        recordDate: "2020-11-30",
        curveDate: "2020-12-28",
        holdings,
        yields: { "30y": 5 },
      },
      [{ month: "2020-11", face: 50e9 }],
      [{ date: "2020-11-30", pct: 3 }],
      [{ date: "2020-12-28", pct: 2 }],
      null
    );
    expect(view?.paths.map((p) => p.key)).toEqual(["3pct"]);
    expect(view?.paths[0].at?.month).toBe("2036-09");
  });

  test("growthTo annualises the face and the interest to September 2036", () => {
    // The metric-1 mix on the 3% line: face runs 100 to 100 x 1.03^(118/12)
    // = 133.73119013, so interest is 4 + 0.05 x 33.73119013 = 5.68655951,
    // over T = 118 months.
    const holdings = [
      {
        cusip: "A",
        face: 100e9,
        yieldPct: 4,
        issueDate: "2020-01-15",
        maturityDate: "2057-01-15",
      },
    ];
    const line = projectYield(holdings, "2026-11-30", { "30y": 5 });
    if (!line) throw new Error("no line");
    const now = { month: "2026-11", dollars: 4e9 };
    const row = growthTo(
      interestProjection(now, line, 100e9),
      100e9,
      "2036-09",
      2.17
    );
    if (!row) throw new Error("no row");
    // The 3% line grows exactly 3% a year by construction.
    expect(row.debtGrowthPct).toBeCloseTo(3, 9);
    expect(row.dollars / 1e9).toBeCloseTo(5.68655951, 6);
    expect(row.neededPct).toBeCloseTo(1.44123589, 6);
    expect(row.month).toBe("2036-09");
    // A line that never reaches the month, and a point with no face,
    // give null instead of a filled-in row.
    expect(
      growthTo([{ month: "2026-11", dollars: 4e9 }], 100e9, "2036-09", 2.17)
    ).toBeNull();
    expect(
      growthTo(
        [
          { month: "2026-11", dollars: 4e9 },
          { month: "2036-09", dollars: 5e9 },
        ],
        100e9,
        "2036-09",
        2.17
      )
    ).toBeNull();
    // Without inflation the row stands but the needed figure is null.
    const noInflation = growthTo(
      interestProjection(now, line, 100e9),
      100e9,
      "2036-09",
      null
    );
    if (!noInflation) throw new Error("no row");
    expect(noInflation.dollars).toBe(row.dollars);
    expect(noInflation.neededPct).toBeNull();
  });

  test("growthTo on the CBO path matches its hand values", () => {
    // The metric-1 mix on the CBO path: face runs 100 to 173.27883481,
    // interest 4 to 7.66394174, over T = 118 months at 2.17% inflation.
    const holdings = [
      {
        cusip: "A",
        face: 100e9,
        yieldPct: 4,
        issueDate: "2020-01-15",
        maturityDate: "2057-01-15",
      },
    ];
    const path = DEBT_PATHS[0];
    const growth = monthlyGrowthPath(path, "2026-11");
    if (!growth) throw new Error("no growth");
    const line = projectYield(holdings, "2026-11-30", { "30y": 5 }, growth);
    if (!line) throw new Error("no line");
    const row = growthTo(
      interestProjection(
        { month: "2026-11", dollars: 4e9 },
        line,
        100e9,
        growth
      ),
      100e9,
      "2036-09",
      2.17
    );
    if (!row) throw new Error("no row");
    expect(row.debtGrowthPct).toBeCloseTo(5.74971493, 6);
    expect(row.dollars / 1e9).toBeCloseTo(7.66394174, 6);
    expect(row.neededPct).toBeCloseTo(4.56695411, 6);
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
