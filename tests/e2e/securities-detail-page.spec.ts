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
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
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
      // US-524: the grid shows the friendly product label now, so the
      // click lands on the Name cell instead of the raw product type.
      await gridRow(page, f)
        .getByRole("cell", { name: f.issuerName, exact: true })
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

/**
 * US-524: the redesigned /data/securities list, against 250 stored
 * COMMON_STOCK rows from one issuer (one landing search, kept in order).
 */
function us524Securities(count: number): Us417Fixture[] {
  return Array.from({ length: count }, (_, i) => ({
    uuid: `52400000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`,
    productType: "COMMON_STOCK",
    assetClass: "EQUITY",
    issuerName: "Load Test Issuer",
    identifierType: "EXCH_TICKER",
    identifier: `T${String(i + 1).padStart(4, "0")}`,
    firstTradeDate: `2020-${String((i % 12) + 1).padStart(2, "0")}-${String(
      (i % 28) + 1
    ).padStart(2, "0")}`,
    settlementCurrency: "USD",
  }));
}

test.describe("/data/securities pro list (US-524)", () => {
  const FIXTURES = us524Securities(250);
  let listBroker: MockSecurityBroker;
  let listUi: MockUiServer;
  let listContext: BrowserContext;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(120_000);
    listBroker = await startMockSecurityBroker(FIXTURES);
    listUi = await startMockUiServer(listBroker.address);
    listContext = await listUi.context(browser);
  });

  test.afterAll(async () => {
    await listContext?.close();
    listUi?.close();
    await listBroker?.close();
  });

  const listRows = (page: Page) => page.locator("table tbody tr");

  async function openList(page: Page, url: string, width: number) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${listUi.baseURL}${url}`);
    await expect(listRows(page)).toHaveCount(100, { timeout: 30_000 });
    await page.waitForLoadState("networkidle");
  }

  /** Whether the server render already opens More filters. */
  async function ssrMoreOpen(path: string): Promise<boolean> {
    const response = await listContext.request.get(path);
    expect(response.status()).toBeLessThan(500);
    const tag = (await response.text()).match(
      /<details[^>]*more-filters[^>]*>/
    );
    expect(tag, "More filters details in the SSR HTML").not.toBeNull();
    return /\bopen\b/.test(tag![0]);
  }

  test("250 securities show 100 and the full count; one click shows 200 in order, with no new request", async () => {
    const page = await listContext.newPage();
    let requests = 0;
    page.on("request", () => (requests += 1));
    await openList(page, "/data/securities", 1440);
    await expect(page.getByText("250 securities")).toBeVisible();
    await expect(listRows(page).nth(0).locator("td").nth(0)).toHaveText(
      FIXTURES[0].identifier
    );

    const searches = listBroker.searchCalls();
    const requestCount = requests;
    await page.getByRole("button", { name: "Show 100 more" }).click();
    await expect(listRows(page)).toHaveCount(200);
    await expect(listRows(page).nth(0).locator("td").nth(0)).toHaveText(
      FIXTURES[0].identifier
    );
    await expect(listRows(page).nth(100).locator("td").nth(0)).toHaveText(
      FIXTURES[100].identifier
    );
    await expect(listRows(page).nth(199).locator("td").nth(0)).toHaveText(
      FIXTURES[199].identifier
    );
    await expect(page.getByText("250 securities")).toBeVisible();
    expect(listBroker.searchCalls()).toBe(searches);
    expect(requests).toBe(requestCount);
    await page.close();
  });

  test("COMMON_STOCK reads Common Stock and no class name shows anywhere in main", async () => {
    const page = await listContext.newPage();
    await openList(page, "/data/securities", 1440);
    // ledger-models' labelOf returns Title Case ("Common Stock"); the
    // outcome's lowercase is prose. The raw code must be gone either way.
    await expect(listRows(page).nth(0).locator("td").nth(3)).toHaveText(
      /common stock/i
    );
    const main = await page.locator("main").textContent();
    expect(main).not.toContain("COMMON_STOCK");
    expect(main).not.toMatch(/\b\w+Security\b/);
    await page.close();
  });

  test("More filters starts open when one of its filters is set, in the SSR too", async () => {
    const page = await listContext.newPage();
    for (const url of [
      "/data/securities?instrumentType=CASH",
      "/data/securities?issueDate=2024-01-15&issueDateOperator=MORE_THAN",
    ]) {
      expect(await ssrMoreOpen(url), `SSR opens for ${url}`).toBe(true);
      await page.goto(`${listUi.baseURL}${url}`);
      await expect(
        page.locator("details.more-filters"),
        `hydrated opens for ${url}`
      ).toHaveAttribute("open", "");
    }
    expect(await ssrMoreOpen("/data/securities")).toBe(false);
    await page.goto(`${listUi.baseURL}/data/securities`);
    await expect(page.locator("details.more-filters")).not.toHaveAttribute(
      "open"
    );
    await page.close();
  });

  test("with 100 rows at 375 px the page is under 10,000 px tall", async () => {
    const page = await listContext.newPage();
    await openList(page, "/data/securities", 375);
    const scrollHeight = await page.evaluate(
      () => document.documentElement.scrollHeight
    );
    expect(scrollHeight).toBeLessThan(10000);
    await page.close();
  });

  test("only the page scrolls up and down at 1440 px and 375 px", async () => {
    const page = await listContext.newPage();
    for (const width of [1440, 375]) {
      await openList(page, "/data/securities", width);
      const rogueScrollers = await page.evaluate(() => {
        const shell = document.querySelector(".auth-shell");
        if (!shell) return [".auth-shell missing"];
        const offenders: string[] = [];
        const all = shell.querySelectorAll<HTMLElement>("*");
        for (const el of all) {
          if (el.closest('.suggestions, [class*="suggestion"]')) continue;
          const cs = getComputedStyle(el);
          const hasOverflowY =
            cs.overflowY === "auto" ||
            cs.overflowY === "scroll" ||
            cs.overflow === "auto" ||
            cs.overflow === "scroll";
          if (!hasOverflowY) continue;
          if (el.scrollHeight - el.clientHeight > 1) {
            offenders.push(
              `${el.tagName}.${el.className}: scrollH=${el.scrollHeight} clientH=${el.clientHeight}`
            );
          }
        }
        return offenders;
      });
      expect(
        rogueScrollers,
        `/data/securities @${width}px: only the page may scroll vertically`
      ).toEqual([]);
    }
    await page.close();
  });
});
