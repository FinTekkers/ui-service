/**
 * US-475: a portfolio's own page, in a browser, on the mock broker with the
 * JEPI golden fixture and a third portfolio with no dividends.
 *
 * - Metric 1: clicking a name on /data/portfolios opens
 *   /data/portfolios/<id> with Summary, Holdings (quantity, market value,
 *   P&L), Amortization elections and Recent transactions in order. Recent
 *   transactions are the ledger's latest 20, newest first, none after today
 *   (the fixture has a maturity 30 years ahead), asked for with limit 20,
 *   order_by newest first and TRADE_DATE <= today. An old
 *   ?portfolioId=<id> link redirects there. The list has no dividend card,
 *   elections panel or transaction history.
 * - Metric 2 (and US-453's golden checks): "JEPI golden owed" has exactly
 *   one dividend line, "$409.06 owed"; "JEPI golden settled" exactly one,
 *   "$409.06 paid", also after a reload. No dividends, no Dividends section.
 * - US-477: the owed credit sits on the cash security, as the ledger stores
 *   it; the line names JEPI, found by searching JEPI's dividends (and only
 *   JEPI's) for its dividend_id. The Summary says how many holdings have no
 *   market value.
 * - Metric 4: at 375 px neither page scrolls sideways and no dividend amount
 *   is clipped.
 * - Metric 5: a failed income call or positions call says so in its section
 *   and the rest still render; a missing figure shows "—".
 * - Guardrail 2: an unknown id shows "Portfolio not found".
 *
 * Mocks only, never the live ledger (8082), broker (8085) or the production
 * tenant: this spec starts its own in-process gRPC broker
 * (fixtures/mock-income-broker.ts) and its own `node build/index.js`
 * pointed at it, both on free ports (never 4203). It ignores the config's
 * baseURL and the stored e2e key and sets its own ft_api_key cookie.
 *
 * Needs a fresh `npm run build` (scripts/checks/e2e.sh builds first).
 */
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";
import {
  startMockIncomeBroker,
  type MockIncomeBroker,
} from "./fixtures/mock-income-broker";
import { portfolioIdFromRow } from "./fixtures/portfolio-row";
import {
  GOLDEN_CREDIT,
  US453_PORTFOLIOS,
  US453_SECURITIES,
} from "../../src/tests/fixtures/income-us453";
import {
  US475_BOND_ROW,
  US475_NO_DIVIDENDS,
} from "../../src/tests/fixtures/portfolio-detail-us475";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const OWED = US453_PORTFOLIOS.owed;
const SETTLED = US453_PORTFOLIOS.settled;
const SECTIONS = [
  "Summary",
  "Holdings",
  "Amortization elections",
  "Recent transactions",
];

let broker: MockIncomeBroker;
let server: ChildProcess;
let serverLog = "";
let baseURL = "";

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const address = srv.address();
      srv.close(() =>
        typeof address === "object" && address
          ? resolve(address.port)
          : reject(new Error("no port"))
      );
    });
  });
}

test.beforeAll(async () => {
  test.setTimeout(120_000);
  if (!existsSync("build/index.js")) {
    throw new Error(
      "build/index.js is missing: run `npm run build` before this spec"
    );
  }
  broker = await startMockIncomeBroker();
  const port = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["build/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      ORIGIN: baseURL,
      // The mock, never the host broker e2e.sh exports.
      BROKER_HOST: broker.address,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout?.on("data", (d) => (serverLog += d));
  server.stderr?.on("data", (d) => (serverLog += d));

  // Readiness poll, not a fixed sleep.
  const deadline = Date.now() + 90_000;
  for (;;) {
    if (server.exitCode !== null) {
      throw new Error(`UI server exited before it was ready:\n${serverLog}`);
    }
    try {
      if ((await fetch(`${baseURL}/login`)).ok) break;
    } catch {
      /* not listening yet */
    }
    if (Date.now() > deadline) {
      throw new Error(`UI server not ready at ${baseURL}:\n${serverLog}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
});

test.afterAll(async () => {
  server?.kill();
  await broker?.close();
});

test.afterEach(() => broker?.setFailures({ income: false, positions: false }));

async function fixtureContext(
  browser: Browser,
  viewport?: { width: number; height: number }
): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL, viewport });
  await context.addCookies([
    { name: "ft_api_key", value: "e2e-fixture", url: baseURL },
  ]);
  // Same-origin only: third-party requests (fonts, analytics) are aborted.
  const origin = new URL(baseURL).origin;
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
  return context;
}

const today = () => new Date().toISOString().slice(0, 10);

/** The page's section names, in document order. */
async function sectionNames(page: Page): Promise<string[]> {
  return page.locator("main section").evaluateAll((sections) =>
    sections.map((s) => {
      const label = s.getAttribute("aria-label");
      if (label) return label;
      const id = s.getAttribute("aria-labelledby");
      return (id && document.getElementById(id)?.textContent?.trim()) || "";
    })
  );
}

function dividendLines(page: Page) {
  return page
    .getByRole("list", { name: "Dividends", exact: true })
    .getByRole("listitem");
}

async function expectListIsPlain(page: Page) {
  await expect(page.getByRole("heading", { name: "Portfolios" })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Dividend income and owed cash")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: /Amorti[sz]ation elections/ })
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Transaction History" })
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Dividends", exact: true })
  ).toHaveCount(0);
}

test.describe("portfolio page (US-475)", () => {
  test("the name opens the page: sections in order, holdings with P&L, the latest 20 transactions (metric 1)", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto("/data/portfolios");
    await expectListIsPlain(page);

    const row = page.locator("table tbody tr", {
      hasText: US475_NO_DIVIDENDS.name,
    });
    expect(await portfolioIdFromRow(row)).toBe(US475_NO_DIVIDENDS.id);
    await row
      .getByRole("link", { name: US475_NO_DIVIDENDS.name, exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/data/portfolios/${US475_NO_DIVIDENDS.id}$`)
    );
    await expect(
      page.getByRole("heading", { level: 1, name: US475_NO_DIVIDENDS.name })
    ).toBeVisible();

    // No dividends: Holdings first (the page has loaded), then no section.
    await expect(page.getByRole("heading", { name: "Holdings" })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Dividends", exact: true })
    ).toHaveCount(0);
    expect(await sectionNames(page)).toEqual(SECTIONS);

    const holdings = page.getByRole("table", { name: "Holdings" });
    await expect(holdings.getByRole("columnheader")).toHaveText([
      "Security",
      "Quantity",
      "Market value",
      "P&L",
    ]);
    // The matured, zero-quantity row is not an open position.
    await expect(holdings.locator("tbody tr")).toHaveCount(1);
    await expect(
      holdings.locator("tbody tr").first().getByRole("cell")
    ).toHaveText([
      US475_BOND_ROW.security,
      US475_BOND_ROW.quantity,
      US475_BOND_ROW.marketValue,
      US475_BOND_ROW.profitLoss,
    ]);

    // The latest 20 of 25 past trades, newest first; the maturity 30 years
    // ahead is not among them.
    const recent = page.getByRole("region", { name: "Recent transactions" });
    const rows = recent.locator("tbody tr");
    await expect(rows).toHaveCount(20);
    const dates = await rows.evaluateAll((trs) =>
      trs.map((tr) => tr.querySelector("td")?.textContent?.trim() ?? "")
    );
    expect(dates).toEqual([...dates].sort().reverse());
    expect(new Set(dates).size).toBe(20);
    for (const date of dates) expect(date <= today()).toBe(true);
    await expect(
      recent.getByRole("link", { name: "All transactions →" })
    ).toHaveAttribute(
      "href",
      `/data/transactions?portfolioId=${US475_NO_DIVIDENDS.id}`
    );

    expect(broker.recentSearches()).toEqual([
      {
        portfolioId: US475_NO_DIVIDENDS.id,
        tradeDateMax: today(),
        limit: 20,
        orderBy: "TRADE_DATE_NEWEST_FIRST",
      },
    ]);
    await page.screenshot({
      path: testInfo.outputPath("us475-portfolio-page.png"),
      fullPage: true,
    });
    await context.close();
  });

  test("an old ?portfolioId= link redirects to the page (metric 1)", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(`/data/portfolios?portfolioId=${OWED.id}`);
    await expect(page).toHaveURL(new RegExp(`/data/portfolios/${OWED.id}$`));
    await expect(
      page.getByRole("heading", { level: 1, name: OWED.name })
    ).toBeVisible();
    await context.close();
  });

  test("golden owed and settled each show one dividend line, also after a reload (metric 2)", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    const before = broker.incomeSearches().length;
    const searchedBefore = broker.corporateActionSearches().length;

    await page.goto(`/data/portfolios/${OWED.id}`);
    for (let load = 0; load < 2; load++) {
      await expect(dividendLines(page)).toHaveCount(1, { timeout: 30_000 });
      await expect(dividendLines(page)).toContainText(
        `JEPI: $${GOLDEN_CREDIT} owed`
      );
      if (load === 0) await page.reload();
    }
    expect(await sectionNames(page)).toEqual([
      "Summary",
      "Holdings",
      "Dividends",
      "Amortization elections",
      "Recent transactions",
    ]);
    // The holding with no market value or P&L shows "—", never 0.
    const jepi = page
      .getByRole("table", { name: "Holdings" })
      .locator("tbody tr", { hasText: "JEPI" });
    await expect(jepi.getByRole("cell")).toHaveText([
      "JEPI",
      "1,000",
      "—",
      "—",
    ]);
    await expect(page.getByTestId("summary-market-value")).toHaveText("—");
    await expect(page.getByTestId("summary-market-value-missing")).toHaveText(
      "1 of 2 holdings has no market value"
    );
    // Only the owing holding's dividends are read, once per load.
    expect(broker.corporateActionSearches().slice(searchedBefore)).toEqual([
      [US453_SECURITIES.jepi.uuid],
      [US453_SECURITIES.jepi.uuid],
    ]);
    await page.screenshot({
      path: testInfo.outputPath("us475-golden-owed.png"),
      fullPage: true,
    });

    await page.goto(`/data/portfolios/${SETTLED.id}`);
    for (let load = 0; load < 2; load++) {
      await expect(dividendLines(page)).toHaveCount(1, { timeout: 30_000 });
      await expect(dividendLines(page)).toContainText(`$${GOLDEN_CREDIT} paid`);
      if (load === 0) await page.reload();
    }

    // Each load reads income with no filter, PENDING and SETTLED.
    expect([...new Set(broker.incomeSearches().slice(before))].sort()).toEqual([
      "ALL",
      "PENDING",
      "SETTLED",
    ]);
    await context.close();
  });

  test("at 375 px neither page scrolls sideways and no amount is clipped (metric 4)", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser, { width: 375, height: 800 });
    const page = await context.newPage();
    const scrollWidth = () =>
      page.evaluate(() => document.documentElement.scrollWidth);

    await page.goto("/data/portfolios");
    await expect(page.getByRole("heading", { name: "Portfolios" })).toBeVisible(
      {
        timeout: 30_000,
      }
    );
    expect(await scrollWidth()).toBeLessThanOrEqual(375);
    await page.screenshot({
      path: testInfo.outputPath("us475-list-375.png"),
      fullPage: true,
    });

    await page.goto(`/data/portfolios/${OWED.id}`);
    await expect(
      page.getByRole("heading", { name: "Dividends", exact: true })
    ).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("heading", { name: "Recent transactions" })
    ).toBeVisible();
    expect(await scrollWidth()).toBeLessThanOrEqual(375);
    const amounts = page.locator("span.amount");
    expect(await amounts.count()).toBeGreaterThanOrEqual(1);
    const sizes = await amounts.evaluateAll((els) =>
      els.map((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
    );
    for (const size of sizes) {
      expect(size.scroll).toBeLessThanOrEqual(size.client);
    }
    await page.screenshot({
      path: testInfo.outputPath("us475-detail-375.png"),
      fullPage: true,
    });

    await page.goto(`/data/portfolios/${US475_NO_DIVIDENDS.id}`);
    await expect(
      page.getByRole("heading", { name: "Recent transactions" })
    ).toBeVisible({ timeout: 30_000 });
    expect(await scrollWidth()).toBeLessThanOrEqual(375);
    await context.close();
  });

  test("a failed income call says so; holdings still show (metric 5)", async ({
    browser,
  }) => {
    broker.setFailures({ income: true });
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(`/data/portfolios/${SETTLED.id}`);
    const dividends = page.getByRole("region", {
      name: "Dividends",
      exact: true,
    });
    await expect(dividends.getByRole("alert")).toHaveText(
      "Dividends could not be loaded.",
      { timeout: 30_000 }
    );
    await expect(
      page.getByRole("table", { name: "Holdings" }).locator("tbody tr")
    ).toHaveCount(2);
    await expect(
      page.getByRole("heading", { name: "Amortization elections" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recent transactions" })
    ).toBeVisible();
    await context.close();
  });

  test("a failed positions call says so; market value is —; the rest render (metric 5)", async ({
    browser,
  }) => {
    broker.setFailures({ positions: true });
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(`/data/portfolios/${OWED.id}`);
    const holdings = page.getByRole("region", { name: "Holdings" });
    await expect(holdings.getByRole("alert")).toHaveText(
      "Holdings could not be loaded.",
      { timeout: 30_000 }
    );
    await expect(page.getByTestId("summary-market-value")).toHaveText("—");
    await expect(dividendLines(page)).toHaveCount(1);
    await expect(
      page.getByRole("heading", { name: "Amortization elections" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recent transactions" })
    ).toBeVisible();
    await context.close();
  });

  test("an unknown id shows Portfolio not found and a way back (guardrail 2)", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    const response = await page.goto(
      "/data/portfolios/47500000-0000-4000-8000-0000000000ff"
    );
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { name: "Portfolio not found" })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Back to portfolios" })
    ).toHaveAttribute("href", "/data/portfolios");
    await context.close();
  });
});
