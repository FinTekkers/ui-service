/**
 * US-475: the portfolio page as rendered from its load's data.
 *  - Sections in order: Summary, Holdings, Dividends, Amortization
 *    elections, Recent transactions; Holdings has Quantity, Market value
 *    and P&L (metric 1).
 *  - The golden owed portfolio has one "$409.06 owed" line, the settled one
 *    one "$409.06 paid" line; no dividends, no Dividends section (metric 2).
 *  - A failed section says it could not be loaded and the rest still show;
 *    a missing figure shows "—", never 0 (metric 5).
 *  - US-477: with holdings that have no market value, the Summary shows
 *    "—" and how many of them have none; with none missing, no such line.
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
    summary: { marketValue: null, missingMarketValue: 1, holdingCount: 2 },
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
  test("Summary, Holdings, Dividends, Amortization elections, Recent transactions, in order", () => {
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
      "Summary",
      "Holdings",
      "Dividends",
      "Amortization elections",
      "Recent transactions",
    ]);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      OWED.name
    );
    expect(document.getElementById("elections")).not.toBeNull();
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

  test("a large portfolio shows its largest holdings and links to the rest", () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      security: `UST ${i}`,
      quantity: "1",
      marketValue: "1",
      profitLoss: "0",
    }));
    renderPage(
      detail(OWED, { holdings: { status: "ok", data: { rows, total: 2431 } } })
    );
    expect(
      screen.getByText("20 largest of 2431 open positions, by market value")
    ).toBeTruthy();
    const link = screen.getByRole("link", { name: "See all 2431 positions →" });
    expect(link.getAttribute("href")).toMatch(
      new RegExp(`^/data/positions\\?portfolioId=${OWED.id}&`)
    );
  });
});

describe("portfolio page dividends (metric 2)", () => {
  test("JEPI golden owed: exactly one line, $409.06 owed", () => {
    renderPage(detail(OWED));
    const lines = within(
      screen.getByRole("list", { name: "Dividends" })
    ).getAllByRole("listitem");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent(
      "JEPI: $409.06 owed, pay date not known yet"
    );
  });

  test("JEPI golden settled: exactly one line, $409.06 paid", () => {
    renderPage(detail(SETTLED));
    const lines = within(
      screen.getByRole("list", { name: "Dividends" })
    ).getAllByRole("listitem");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveTextContent("JEPI: $409.06 paid");
    expect(lines[0].textContent).not.toMatch(/owed/);
  });

  test("dividend income to date for each holding, as returned", () => {
    renderPage(detail(SETTLED));
    const table = screen.getByRole("table", {
      name: "Dividend income to date",
    });
    expect(
      within(table)
        .getAllByRole("cell")
        .map((c) => c.textContent)
    ).toEqual(["JEPI", "$409.06"]);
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

  test("a failed positions call says so; Summary shows —; the rest render", () => {
    renderPage(detail(OWED, { holdings: { status: "unavailable" } }));
    const section = screen.getByRole("region", { name: "Holdings" });
    expect(within(section).getByRole("alert")).toHaveTextContent(
      "Holdings could not be loaded."
    );
    expect(screen.getByTestId("summary-market-value")).toHaveTextContent("—");
    expect(screen.getByRole("list", { name: "Dividends" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Amortization elections" })
    ).toBeTruthy();
    expect(
      screen.getByRole("region", { name: "Recent transactions" })
    ).toBeTruthy();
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
        },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe(
      "$312,486.20"
    );
  });
});

describe("holdings with no market value (US-477 metric 3)", () => {
  test("2 of 3 missing: — and the count, outside the figure", () => {
    renderPage(
      detail(OWED, {
        summary: { marketValue: null, missingMarketValue: 2, holdingCount: 3 },
      })
    );
    expect(screen.getByTestId("summary-market-value").textContent).toBe("—");
    const missing = screen.getByTestId("summary-market-value-missing");
    expect(missing.textContent?.trim()).toBe(
      "2 of 3 holdings have no market value"
    );
    const summary = screen.getByRole("region", { name: "Summary" });
    expect(summary.contains(missing)).toBe(true);
  });

  test("none missing: no such line", () => {
    renderPage(
      detail(OWED, {
        summary: {
          marketValue: "312486.2",
          missingMarketValue: 0,
          holdingCount: 3,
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
        summary: { marketValue: null, missingMarketValue: 0, holdingCount: 0 },
      })
    );
    expect(screen.queryByTestId("summary-market-value-missing")).toBeNull();
  });
});

test("no item numbers or build notes on screen", () => {
  const { container } = renderPage(detail(OWED));
  expect(container.textContent).not.toMatch(/US-\d/);
  expect(container.textContent).not.toMatch(/moved here/i);
});
