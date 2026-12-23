/**
 * US-453: the portfolios page's income card (IncomeSummary.svelte). It
 * shows each figure as sent: 409.06 dividend income on its own, 409.06
 * owed and 0 settled for the PENDING portfolio, the reverse for the
 * SETTLED one (metrics 1 and 2). A figure that is not known shows "—",
 * never 0; an owed payment with no pay date says "Pay date not known yet";
 * a failed income read says unavailable while the portfolio list still
 * renders (guardrail 3).
 */
import { cleanup, render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import IncomeSummary from "../components/widgets/IncomeSummary.svelte";
import PortfoliosPage from "../routes/(authenticated)/data/portfolios/+page.svelte";
import type { PortfolioIncomeSummary } from "$lib/income";
import { GOLDEN_CREDIT, US453_PORTFOLIOS } from "./fixtures/income-us453";

const OWED = US453_PORTFOLIOS.owed;
const SETTLED = US453_PORTFOLIOS.settled;

const GOLDEN: PortfolioIncomeSummary = {
  rows: [
    {
      portfolioId: OWED.id,
      portfolioName: OWED.name,
      security: "JEPI",
      income: GOLDEN_CREDIT,
      owed: GOLDEN_CREDIT,
      settled: "0",
    },
    {
      portfolioId: SETTLED.id,
      portfolioName: SETTLED.name,
      security: "JEPI",
      income: GOLDEN_CREDIT,
      owed: "0",
      settled: GOLDEN_CREDIT,
    },
  ],
  owedUnavailable: false,
  settledUnavailable: false,
  owedPayments: {
    status: "ok",
    data: {
      payments: [
        { portfolioId: OWED.id, amount: GOLDEN_CREDIT, payDate: "2026-12-03" },
      ],
      truncated: false,
    },
  },
};

/** The income table's rows, keyed by column header. */
function incomeRows(): Record<string, string>[] {
  const table = screen.getByRole("table", { name: "Dividend income" });
  const headers = within(table)
    .getAllByRole("columnheader")
    .map((th) => (th.textContent ?? "").trim());
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) =>
      Object.fromEntries(
        Array.from(tr.querySelectorAll("td")).map((td, i) => [
          headers[i],
          (td.textContent ?? "").trim(),
        ])
      )
    );
}

describe("IncomeSummary", () => {
  afterEach(() => cleanup());

  test("the golden fixture: income, owed and settled as sent (metrics 1 and 2)", () => {
    render(IncomeSummary, {
      props: { section: { status: "ok", data: GOLDEN } },
    });
    expect(
      screen.getByRole("heading", { name: "Dividend income and owed cash" })
    ).toBeTruthy();
    expect(incomeRows()).toEqual([
      {
        Portfolio: OWED.name,
        Security: "JEPI",
        "Dividend income": "409.06",
        "Owed (PENDING)": "409.06",
        Settled: "0",
      },
      {
        Portfolio: SETTLED.name,
        Security: "JEPI",
        "Dividend income": "409.06",
        "Owed (PENDING)": "0",
        Settled: "409.06",
      },
    ]);
    expect(screen.getByText(/not part of price P&L/)).toBeTruthy();
    const payments = screen.getByRole("list", { name: "Owed payments" });
    expect(payments.textContent).toContain(OWED.name);
    expect(payments.textContent).toContain("409.06");
    expect(payments.textContent).toContain("Pay date 2026-12-03");
  });

  test("a figure that is not known shows —, an empty one 0", () => {
    render(IncomeSummary, {
      props: {
        section: {
          status: "ok",
          data: {
            ...GOLDEN,
            settledUnavailable: true,
            rows: [
              { ...GOLDEN.rows[0], income: null, owed: "0", settled: null },
            ],
          },
        },
      },
    });
    expect(incomeRows()).toEqual([
      {
        Portfolio: OWED.name,
        Security: "JEPI",
        "Dividend income": "—",
        "Owed (PENDING)": "0",
        Settled: "—",
      },
    ]);
    expect(screen.getByRole("alert").textContent).toContain(
      "Settled cash could not be loaded"
    );
  });

  test("an owed payment with no pay date says Pay date not known yet", () => {
    render(IncomeSummary, {
      props: {
        section: {
          status: "ok",
          data: {
            ...GOLDEN,
            owedPayments: {
              status: "ok",
              data: {
                payments: [
                  {
                    portfolioId: OWED.id,
                    amount: GOLDEN_CREDIT,
                    payDate: null,
                  },
                ],
                truncated: false,
              },
            },
          },
        },
      },
    });
    const payments = screen.getByRole("list", { name: "Owed payments" });
    expect(payments.textContent).toContain("Pay date not known yet");
    expect(payments.textContent).toContain("409.06");
  });

  test("no owed payments and no holdings say so, with no error", () => {
    render(IncomeSummary, {
      props: {
        section: {
          status: "ok",
          data: {
            ...GOLDEN,
            rows: [],
            owedPayments: {
              status: "ok",
              data: { payments: [], truncated: false },
            },
          },
        },
      },
    });
    expect(screen.getByText("No equity or ETF holdings")).toBeTruthy();
    expect(screen.getByText("No owed dividend payments")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("portfolios page: a failed income read (guardrail 3)", () => {
  afterEach(() => cleanup());

  test("the card says unavailable and the portfolio rows still render", () => {
    render(PortfoliosPage, {
      props: {
        data: {
          portfolioData: [OWED, SETTLED].map((p) => ({
            portfolioName: p.name,
            portfolioAsOf: "2026-12-23",
            portfolioId: p.id,
            uuidHex: "",
          })),
          income: { status: "unavailable" },
          transactions: [],
          selectedPortfolioId: null,
          elections: null,
          electionsError: null,
          user: undefined,
        } as any, // eslint-disable-line @typescript-eslint/no-explicit-any
        form: null,
      },
    });
    expect(screen.getByText("Dividend income unavailable")).toBeTruthy();
    expect(screen.queryByRole("table", { name: "Dividend income" })).toBeNull();
    expect(screen.getAllByText(OWED.name).length).toBeGreaterThan(0);
    expect(screen.getAllByText(SETTLED.name).length).toBeGreaterThan(0);
  });
});
