/**
 * US-417: the securities grid's rows open /data/securities/<uuid>, the old
 * ?uuid= link redirects there, and Delete in a row does not navigate.
 *
 * Mocks only, never the live ledger or broker (8085): this spec starts its
 * own in-process gRPC Security service (fixtures/mock-security-broker.ts)
 * and its own `node build/index.js` pointed at it, both on free ports
 * (never 4203). It ignores the config's baseURL and the stored e2e key and
 * sets its own ft_api_key cookie. The dry-run POST is fulfilled in the
 * browser, and the mock broker's Delete count must end at 0.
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
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import {
  US417_SECURITIES,
  type Us417Fixture,
} from "../../src/tests/fixtures/securities-us417";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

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
  broker = await startMockSecurityBroker();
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

function detailUrl(f: Us417Fixture): string {
  return `${baseURL}/data/securities/${f.uuid}`;
}

async function openGrid(page: Page) {
  await page.goto("/data/securities");
  await expect(
    page.getByRole("link", { name: US417_SECURITIES.bond.identifier })
  ).toBeVisible({ timeout: 30_000 });
  // The rows are server-rendered; their click handler exists only once the
  // page has hydrated.
  await page.waitForLoadState("networkidle");
}

function gridRow(page: Page, f: Us417Fixture) {
  return page
    .locator("table tbody tr")
    .filter({ has: page.getByRole("link", { name: f.identifier }) });
}

async function expectCards(page: Page, f: Us417Fixture, fixedIncome: boolean) {
  await expect(
    page.locator(".identifier-value", { hasText: f.identifier })
  ).toBeVisible();
  await expect(page.getByRole("heading", { name: "Security" })).toBeVisible();
  if (fixedIncome) {
    await expect(page.getByRole("heading", { name: "Coupon" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Issuance" })).toBeVisible();
  } else {
    await expect(page.getByRole("heading", { name: "Coupon" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Issuance" })).toHaveCount(
      0
    );
  }
}

test.describe("/data/securities/<uuid> (US-417)", () => {
  test("clicking a bond, TIPS, equity and cash row opens that security's page", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(120_000);
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    const cases: [string, Us417Fixture, boolean, string][] = [
      ["bond", US417_SECURITIES.bond, true, "Maturity Date"],
      ["tips", US417_SECURITIES.tips, true, "Maturity Date"],
      ["equity", US417_SECURITIES.equity, false, "First Trade Date"],
      ["cash", US417_SECURITIES.cash, false, "Issue Date"],
    ];
    for (const [name, f, fixedIncome, typeField] of cases) {
      await openGrid(page);
      // A non-link cell: the row's own click handler must navigate.
      await gridRow(page, f)
        .getByRole("cell", { name: f.productType, exact: true })
        .click();
      await page.waitForURL(detailUrl(f));
      expect(page.url()).toBe(detailUrl(f));
      await expectCards(page, f, fixedIncome);
      await expect(
        page.locator(".field-label", { hasText: typeField })
      ).toBeVisible();
      await page.screenshot({
        path: testInfo.outputPath(`us417-detail-${name}.png`),
        fullPage: true,
      });
    }
    await context.close();
  });

  test("a reloaded detail page renders the same cards on the server", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    const f = US417_SECURITIES.tips;
    await page.goto(detailUrl(f));
    await expectCards(page, f, true);
    await page.reload();
    await expectCards(page, f, true);
    const equity = US417_SECURITIES.equity;
    await page.goto(detailUrl(equity));
    await page.reload();
    await expectCards(page, equity, false);
    await context.close();
  });

  test("an old ?uuid= link redirects (308) to the security's page", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const f = US417_SECURITIES.bond;
    const response = await context.request.get(
      `/data/securities?uuid=${f.uuid}`,
      { maxRedirects: 0 }
    );
    expect(response.status()).toBe(308);
    expect(response.headers()["location"]).toBe(`/data/securities/${f.uuid}`);

    const page = await context.newPage();
    await page.goto(`/data/securities?uuid=${f.uuid}`);
    expect(page.url()).toBe(detailUrl(f));
    await expectCards(page, f, true);
    await context.close();
  });

  test("a bad or unknown id is a 404, page and __data.json alike", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    for (const path of [
      "/data/securities/not-a-uuid",
      "/data/securities/not-a-uuid/__data.json",
      "/data/securities/00000000-0000-4000-8000-000000000000",
    ]) {
      const response = await context.request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(404);
    }
    const page = await context.newPage();
    await page.goto("/data/securities/00000000-0000-4000-8000-000000000000");
    await expect(
      page.getByRole("heading", { name: "Security not found" })
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "← Securities" })
    ).toBeVisible();
    await context.close();
  });

  test("clicking a row's Delete opens the dry-run modal and does not navigate", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    let dryRuns = 0;
    // A predicate, not a glob: in a glob `?` matches any one character.
    await page.route(
      (url) => url.pathname === "/data/securities" && url.search === "?/dryRun",
      async (route) => {
        dryRuns += 1;
        const uuidHex =
          /name="uuidHex"\r\n\r\n([0-9a-f]+)/.exec(
            route.request().postData() ?? ""
          )?.[1] ?? "";
        // SvelteKit's action result; data is devalue-encoded.
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            type: "success",
            status: 200,
            data: JSON.stringify([
              { deleteResult: 1, uuidHex: 6 },
              { success: 2, totalCount: 3, affectedEntities: 4, warnings: 5 },
              true,
              1,
              [],
              [],
              uuidHex,
            ]),
          }),
        });
      }
    );
    await openGrid(page);
    const f = US417_SECURITIES.equity;
    await gridRow(page, f)
      .getByRole("button", { name: /^Delete/ })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(f.identifier);
    expect(new URL(page.url()).pathname).toBe("/data/securities");
    expect(dryRuns).toBe(1);
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(new URL(page.url()).pathname).toBe("/data/securities");
    await context.close();
  });

  test("the mock broker never received a Delete", () => {
    expect(broker.deleteCalls()).toBe(0);
  });
});
