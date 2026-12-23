/**
 * US-453: the portfolios page's dividend income card, in a browser, with
 * the JEPI golden fixture.
 *
 * - Each golden portfolio shows 409.06 dividend income as its own figure;
 *   the portfolio list still renders and shows no income (metric 1).
 * - "JEPI golden owed" (PENDING credit) shows 409.06 owed and 0 settled;
 *   "JEPI golden settled" (SETTLED credit) 0 owed and 409.06 settled, and
 *   both stay after a reload (metric 2). The owed credit is listed with
 *   its pay date.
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
import {
  GOLDEN_CREDIT,
  US453_PORTFOLIOS,
} from "../../src/tests/fixtures/income-us453";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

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

async function fixtureContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({ baseURL });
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

const HEADERS = [
  "Portfolio",
  "Security",
  "Dividend income",
  "Owed (PENDING)",
  "Settled",
];

/** The income table's row for `portfolio`, with the given cells. */
async function expectIncomeRow(
  page: Page,
  portfolio: string,
  income: string,
  owed: string,
  settled: string
) {
  const table = page.getByRole("table", { name: "Dividend income" });
  await expect(table.getByRole("columnheader")).toHaveText(HEADERS);
  const row = table
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: portfolio, exact: true }) });
  await expect(row.getByRole("cell")).toHaveText([
    portfolio,
    "JEPI",
    income,
    owed,
    settled,
  ]);
}

async function expectGolden(page: Page) {
  const card = page.getByRole("region", {
    name: "Dividend income and owed cash",
  });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expectIncomeRow(
    page,
    US453_PORTFOLIOS.owed.name,
    GOLDEN_CREDIT,
    GOLDEN_CREDIT,
    "0"
  );
  await expectIncomeRow(
    page,
    US453_PORTFOLIOS.settled.name,
    GOLDEN_CREDIT,
    "0",
    GOLDEN_CREDIT
  );
  const payments = page.getByRole("list", { name: "Owed payments" });
  await expect(payments.getByRole("listitem")).toHaveCount(1);
  await expect(payments.getByRole("listitem")).toHaveText(
    new RegExp(
      `${US453_PORTFOLIOS.owed.name}\\s*${GOLDEN_CREDIT}\\s*Pay date 2026-12-03`
    )
  );
  await expect(card.getByRole("alert")).toHaveCount(0);
}

test.describe("portfolios page: dividend income and owed cash (US-453)", () => {
  test("409.06 shows as its own figure; the portfolio list still renders (metric 1)", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto("/data/portfolios");
    await expectGolden(page);
    // The list above the card: both portfolios, with no income figure.
    const list = page
      .getByRole("table")
      .filter({ has: page.getByRole("button", { name: /^Portfolio/ }) });
    for (const p of Object.values(US453_PORTFOLIOS)) {
      await expect(list.getByRole("link", { name: p.name })).toBeVisible();
    }
    await expect(list).not.toContainText(GOLDEN_CREDIT);
    await page.screenshot({
      path: testInfo.outputPath("us453-portfolio-income.png"),
      fullPage: true,
    });
    await context.close();
  });

  test("owed and settled follow each credit's status, also after a reload (metric 2)", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto("/data/portfolios");
    await expectGolden(page);
    await page.reload();
    await expectGolden(page);
    expect(new URL(page.url()).pathname).toBe("/data/portfolios");
    // One income search of each kind per load: no filter, PENDING, SETTLED.
    expect([...new Set(broker.incomeSearches())].sort()).toEqual([
      "ALL",
      "PENDING",
      "SETTLED",
    ]);
    await context.close();
  });
});
