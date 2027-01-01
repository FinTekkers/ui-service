/**
 * US-475: the portfolio page as rendered from its load's data.
 * US-523: a header with the name and two actions, three headline figures,
 * then Holdings, Dividends, Recent transactions and Amortization elections
 * last. The figures equal the rows' sums; a missing one shows "—", never 0.
 *  - Holdings has Quantity, Market value and P&L (metric 1).
 *  - The golden owed portfolio has one "$409.06 owed" row, the settled one
 *    one "$409.06 paid" row; no dividends, no Dividends section (metric 2).
 *  - A failed section says it could not be loaded and the rest still show;
 *    a missing figure shows "—", never 0 (metric 5).
 *  - US-477: with holdings that have no market value, the market value
 *    figure shows "—" and how many of them have none; with none missing, no
 *    such line.
 *  - No item numbers or build notes on screen.
 */
import { cleanup, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import Page from "../routes/(authenticated)/data/portfolios/[portfolioId=uuid]/+page.svelte";
import type { PortfolioDetail } from "$lib/server/portfolio-detail";
import type { PortfolioIncomeSummary } from "$lib/income";
import type { TransactionData } from "$lib/transactions";
import {
  GOLDEN_CREDIT,
  US453_PORTFOLIOS,
  US453_DIVIDEND_ID,
  US453_SECURITIES,
} from "./fixtures/income-us453";
import { US475_NO_DIVIDENDS } from "./fixtures/portfolio-detail-us475";

const OWED = US453_PORTFOLIOS.owed;
const SETTLED = US453_PORTFOLIOS.settled;

/** loadIncome's golden summary, kept to `portfolioId` as the load does. */
function golden(portfolioId: string): PortfolioIncomeSummary {
  const rows = [
    {
      portfolioId: OWED.id,
      portfolioName: OWED.name,
      security: "JEPI",
      securityId: US453_SECURITIES.jepi.uuid,
      income: GOLDEN_CREDIT,
      owed: GOLDEN_CREDIT,
      settled: "0",
    },
    {
      portfolioId: SETTLED.id,
      portfolioName: SETTLED.name,
      security: "JEPI",
      securityId: US453_SECURITIES.jepi.uuid,
      income: GOLDEN_CREDIT,
      owed: "0",
      settled: GOLDEN_CREDIT,
    },
  ];
  const payments = [
    {
      portfolioId: OWED.id,
      securityId: US453_SECURITIES.usd.uuid,
      dividendId: US453_DIVIDEND_ID,
      // As the load names it from the dividend's uuid.
      security: "JEPI",
      amount: GOLDEN_CREDIT,
      payDate: null,
    },
  ];
  return {
    rows: rows.filter((r) => r.portfolioId === portfolioId),
    owedUnavailable: false,
    settledUnavailable: false,
    owedPayments: {
      status: "ok",
      data: {
        payments: payments.filter((p) => p.portfolioId === portfolioId),
        truncated: false,
      },
    },
  };
}

const RECENT = [
  { transactionTradeDate: "2026-12-24", transactionId: "JEPI" },
  { transactionTradeDate: "2026-12-23", transactionId: "JEPI" },
] as TransactionData[];

function detail(
  portfolio: { id: string; name: string },
  over: Partial<PortfolioDetail> = {}
): PortfolioDetail {
  return {
    portfolio,
    today: "2026-12-25",
    summary: {
      marketValue: null,
      missingMarketValue: 1,
      holdingCount: 2,
      profitLoss: null,
      profitLossCount: 1,
    },
    holdings: {
      status: "ok",
      data: {
        total: 2,
        rows: [
          {
            security: "JEPI",
            quantity: "1000",
            marketValue: null,
            profitLoss: null,
          },
          {
            security: "UST 4.125% 15 Nov 2032",
            quantity: "100000",
            marketValue: "98421.9",
            profitLoss: "-1042.1",
          },
        ],
      },
    },
    income: { status: "ok", data: golden(portfolio.id) },
    elections: {
      asOf: "2026-12-24T16:02:00.000Z",
      elections: {
        bondPremium: 0,
        marketDiscountInclusion: 0,
        marketDiscountAccrual: 0,
      },
    },
    recent: { status: "ok", data: RECENT },
    ...over,
  };
}

function renderPage(data: PortfolioDetail) {
  return render(Page, {
    props: { data: { ...data, user: undefined } as any, form: null }, // eslint-disable-line @typescript-eslint/no-explicit-any
  });
}

afterEach(() => cleanup());

describe("portfolio page sections (metric 1)", () => {
  test("Holdings, Dividends, Recent transactions, Amortization elections, in order", () => {
    const { container } = renderPage(detail(OWED));
    const names = [
      ...container.querySelectorAll(
        "section[aria-label], section[aria-labelledby]"
      ),
    ].map((s) => {
      const label = s.getAttribute("aria-label");
      if (label) return label;
      return container
        .querySelector(`#${s.getAttribute("aria-labelledby")}`)
        ?.textContent?.trim();
    });
    expect(names).toEqual([
      "Holdings",
      "Dividends",
      "Recent transactions",
      "Amortization elections",
    ]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      OWED.name
    );
    expect(document.getElementById("elections")).not.toBeNull();
  });

  test("the header names the portfolio, counts its positions, and links out", () => {
    renderPage(detail(OWED));
    expect(screen.getByText("Portfolio")).toBeInTheDocument();
    expect(
      screen.getByText("2 open positions, valued at the latest prices.")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "← Portfolios" })).toHaveAttribute(
      "href",
      "/data/portfolios"
    );
    expect(
      screen.getByRole("link", { name: "All transactions" })
    ).toHaveAttribute("href", `/data/transactions?portfolioId=${OWED.id}`);
    const positions = screen.getByRole("link", { name: "Positions" });
    const params = new URL(positions.getAttribute("href")!, "http://localhost")
      .searchParams;
    expect(params.get("portfolioId")).toBe(OWED.id);
  });

  test("Holdings has Quantity, Market value and P&L, with the row's figures", () => {
    renderPage(detail(OWED));
    const table = screen.getByRole("table", { name: "Holdings" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Security", "Quantity", "Market value", "P&L"]);
    const bond = within(table)
      .getAllByRole("row")
      .find((r) => r.textContent?.includes("UST 4.125%"))!;
    expect(
      within(bond)
        .getAllByRole("cell")
        .map((c) => c.textContent)
    ).toEqual([
      "UST 4.125% 15 Nov 2032",
      "100,000",
      "$98,421.90",
      "-$1,042.10",
    ]);
  });

  test("recent transactions in the order sent, with a link to all of them", () => {
    renderPage(detail(OWED));
    const section = screen.getByRole("region", { name: "Recent transactions" });
    const dates = within(section)
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell")[0].textContent);
    expect(dates).toEqual(["2026-12-24", "2026-12-23"]);
    expect(
      within(section).getByRole("link", { name: "All transactions →" })
    ).toHaveAttribute("href", `/data/transactions?portfolioId=${OWED.id}`);
  });

  test("a large portfolio counts its positions with commas and links to the rest", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      security: `UST ${i}`,
      quantity: "1",
      marketValue: "1",
      profitLoss: "0",
    }));
    renderPage(
      detail(OWED, {
        holdings: { status: "ok", data: { rows, total: 2431 } },
        summary: {
          marketValue: "2431",
          missingMarketValue: 0,
          holdingCount: 2431,
          profitLoss: "0",
          profitLossCount: 20,
        },
      })
    );
    expect(screen.getByText("20 of 2,431 open positions")).toBeInTheDocument();
    const link = screen.getByRole("link", {
      name: "See all 2,431 positions →",
    });
    expect(link.getAttribute("href")).toMatch(
      new RegExp(`^/data/positions\\?portfolioId=${OWED.id}&`)
    );
    expect(
      screen.getByText("2,431 open positions, valued at the latest prices.")
    ).toBeInTheDocument();
  });
});

describe("portfolio page dividends (metric 2)", () => {
  test("JEPI golden owed: one row, $409.06 owed with its income to date", () => {
    renderPage(detail(OWED));
    const table = screen.getByRole("table", { name: "Dividends" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Holding", "Status", "Amount", "Income to date"]);
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(
      within(rows[0])
        .getAllByRole("cell")
        .map((c) => c.textContent)
    ).toEqual(["JEPI", "Owed, pay date not known yet", "$409.06", "$409.06"]);
  });

  test("JEPI golden settled: one row, $409.06 paid", () => {
    renderPage(detail(SETTLED));
    const table = screen.getByRole("table", { name: "Dividends" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(1);
    expect(
      within(rows[0])
        .getAllByRole("cell")
        .map((c) => c.textContent)
    ).toEqual(["JEPI", "Paid", "$409.06", "$409.06"]);
    expect(rows[0].textContent).not.toMatch(/owed/);
  });

  test("a holding with two dividend lines shows its income on the first only", () => {
    const income = golden(OWED.id);
    income.owedPayments = {
      status: "ok",
      data: {
        payments: [
          {
            portfolioId: OWED.id,
            securityId: US453_SECURITIES.usd.uuid,
            dividendId: US453_DIVIDEND_ID,
            security: "JEPI",
            amount: "200",
            payDate: null,
          },
          {
            portfolioId: OWED.id,
            securityId: US453_SECURITIES.usd.uuid,
            dividendId: US453_DIVIDEND_ID,
            security: "JEPI",
            amount: "209.06",
            payDate: null,
          },
        ],
        truncated: false,
      },
    };
    renderPage(detail(OWED, { income: { status: "ok", data: income } }));
    const rows = within(screen.getByRole("table", { name: "Dividends" }))
      .getAllByRole("row")
      .slice(1);
    expect(rows).toHaveLength(2);
    expect(
      within(rows[0])
        .getAllByRole("cell")
        .map((c) => c.textContent)[3]
    ).toBe("$409.06");
    expect(
      within(rows[1])
        .getAllByRole("cell")
        .map((c) => c.textContent)[3]
    ).toBe("—");
  });

  test("a portfolio with no dividends has no Dividends section", () => {
    renderPage(
      detail(US475_NO_DIVIDENDS, {
        income: { status: "ok", data: golden(US475_NO_DIVIDENDS.id) },
      })
    );
    expect(screen.getByRole("heading", { name: "Holdings" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Dividends" })).toBeNull();
  });
});

describe("portfolio page failures and missing figures (metric 5)", () => {
  test("a failed income call says so; it is not hidden like no dividends", () => {
    renderPage(detail(OWED, { income: { status: "unavailable" } }));
    const section = screen.getByRole("region", { name: "Dividends" });
    expect(within(section).getByRole("alert")).toHaveTextContent(
      "Dividends could not be loaded."
    );
    expect(screen.getByRole("table", { name: "Holdings" })).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Recent transactions" })
    ).toBeTruthy();
  });

  test("a failed positions call says so; the market value is —; the rest render", () => {
    renderPage(
      detail(OWED, {
        holdings: { status: "unavailable" },
        summary: {
          marketValue: null,
          missingMarketValue: 0,
          holdingCount: 0,
          profitLoss: null,
          profitLossCount: 0,
        },
      })
    );
    const section = screen.getByRole("region", { name: "Holdings" });
    expect(within(section).getByRole("alert")).toHaveTextContent(
      "Holdings could not be loaded."
    );
    expect(screen.getByTestId("summary-market-value")).toHaveTextContent("—");
    expect(screen.getByRole("table", { name: "Dividends" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Amortization elections" })
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Recent transactions" })
    ).toBeTruthy();
  });

  test("a failed positions call is unknown, not zero: no '0 open positions'", () => {
    const { container } = renderPage(
      detail(OWED, {
        holdings: { status: "unavailable" },
        summary: {
          marketValue: null,
          missingMarketValue: 0,
          holdingCount: 0,
          profitLoss: null,
          profitLossCount: 0,
        },
      })
    );
    // The lede says so too, not "0 open positions".
    expect(
      screen.getByText("Holdings could not be loaded.", {
        selector: ".pro-lede",
      })
    ).toBeTruthy();
    expect(container.textContent).not.toMatch(/0 open positions/);
    expect(container.textContent).not.toMatch(/0 securit/);
    const profit = screen
      .getByTestId("summary-profit-loss")
      .closest(".pro-figure")!;
    expect(profit.querySelector(".pro-figure-note")).toBeNull();
  });

  test("a failed transaction search says so", () => {
    renderPage(detail(OWED, { recent: { status: "unavailable" } }));
    const section = screen.getByRole("region", { name: "Recent transactions" });
    expect(within(section).getByRole("alert")).toHaveTextContent(
      "Recent transactions could not be loaded."
    );
  });

  test("a missing figure shows —, never 0", () => {
    renderPage(detail(OWED));
    expect(screen.getByTestId("summary-market-value").textContent).toBe("—");
    expect(screen.getByTestId("summary-profit-loss").textContent).toBe("—");
    const jepi = within(screen.getByRole("table", { name: "Holdings" }))
      .getAllByRole("row")
      .find((r) => r.textContent?.startsWith("JEPI"))!;
    const cells = within(jepi)
      .getAllByRole("cell")
      .map((c) => c.textContent);
    expect(cells).toEqual(["JEPI", "1,000", "—", "—"]);
    expect(cells).not.toContain("0");
    expect(cells).not.toContain("$0.00");
  });

  test("a known market value shows as dollars", () => {
    renderPage(
      detail(OWED, {
        summary: {
          marketValue: "312486.2",
          missingMarketValue: 0,
          holdingCount: 2,
          profitLoss: "173.2",
          profitLossCount: 2,
        },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe(
      "$312,486.20"
    );
    expect(screen.getByTestId("summary-profit-loss").textContent).toBe(
      "+$173.20"
    );
  });
});

describe("holdings with no market value (US-477 metric 3)", () => {
  test("2 of 3 missing: — and the count, under the figure", () => {
    renderPage(
      detail(OWED, {
        summary: {
          marketValue: null,
          missingMarketValue: 2,
          holdingCount: 3,
          profitLoss: null,
          profitLossCount: 1,
        },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe("—");
    const missing = screen.getByTestId("summary-market-value-missing");
    expect(missing.textContent?.trim()).toBe(
      "2 of 3 holdings have no market value"
    );
    const card = screen
      .getByTestId("summary-market-value")
      .closest(".pro-figure")!;
    expect(card.contains(missing)).toBe(true);
  });

  test("none missing: no such line", () => {
    renderPage(
      detail(OWED, {
        summary: {
          marketValue: "312486.2",
          missingMarketValue: 0,
          holdingCount: 3,
          profitLoss: "173.2",
          profitLossCount: 2,
        },
      })
    );
    expect(screen.queryByTestId("summary-market-value-missing")).toBeNull();
    expect(screen.queryByText(/no market value/)).toBeNull();
  });

  test("holdings not loaded: no count line", () => {
    renderPage(
      detail(OWED, {
        holdings: { status: "unavailable" },
        summary: {
          marketValue: null,
          missingMarketValue: 0,
          holdingCount: 0,
          profitLoss: null,
          profitLossCount: 0,
        },
      })
    );
    expect(screen.queryByTestId("summary-market-value-missing")).toBeNull();
  });
});

const P523 = "52300000-0000-4000-8000-000000000001";

/** Three owed lines (dated, undated, earlier-dated), a cash row and an
 * income-only holding: the US-523 figure fixture. */
function us523Income(): PortfolioIncomeSummary {
  const row = (
    security: string,
    income: string | null
  ): PortfolioIncomeSummary["rows"][number] => ({
    portfolioId: P523,
    portfolioName: "US-523",
    security,
    securityId: `sec-${security.toLowerCase()}`,
    income,
    owed: "0",
    settled: "0",
  });
  return {
    rows: [
      row("AAA", "30"),
      row("BBB", "45"),
      row("CCC", null),
      row("DDD", "25"),
    ],
    owedUnavailable: false,
    settledUnavailable: false,
    owedPayments: {
      status: "ok",
      data: {
        payments: [
          {
            portfolioId: P523,
            securityId: null,
            dividendId: null,
            security: "AAA",
            amount: "100",
            payDate: "2027-03-01",
          },
          {
            portfolioId: P523,
            securityId: null,
            dividendId: null,
            security: "CCC",
            amount: "10",
            payDate: null,
          },
          {
            portfolioId: P523,
            securityId: null,
            dividendId: null,
            security: "BBB",
            amount: "90.94",
            payDate: "2027-01-29",
          },
        ],
        truncated: false,
      },
    },
  };
}

function us523Detail(
  over: Partial<PortfolioDetail> = {},
  income: PortfolioIncomeSummary = us523Income()
): PortfolioDetail {
  return detail(
    { id: P523, name: "US-523" },
    {
      holdings: {
        status: "ok",
        data: {
          total: 3,
          rows: [
            {
              security: "AAA",
              quantity: "100",
              marketValue: "1000",
              profitLoss: "100",
            },
            {
              security: "BBB",
              quantity: "200",
              marketValue: "2000",
              profitLoss: "-50",
            },
            {
              security: "USD",
              quantity: "1000",
              marketValue: "1000",
              profitLoss: null,
            },
          ],
        },
      },
      summary: {
        marketValue: "4000",
        missingMarketValue: 0,
        holdingCount: 3,
        profitLoss: "50",
        profitLossCount: 2,
      },
      income: { status: "ok", data: income },
      ...over,
    }
  );
}

describe("US-523 top figures (metric 1)", () => {
  test("the figures equal the rows' sums, with the earliest pay date", () => {
    renderPage(us523Detail());
    // 1000 + 2000 + 1000, cash included.
    expect(screen.getByTestId("summary-market-value").textContent).toBe(
      "$4,000.00"
    );
    // 100 - 50, over the 2 securities with a P&L; cash shows —.
    expect(screen.getByTestId("summary-profit-loss").textContent).toBe(
      "+$50.00"
    );
    const profit = screen
      .getByTestId("summary-profit-loss")
      .closest(".pro-figure")!;
    expect(profit.querySelector(".pro-figure-note")?.textContent).toBe(
      "2 securities"
    );
    const usd = within(screen.getByRole("table", { name: "Holdings" }))
      .getAllByRole("row")
      .find((r) => r.textContent?.startsWith("USD"))!;
    expect(
      within(usd)
        .getAllByRole("cell")
        .map((c) => c.textContent)[3]
    ).toBe("—");
    // 100 + 10 + 90.94; DDD's income-only 25 is left out.
    expect(screen.getByTestId("summary-dividends-owed").textContent).toBe(
      "$200.94"
    );
    const owed = screen
      .getByTestId("summary-dividends-owed")
      .closest(".pro-figure")!;
    expect(owed.querySelector(".pro-figure-note")?.textContent).toBe(
      "BBB due 29 Jan 2027"
    );
    expect(screen.getByText("3 dividends")).toBeInTheDocument();
  });

  test("a missing price nulls the market value and the P&L, never $0.00", () => {
    const { container } = renderPage(
      us523Detail({
        holdings: {
          status: "ok",
          data: {
            total: 3,
            rows: [
              {
                security: "AAA",
                quantity: "100",
                marketValue: null,
                profitLoss: "100",
              },
              {
                security: "BBB",
                quantity: "200",
                marketValue: "2000",
                profitLoss: "-50",
              },
              {
                security: "USD",
                quantity: "1000",
                marketValue: "1000",
                profitLoss: null,
              },
            ],
          },
        },
        summary: {
          marketValue: null,
          missingMarketValue: 1,
          holdingCount: 3,
          profitLoss: null,
          profitLossCount: 2,
        },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe("—");
    expect(screen.getByTestId("summary-profit-loss").textContent).toBe("—");
    expect(container.textContent).not.toContain("$0.00");
  });

  test("owed payments failed to load: dividends owed is —, never $0.00", () => {
    const income = us523Income();
    income.owedPayments = { status: "unavailable" };
    const { container } = renderPage(us523Detail({}, income));
    expect(screen.getByTestId("summary-dividends-owed").textContent).toBe("—");
    expect(container.textContent).not.toContain("$0.00");
  });

  test("an owed amount of null: dividends owed is —, never $0.00", () => {
    const income = us523Income();
    if (income.owedPayments.status !== "ok") throw new Error("fixture");
    income.owedPayments.data.payments[0].amount = null;
    const { container } = renderPage(us523Detail({}, income));
    expect(screen.getByTestId("summary-dividends-owed").textContent).toBe("—");
    expect(container.textContent).not.toContain("$0.00");
  });

  test("no dated owed line: no date text in the figure", () => {
    const income = us523Income();
    if (income.owedPayments.status !== "ok") throw new Error("fixture");
    for (const p of income.owedPayments.data.payments) p.payDate = null;
    renderPage(us523Detail({}, income));
    expect(screen.getByTestId("summary-dividends-owed").textContent).toBe(
      "$200.94"
    );
    const owed = screen
      .getByTestId("summary-dividends-owed")
      .closest(".pro-figure")!;
    expect(owed.querySelector(".pro-figure-note")).toBeNull();
  });

  test.each([[""], ["1970-01-01T00:00:00Z"], ["1970-01-01T05:00:00.000Z"]])(
    "never saved (%s): no Last saved, no 1970, no Not saved yet",
    (asOf) => {
      const elections = detail(OWED).elections;
      const { container } = renderPage(
        detail(OWED, { elections: { ...elections, asOf } })
      );
      expect(container.textContent).not.toContain("Last saved");
      expect(container.textContent).not.toContain("1970");
      expect(container.textContent).not.toContain("Not saved yet");
    }
  );

  test("a real save date still shows Last saved", () => {
    renderPage(detail(OWED));
    expect(screen.getByText(/Last saved/)).toHaveTextContent(
      "Last saved 2026-12-24 16:02 UTC."
    );
  });

  test("21 holdings: the figures add up all 21 and the list says 20 of 21", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      security: `UST ${21 - i}`,
      quantity: "10",
      marketValue: String((21 - i) * 1000),
      profitLoss: "1",
    }));
    renderPage(
      us523Detail({
        holdings: { status: "ok", data: { rows, total: 21 } },
        summary: {
          marketValue: "231000",
          missingMarketValue: 0,
          holdingCount: 21,
          profitLoss: "21",
          profitLossCount: 21,
        },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe(
      "$231,000.00"
    );
    expect(screen.getByTestId("summary-profit-loss").textContent).toBe(
      "+$21.00"
    );
    expect(screen.getByText("20 of 21 open positions")).toBeInTheDocument();
    expect(
      within(screen.getByRole("table", { name: "Holdings" }))
        .getAllByRole("row")
        .slice(1)
    ).toHaveLength(20);
  });
});

test("no item numbers or build notes on screen", () => {
  const { container } = renderPage(detail(OWED));
  expect(container.textContent).not.toMatch(/US-\d/);
  expect(container.textContent).not.toMatch(/moved here/i);
});
