/**
 * US-475: loadPortfolioDetail ($lib/server/portfolio-detail), its requests
 * ($lib/server/requests/portfolioDetail) and the page's load.
 *  - Each section fails on its own; the others stay "ok" (metric 5).
 *  - Recent transactions ask the ledger once for the latest 20 traded on or
 *    before today, newest first, never for every transaction (guardrail 3),
 *    and are shown in the order sent.
 *  - A large portfolio's market value totals every holding before the list
 *    is cut to 20; zero-quantity rows are not open positions (metric 1).
 *  - Nothing found, NOT_FOUND or PERMISSION_DENIED is "Portfolio not
 *    found"; another broker error is a 502 (guardrail 2).
 *  - US-477: owed payments sit on the cash security, as the ledger stores
 *    them, and are named from their dividend_id by searching only the
 *    owing holdings' dividends; an unmatched id or a failed search reads
 *    "Dividend". The Summary counts the holdings with no market value.
 *
 * @vitest-environment node
 */
import { describe, expect, test, vi, type Mock } from "vitest";
import portfolio_pkg from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import elections_pkg from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/amortisation_elections_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import order_by_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/transaction_order_by_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import uuid_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  loadPortfolioDetail,
  totalProfitLoss,
  type PortfolioDetailDeps,
} from "$lib/server/portfolio-detail";
import {
  HOLDINGS_MEASURES,
  RECENT_TRANSACTIONS_LIMIT,
} from "$lib/server/requests/portfolioDetail";
import { todayUtc } from "$lib/filters/businessDate";
import {
  dividendLines,
  dividendSentence,
  type PortfolioIncomeSummary,
} from "$lib/income";
import type { CorporateActions, Dividend } from "$lib/securityExtras";
import type { TransactionData } from "$lib/transactions";

const { PortfolioProto } = portfolio_pkg;
const { AmortisationElectionsProto } = elections_pkg;
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { TransactionOrderByProto } = order_by_pkg;
const { LocalDateProto } = local_date_pkg;
const { UUIDProto } = uuid_pkg;

const ID = "47500000-0000-4000-8000-000000000003";
const OTHER = "47500000-0000-4000-8000-000000000009";
const KEY = "key-475";
/** The cash security a dividend deposit is stored on. */
const USD = "00000000-0000-0001-0000-000000000001";
const JEPI_ID = "47500000-0000-4000-8000-0000000000e1";
const JEPI_DIVIDEND = "47500000-0000-4000-8000-0000000002e1";

function storedPortfolio() {
  const p = new PortfolioProto();
  p.setPortfolioName("Sample no dividends");
  p.setUuid(new UUID(UUID.fromString(ID)).toUUIDProto());
  p.setAsOf(ZonedDateTime.from(new Date("2026-12-24T16:02:00Z")).toProto());
  p.setAmortisationElections(
    new AmortisationElectionsProto().setBondPremium(2)
  );
  return p;
}

/** A FetchPosition row: SECURITY_DESCRIPTION and measures by enum key. */
function holding(
  security: string,
  quantity: string | undefined,
  marketValue: string | undefined,
  profitLoss: string | undefined
) {
  const row: Record<string, unknown> = {
    [FieldProto.SECURITY_DESCRIPTION]: security,
  };
  if (quantity !== undefined) row[MeasureProto.DIRECTED_QUANTITY] = quantity;
  if (marketValue !== undefined) row[MeasureProto.MARKET_VALUE] = marketValue;
  if (profitLoss !== undefined) row[MeasureProto.PROFIT_LOSS] = profitLoss;
  return row;
}

const INCOME: PortfolioIncomeSummary = {
  rows: [
    {
      portfolioId: ID,
      portfolioName: "Sample no dividends",
      security: "JEPI",
      securityId: JEPI_ID,
      income: "409.06",
      owed: "409.06",
      settled: "0",
    },
    {
      portfolioId: OTHER,
      portfolioName: "Someone else's",
      security: "SPY",
      securityId: null,
      income: "1628.89",
      owed: "0",
      settled: "1628.89",
    },
  ],
  owedUnavailable: false,
  settledUnavailable: false,
  owedPayments: {
    status: "ok",
    data: {
      payments: [
        {
          portfolioId: ID,
          securityId: USD,
          dividendId: JEPI_DIVIDEND,
          security: null,
          amount: "409.06",
          payDate: null,
        },
        {
          portfolioId: OTHER,
          securityId: USD,
          dividendId: "47500000-0000-4000-8000-0000000002f9",
          security: null,
          amount: "1.00",
          payDate: null,
        },
      ],
      truncated: false,
    },
  },
};

const RECENT: TransactionData[] = ["2026-12-24", "2026-12-23"].map(
  (date, i) =>
    ({
      transactionId: `T${i}`,
      transactionTradeDate: date,
    } as TransactionData)
);

function dividend(uuid: string | null): Dividend {
  return { uuid, exDate: null, amount: null, currency: null, taxSplits: [] };
}

/** fetchCorporateActions' reply: each dividend's uuid, by security. */
function actions(bySecurity: Record<string, (string | null)[]>) {
  return vi.fn(
    async (securityId: string): Promise<CorporateActions> => ({
      dividends: (bySecurity[securityId] ?? []).map(dividend),
      splits: [],
      sharesHeld: null,
    })
  );
}

/** Each dependency as a vi.fn, so tests can read its calls. */
type MockDeps = { [K in keyof PortfolioDetailDeps]: Mock };

function deps(over: Partial<MockDeps> = {}): MockDeps {
  return {
    fetchPortfolioProto: vi.fn(async () => storedPortfolio()),
    fetchPosition: vi.fn(async () => [
      holding("UST 4.125% 15 Nov 2032", "100000", "98421.9", "-1042.1"),
      holding("JEPI", "1000", "57840", "1215.3"),
    ]),
    loadIncome: vi.fn(async () => ({
      status: "ok" as const,
      data: INCOME,
    })),
    searchRecent: vi.fn(async () => RECENT),
    fetchCorporateActions: actions({ [JEPI_ID]: [JEPI_DIVIDEND] }),
    ...over,
  };
}

/** The mocks as the loader's dependencies. */
const asDeps = (d: MockDeps) => d as unknown as PortfolioDetailDeps;

async function loaded(d: MockDeps) {
  const detail = await loadPortfolioDetail(ID, KEY, asDeps(d));
  expect(detail).not.toBeNull();
  return detail!;
}

/** The filter's entries as { field, operator, value } (value decoded). */
function filterEntries(filter: any) {
  return filter
    .toProto()
    .getFiltersList()
    .map((f: any) => {
      const any = f.getFieldValuePacked();
      const url = any?.getTypeUrl() ?? "";
      let value: unknown = f.getStringValue();
      if (url.endsWith("UUIDProto")) {
        value = UUID.fromU8Array(
          UUIDProto.deserializeBinary(any.getValue_asU8()).getRawUuid_asU8()
        ).toString();
      } else if (url.endsWith("LocalDateProto")) {
        const d = LocalDateProto.deserializeBinary(any.getValue_asU8());
        value = [d.getYear(), d.getMonth(), d.getDay()];
      }
      return { field: f.getField(), operator: f.getOperator(), value };
    });
}

describe("loadPortfolioDetail: sections", () => {
  test("name, holdings with P&L, this portfolio's income, elections and recent rows", async () => {
    const d = deps();
    const detail = await loaded(d);
    expect(detail.portfolio).toEqual({ id: ID, name: "Sample no dividends" });
    expect(detail.today).toBe(todayUtc());
    expect(detail.holdings).toEqual({
      status: "ok",
      data: {
        total: 2,
        rows: [
          {
            security: "UST 4.125% 15 Nov 2032",
            quantity: "100000",
            marketValue: "98421.9",
            profitLoss: "-1042.1",
          },
          {
            security: "JEPI",
            quantity: "1000",
            marketValue: "57840",
            profitLoss: "1215.3",
          },
        ],
      },
    });
    expect(Number(detail.summary.marketValue)).toBeCloseTo(156261.9, 6);
    // US-523: the P&L figure adds up every open holding: -1042.1 + 1215.3.
    expect(Number(detail.summary.profitLoss)).toBeCloseTo(173.2, 6);
    expect(detail.summary.profitLossCount).toBe(2);
    // Only this portfolio's holdings and owed payments.
    expect(detail.income).toMatchObject({ status: "ok" });
    if (detail.income?.status !== "ok") return;
    expect(detail.income.data.rows.map((r) => r.portfolioId)).toEqual([ID]);
    expect(detail.income.data.owedPayments).toEqual({
      status: "ok",
      data: {
        payments: [
          {
            portfolioId: ID,
            securityId: USD,
            dividendId: JEPI_DIVIDEND,
            security: "JEPI",
            amount: "409.06",
            payDate: null,
          },
        ],
        truncated: false,
      },
    });
    // Elections from the proto already fetched: no second lookup.
    expect(detail.elections).toEqual({
      asOf: "2026-12-24T16:02:00.000Z",
      elections: {
        bondPremium: 2,
        marketDiscountInclusion: 0,
        marketDiscountAccrual: 0,
      },
    });
    expect(d.fetchPortfolioProto).toHaveBeenCalledTimes(1);
    expect(d.fetchPortfolioProto).toHaveBeenCalledWith(ID, KEY);
    expect(d.loadIncome).toHaveBeenCalledWith(KEY);
    // Recent rows in the order the ledger sent them.
    expect(detail.recent).toEqual({ status: "ok", data: RECENT });
  });

  test("holdings ask for quantity, market value and P&L on this portfolio, to today", async () => {
    const d = deps();
    await loaded(d);
    expect(d.fetchPosition).toHaveBeenCalledTimes(1);
    const args = d.fetchPosition.mock.calls[0] as unknown[];
    expect(args[0]).toEqual({
      fields: [FieldProto.SECURITY_DESCRIPTION],
      measures: [
        MeasureProto.DIRECTED_QUANTITY,
        MeasureProto.MARKET_VALUE,
        MeasureProto.PROFIT_LOSS,
      ],
    });
    expect(HOLDINGS_MEASURES).toContain(MeasureProto.PROFIT_LOSS);
    expect(args[1]).toBe(PositionViewProto.DEFAULT_VIEW);
    expect(args[2]).toBe(PositionTypeProto.TRANSACTION);
    expect(args[6]).toBe(todayUtc());
    expect(args[7]).toBe("LESS_THAN_OR_EQUALS");
    expect(args[9]).toBe(ID);
    expect(args[10]).toBe(KEY);
  });

  test("a failed positions call: Holdings unavailable, market value —, the rest ok (metric 5)", async () => {
    const detail = await loaded(
      deps({
        fetchPosition: vi.fn(async () => {
          throw { code: 14, details: "positions down" };
        }),
      })
    );
    expect(detail.holdings).toEqual({ status: "unavailable" });
    // No count line without holdings.
    expect(detail.summary).toEqual({
      marketValue: null,
      missingMarketValue: 0,
      holdingCount: 0,
      profitLoss: null,
      profitLossCount: 0,
    });
    expect(detail.income?.status).toBe("ok");
    expect(detail.recent.status).toBe("ok");
    expect(detail.elections.elections.bondPremium).toBe(2);
  });

  test("a failed income call: Dividends unavailable, the rest ok (metric 5)", async () => {
    const detail = await loaded(
      deps({
        loadIncome: vi.fn(async () => ({ status: "unavailable" as const })),
      })
    );
    expect(detail.income).toEqual({ status: "unavailable" });
    expect(detail.holdings.status).toBe("ok");
    expect(detail.recent.status).toBe("ok");
  });

  test("a rejected income load is unavailable too", async () => {
    const detail = await loaded(
      deps({
        loadIncome: vi.fn(async () => {
          throw new Error("boom");
        }),
      })
    );
    expect(detail.income).toEqual({ status: "unavailable" });
    expect(detail.holdings.status).toBe("ok");
  });

  test("a failed transaction search: Recent transactions unavailable, the rest ok", async () => {
    const detail = await loaded(
      deps({
        searchRecent: vi.fn(async () => {
          throw { code: 14, details: "ledger down" };
        }),
      })
    );
    expect(detail.recent).toEqual({ status: "unavailable" });
    expect(detail.holdings.status).toBe("ok");
    expect(detail.income?.status).toBe("ok");
  });

  test("a holding with no market value: its figures are null and the total is — (metric 5)", async () => {
    const detail = await loaded(
      deps({
        fetchPosition: vi.fn(async () => [
          holding("SPY", "250", "148912.5", undefined),
          holding("JEPI", "1000", undefined, undefined),
        ]),
      })
    );
    expect(detail.summary).toEqual({
      marketValue: null,
      missingMarketValue: 1,
      holdingCount: 2,
      // Neither row has a P&L, so there is no total and no count.
      profitLoss: null,
      profitLossCount: 0,
    });
    expect(detail.holdings).toMatchObject({
      status: "ok",
      data: {
        rows: [
          { security: "SPY", marketValue: "148912.5", profitLoss: null },
          { security: "JEPI", marketValue: null, profitLoss: null },
        ],
      },
    });
  });
});

describe("loadPortfolioDetail: a large portfolio (metric 1)", () => {
  test("the market value totals every holding; the list is the 20 largest; total counts open positions", async () => {
    const rows: Record<string, unknown>[] = [];
    for (let i = 1; i <= 30; i++) {
      rows.push(holding(`UST ${i}`, String(i * 10), String(i * 1000), "1"));
    }
    rows.push(holding("UST matured", "0", "0", "0"));
    rows.push(holding("UST matured 2", "0.000", "0", "0"));
    const detail = await loaded(
      deps({ fetchPosition: vi.fn(async () => rows) })
    );
    // 1000 + 2000 + … + 30000, all 30 rows, not only the top 20.
    expect(detail.summary.marketValue).toBe(String(465000));
    expect(detail.holdings.status).toBe("ok");
    if (detail.holdings.status !== "ok") return;
    expect(detail.holdings.data.total).toBe(30);
    expect(detail.holdings.data.rows).toHaveLength(20);
    expect(detail.holdings.data.rows[0].security).toBe("UST 30");
    expect(detail.holdings.data.rows[19].security).toBe("UST 11");
  });
});

describe("loadPortfolioDetail: recent transactions request (guardrail 3)", () => {
  test("one search: PORTFOLIO_ID, TRADE_DATE <= today, limit 20, newest first", async () => {
    const d = deps();
    await loaded(d);
    expect(d.searchRecent).toHaveBeenCalledTimes(1);
    const [query, key] = d.searchRecent.mock.calls[0] as [any, string];
    expect(key).toBe(KEY);
    expect(query.limit).toBe(RECENT_TRANSACTIONS_LIMIT);
    expect(query.limit).toBe(20);
    expect(query.orderBy).toBe(TransactionOrderByProto.TRADE_DATE_NEWEST_FIRST);
    const [y, m, day] = todayUtc().split("-").map(Number);
    expect(filterEntries(query.filter)).toEqual([
      {
        field: FieldProto.PORTFOLIO_ID,
        operator: PositionFilterOperator.EQUALS,
        value: ID,
      },
      {
        field: FieldProto.TRADE_DATE,
        operator: PositionFilterOperator.LESS_THAN_OR_EQUALS,
        value: [y, m, day],
      },
    ]);
  });
});

describe("loadPortfolioDetail: not found (guardrail 2)", () => {
  test("no portfolio for the key is null, and nothing else is read", async () => {
    const d = deps({ fetchPortfolioProto: vi.fn(async () => null) });
    expect(await loadPortfolioDetail(ID, KEY, asDeps(d))).toBeNull();
    expect(d.fetchPosition).not.toHaveBeenCalled();
    expect(d.loadIncome).not.toHaveBeenCalled();
    expect(d.searchRecent).not.toHaveBeenCalled();
    expect(d.fetchCorporateActions).not.toHaveBeenCalled();
  });

  test.each([
    ["NOT_FOUND", 5],
    ["PERMISSION_DENIED", 7],
  ])("a broker %s is null", async (_name, code) => {
    const d = deps({
      fetchPortfolioProto: vi.fn(async () => {
        throw { code, details: "no" };
      }),
    });
    expect(await loadPortfolioDetail(ID, KEY, asDeps(d))).toBeNull();
  });

  test("UNAVAILABLE is thrown, for the page's 502", async () => {
    const d = deps({
      fetchPortfolioProto: vi.fn(async () => {
        throw { code: 14, details: "broker down" };
      }),
    });
    await expect(loadPortfolioDetail(ID, KEY, asDeps(d))).rejects.toMatchObject(
      {
        code: 14,
      }
    );
  });
});

describe("loadPortfolioDetail: owed dividends named from dividend_id (US-477)", () => {
  const SPY_ID = "47700000-0000-4000-8000-0000000000a1";
  const QQQ_ID = "47700000-0000-4000-8000-0000000000a2";
  const IEF_ID = "47700000-0000-4000-8000-0000000000a3";
  const SPY_DIVIDEND = "47700000-0000-4000-8000-0000000002a1";
  const QQQ_DIVIDEND = "47700000-0000-4000-8000-0000000002a2";

  /** SPY and QQQ both owe; IEF has income but owes nothing. Both deposits
   * sit on the cash security, as the ledger stores them. */
  function twoOwing(
    dividendIds = [SPY_DIVIDEND, QQQ_DIVIDEND]
  ): PortfolioIncomeSummary {
    const holding = (security: string, securityId: string, owed: string) => ({
      portfolioId: ID,
      portfolioName: "Model portfolio",
      security,
      securityId,
      income: owed === "0" ? "12.5" : owed,
      owed,
      settled: "0",
    });
    return {
      rows: [
        holding("SPY", SPY_ID, "1628.89"),
        holding("QQQ", QQQ_ID, "930.63"),
        holding("IEF", IEF_ID, "0"),
      ],
      owedUnavailable: false,
      settledUnavailable: false,
      owedPayments: {
        status: "ok",
        data: {
          payments: [
            {
              portfolioId: ID,
              securityId: USD,
              dividendId: dividendIds[0],
              security: null,
              amount: "1628.89",
              payDate: "2027-01-29",
            },
            {
              portfolioId: ID,
              securityId: USD,
              dividendId: dividendIds[1],
              security: null,
              amount: "930.63",
              payDate: null,
            },
          ],
          truncated: false,
        },
      },
    };
  }

  const withIncome = (income: PortfolioIncomeSummary) =>
    vi.fn(async () => ({ status: "ok" as const, data: income }));

  function sentences(detail: Awaited<ReturnType<typeof loaded>>) {
    expect(detail.income?.status).toBe("ok");
    if (detail.income?.status !== "ok") return [];
    return dividendLines(detail.income.data, ID)
      .filter((l) => l.status === "owed")
      .map(dividendSentence);
  }

  test("two owing holdings: each payment names its stock (metric 1)", async () => {
    const d = deps({
      loadIncome: withIncome(twoOwing()),
      fetchCorporateActions: actions({
        [SPY_ID]: ["47700000-0000-4000-8000-0000000003a1", SPY_DIVIDEND],
        [QQQ_ID]: [QQQ_DIVIDEND, null],
      }),
    });
    const detail = await loaded(d);
    expect(sentences(detail)).toEqual([
      "SPY: $1,628.89 owed, due 29 Jan 2027",
      "QQQ: $930.63 owed, pay date not known yet",
    ]);
    // Only the holdings with dividends owed, with the caller's key.
    expect(
      d.fetchCorporateActions.mock.calls.map((c) => c.slice(0, 2)).sort()
    ).toEqual(
      [
        [SPY_ID, KEY],
        [QQQ_ID, KEY],
      ].sort()
    );
  });

  test("an id that matches no holding reads Dividend (metric 2)", async () => {
    const d = deps({
      loadIncome: withIncome(
        twoOwing([SPY_DIVIDEND, "47700000-0000-4000-8000-0000000002ff"])
      ),
      fetchCorporateActions: actions({
        [SPY_ID]: [SPY_DIVIDEND],
        [QQQ_ID]: [QQQ_DIVIDEND],
      }),
    });
    expect(sentences(await loaded(d))).toEqual([
      "SPY: $1,628.89 owed, due 29 Jan 2027",
      "Dividend: $930.63 owed, pay date not known yet",
    ]);
  });

  test("a failed search reads Dividend; the rest of the page still loads (metric 2)", async () => {
    const d = deps({
      loadIncome: withIncome(twoOwing()),
      fetchCorporateActions: vi.fn(async (securityId: string) => {
        if (securityId === QQQ_ID) throw { code: 14, details: "search down" };
        return {
          dividends: [dividend(SPY_DIVIDEND)],
          splits: [],
          sharesHeld: null,
        };
      }),
    });
    const detail = await loaded(d);
    expect(sentences(detail)).toEqual([
      "SPY: $1,628.89 owed, due 29 Jan 2027",
      "Dividend: $930.63 owed, pay date not known yet",
    ]);
    expect(detail.holdings.status).toBe("ok");
    expect(detail.recent.status).toBe("ok");
  });

  test("every search failing: both lines read Dividend, nothing else fails", async () => {
    const d = deps({
      loadIncome: withIncome(twoOwing()),
      fetchCorporateActions: vi.fn(async () => {
        throw new Error("boom");
      }),
    });
    const detail = await loaded(d);
    expect(sentences(detail)).toEqual([
      "Dividend: $1,628.89 owed, due 29 Jan 2027",
      "Dividend: $930.63 owed, pay date not known yet",
    ]);
    expect(detail.holdings.status).toBe("ok");
  });

  test("no holding owes: no search", async () => {
    const income = twoOwing();
    income.rows = income.rows.map((r) => ({ ...r, owed: "0" }));
    const d = deps({ loadIncome: withIncome(income) });
    const detail = await loaded(d);
    expect(d.fetchCorporateActions).not.toHaveBeenCalled();
    expect(sentences(detail)).toEqual([
      "Dividend: $1,628.89 owed, due 29 Jan 2027",
      "Dividend: $930.63 owed, pay date not known yet",
    ]);
  });

  test("no owed payments, or no income: no search", async () => {
    const none = twoOwing();
    none.owedPayments = { status: "unavailable" };
    const d = deps({ loadIncome: withIncome(none) });
    await loaded(d);
    expect(d.fetchCorporateActions).not.toHaveBeenCalled();

    const failed = deps({
      loadIncome: vi.fn(async () => ({ status: "unavailable" as const })),
    });
    await loaded(failed);
    expect(failed.fetchCorporateActions).not.toHaveBeenCalled();
  });

  test("another portfolio's owing holding is never searched", async () => {
    const income = twoOwing();
    income.rows = income.rows.map((r) =>
      r.security === "QQQ" ? { ...r, portfolioId: OTHER } : r
    );
    const d = deps({
      loadIncome: withIncome(income),
      fetchCorporateActions: actions({ [SPY_ID]: [SPY_DIVIDEND] }),
    });
    await loaded(d);
    expect(d.fetchCorporateActions).toHaveBeenCalledTimes(1);
    expect(d.fetchCorporateActions.mock.calls[0][0]).toBe(SPY_ID);
  });
});

describe("loadPortfolioDetail: holdings with no market value (US-477 metric 3)", () => {
  test("2 of 3 open holdings with none: total null, counts 2 and 3", async () => {
    const detail = await loaded(
      deps({
        fetchPosition: vi.fn(async () => [
          holding("SPY", "250", "148912.5", "1"),
          holding("JEPI", "1000", undefined, undefined),
          holding("USD", "2500", undefined, undefined),
          // Closed: not an open holding, so not counted.
          holding("UST matured", "0", undefined, undefined),
        ]),
      })
    );
    expect(detail.summary).toEqual({
      marketValue: null,
      missingMarketValue: 2,
      holdingCount: 3,
      // SPY's P&L is known but JEPI's market value is not: no total, but
      // the one security with a P&L still counts.
      profitLoss: null,
      profitLossCount: 1,
    });
  });

  test("none missing: count 0, total unchanged", async () => {
    const detail = await loaded(deps());
    expect(detail.summary.missingMarketValue).toBe(0);
    expect(detail.summary.holdingCount).toBe(2);
    expect(Number(detail.summary.marketValue)).toBeCloseTo(156261.9, 6);
  });
});

describe("totalProfitLoss (US-523)", () => {
  const row = (
    security: string,
    marketValue: string | null,
    profitLoss: string | null
  ) => ({ security, quantity: "1", marketValue, profitLoss });

  test("adds up every row's P&L and counts the securities summed", () => {
    expect(
      totalProfitLoss([row("AAA", "100", "10.5"), row("BBB", "200", "-2.25")])
    ).toEqual({ value: "8.25", count: 2 });
  });

  test("any row with no market value nulls the total but keeps the count", () => {
    expect(
      totalProfitLoss([row("AAA", "100", "10"), row("BBB", null, "5")])
    ).toEqual({ value: null, count: 1 });
  });

  test("cash (no P&L) neither nulls the total nor counts", () => {
    expect(
      totalProfitLoss([
        row("AAA", "100", "10"),
        row("USD", "50", null),
        row("BBB", "200", "5"),
      ])
    ).toEqual({ value: "15", count: 2 });
  });

  test("no row with a P&L: no total and no count, never 0", () => {
    expect(totalProfitLoss([row("USD", "50", null)])).toEqual({
      value: null,
      count: 0,
    });
    expect(totalProfitLoss([])).toEqual({ value: null, count: 0 });
  });
});
