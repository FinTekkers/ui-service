/**
 * US-453: the security page's dividend list shows each record's tax split,
 * in a browser, for JEPI (matched by ticker; no CUSIP).
 *
 * - A record with no split stored reads "not known yet" in both columns,
 *   never 0 or $0.00 (metric 3).
 * - The 1 Dec 2026 split of 0.066227 qualified and 0.342833 ordinary per
 *   share, on 1,000 shares held today, shows $66.23 and $342.83 (metric 4).
 *
 * Mocks only, never the live ledger or broker (8085): this spec starts its
 * own in-process gRPC broker (fixtures/mock-security-broker.ts, serving
 * SearchCorporateActions and the shares Position/Search) and its own
 * `node build/index.js` pointed at it, both on free ports (never 4203).
 *
 * Needs a fresh `npm run build` (scripts/checks/e2e.sh builds first).
 */
import { test, expect, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";
import {
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import type { Us417Fixture } from "../../src/tests/fixtures/securities-us417";
import {
  US453_SECURITIES,
  US453_SHARES_HELD,
  buildDividends,
} from "../../src/tests/fixtures/income-us453";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const JEPI: Us417Fixture = {
  uuid: US453_SECURITIES.jepi.uuid,
  productType: "ETF",
  assetClass: "EQUITY",
  issuerName: "Equity Premium Income ETF",
  identifierType: "EXCH_TICKER",
  identifier: "JEPI",
  settlementCurrency: "USD",
};

let broker: MockSecurityBroker;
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
  broker = await startMockSecurityBroker([JEPI], {
    dividends: { [JEPI.uuid]: buildDividends },
    sharesHeld: { [JEPI.uuid]: US453_SHARES_HELD },
  });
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

/** The Dividends table's cell under `header` in the row for `exDate`. */
async function cell(page: Page, exDate: string, header: string) {
  const table = page.getByRole("table", { name: "Dividends" });
  const headers = (await table.getByRole("columnheader").allTextContents()).map(
    (h) => h.trim()
  );
  const index = headers.indexOf(header);
  expect(index, `no ${header} column in ${headers.join(", ")}`).toBeGreaterThan(
    -1
  );
  return table
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: exDate, exact: true }) })
    .getByRole("cell")
    .nth(index);
}

test.describe("security page: dividend tax split (US-453)", () => {
  test("JEPI's split shows $66.23 and $342.83; no split reads not known yet (metrics 3 and 4)", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({ baseURL });
    await context.addCookies([
      { name: "ft_api_key", value: "e2e-fixture", url: baseURL },
    ]);
    const origin = new URL(baseURL).origin;
    await context.route(
      (url) => url.origin !== origin,
      (route) => route.abort()
    );
    const page = await context.newPage();
    await page.goto(`/data/securities/${JEPI.uuid}`);
    await expect(page.getByRole("table", { name: "Dividends" })).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByText("Tax split on 1,000 shares held today")
    ).toBeVisible();

    // Metric 4.
    await expect(await cell(page, "2026-12-01", "Qualified")).toHaveText(
      "$66.23"
    );
    await expect(await cell(page, "2026-12-01", "Ordinary")).toHaveText(
      "$342.83"
    );

    // Metric 3.
    for (const header of ["Qualified", "Ordinary"]) {
      const c = await cell(page, "2026-10-01", header);
      await expect(c).toHaveText("not known yet");
      await expect(c).not.toContainText("$");
    }
    const october = page
      .getByRole("table", { name: "Dividends" })
      .getByRole("row")
      .filter({ has: page.getByRole("cell", { name: "2026-10-01" }) });
    await expect(october).not.toContainText("$0.00");
    await expect(
      october.getByRole("cell", { name: "0", exact: true })
    ).toHaveCount(0);

    await page
      .getByTestId("corporate-actions")
      .screenshot({ path: testInfo.outputPath("us453-tax-split.png") });
    await context.close();
  });
});
