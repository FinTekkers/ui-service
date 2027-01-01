/**
 * US-428: the campaign statement page and the positions strategy view, in
 * a browser.
 *
 * - The statement shows the campaign's six flows and its totals, and again
 *   after a reload; an empty campaign shows the empty state, with no table
 *   and no error.
 * - On /data/positions, choosing Strategy in the View control adds
 *   view=strategy and shows one heading per strategy; it survives a reload,
 *   and choosing Security brings back the single grid.
 *
 * Mocks only, never the live ledger (8082), broker (8085) or the production
 * tenant: this spec starts its own in-process gRPC broker
 * (fixtures/mock-campaign-broker.ts) and its own `node build/index.js`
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
  CAMPAIGN_FLOWS,
  CAMPAIGN_PORTFOLIO_ID,
  CAMPAIGN_STRATEGY,
  CAMPAIGN_TOTALS,
  CAMPAIGN_TRADE_NAME,
  EMPTY_TRADE_NAME,
  POSITIONS_BOOK,
  startMockCampaignBroker,
  type MockCampaignBroker,
} from "./fixtures/mock-campaign-broker";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockCampaignBroker;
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
  broker = await startMockCampaignBroker();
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

function statementPath(tradeName: string): string {
  const qs = new URLSearchParams({ strategy: CAMPAIGN_STRATEGY, tradeName });
  return `/data/campaigns/${CAMPAIGN_PORTFOLIO_ID}/statement?${qs}`;
}

const POSITIONS_PATH =
  "/data/positions?fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY" +
  "&positionView=DEFAULT_VIEW&positionType=TRANSACTION";

async function expectStatement(page: Page) {
  const table = page.getByRole("table");
  await expect(table).toBeVisible({ timeout: 30_000 });
  const rows = table.locator("tbody tr");
  await expect(rows).toHaveCount(CAMPAIGN_FLOWS.length);
  for (const [i, flow] of CAMPAIGN_FLOWS.entries()) {
    await expect(rows.nth(i).locator("td")).toHaveText(flow);
  }
  const totals = table.locator("tfoot tr");
  await expect(totals).toHaveCount(CAMPAIGN_TOTALS.length);
  for (const [i, [label, qty]] of CAMPAIGN_TOTALS.entries()) {
    await expect(totals.nth(i).locator("td")).toHaveText([
      `Total · ${label}`,
      qty,
    ]);
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
}

/** The result cards' titles: "Results" by default, one strategy name
 * per card grouped (each card's count sits beside it in
 * .pro-card-count). */
function gridTitles(page: Page) {
  return page.getByRole("heading", { level: 2 });
}

/** The result cards' counts, in card order. */
function gridCounts(page: Page) {
  return page.locator(".pro-card-count");
}

test.describe("campaign statement and strategy view (US-428)", () => {
  test("the statement shows every flow and the totals, also after a reload", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(statementPath(CAMPAIGN_TRADE_NAME));
    await expect(
      page.getByRole("heading", {
        level: 1,
        name: `Campaign ${CAMPAIGN_TRADE_NAME}`,
      })
    ).toBeVisible();
    await expectStatement(page);
    await page.screenshot({
      path: testInfo.outputPath("us428-statement.png"),
      fullPage: true,
    });

    await page.reload();
    await expectStatement(page);
    await context.close();
  });

  test("an empty campaign shows the empty state, no table and no error", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(statementPath(EMPTY_TRADE_NAME));
    await expect(
      page.getByText("No flows booked for this campaign yet.")
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.screenshot({
      path: testInfo.outputPath("us428-statement-empty.png"),
      fullPage: true,
    });
    await context.close();
  });

  test("choosing Strategy groups positions by strategy; Security brings the grid back", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.goto(POSITIONS_PATH);
    await expect(page.getByRole("table")).toBeVisible({ timeout: 30_000 });
    await expect(gridTitles(page)).toHaveText(["Results"]);
    await expect(gridCounts(page)).toHaveText(["3 positions"]);
    // The buttons are server-rendered; their handlers exist once hydrated.
    await page.waitForLoadState("networkidle");

    const view = page.getByRole("group", { name: "View" });
    await view.getByRole("button", { name: "Strategy" }).click();
    await page.waitForURL(/[?&]view=strategy(&|$)/);
    await expect(gridTitles(page)).toHaveText([
      "Customer principal",
      "Business income",
    ]);
    await expect(gridCounts(page)).toHaveText(["2 positions", "1 position"]);
    await expect(page.getByRole("table")).toHaveCount(2);
    for (const [description] of POSITIONS_BOOK) {
      await expect(
        page.getByRole("cell", { name: description, exact: true })
      ).toHaveCount(1);
    }
    await page.screenshot({
      path: testInfo.outputPath("us428-positions-strategy.png"),
      fullPage: true,
    });

    await page.reload();
    await expect(gridTitles(page)).toHaveCount(2, { timeout: 30_000 });
    await expect(
      view.getByRole("button", { name: "Strategy" })
    ).toHaveAttribute("aria-pressed", "true");
    await page.waitForLoadState("networkidle");

    await view.getByRole("button", { name: "Security" }).click();
    await page.waitForURL((url) => !url.searchParams.has("view"));
    await expect(gridTitles(page)).toHaveText(["Results"]);
    await expect(gridCounts(page)).toHaveText(["3 positions"]);
    await expect(page.getByRole("table")).toHaveCount(1);
    await context.close();
  });
});

test.describe("campaign statement width and scroll (US-526)", () => {
  for (const [name, tradeName, loaded] of [
    ["loaded", CAMPAIGN_TRADE_NAME, true],
    ["empty", EMPTY_TRADE_NAME, false],
  ] as const) {
    for (const width of [1440, 375]) {
      test(`the ${name} statement at ${width}px fits the viewport and only it scrolls vertically`, async ({
        browser,
      }) => {
        const context = await fixtureContext(browser);
        const page = await context.newPage();
        await page.setViewportSize({ width, height: 900 });
        // The mock serves both states, so no data skip can hide this.
        await page.goto(statementPath(tradeName));
        if (loaded) {
          await expect(page.getByRole("table")).toBeVisible({
            timeout: 30_000,
          });
        } else {
          await expect(
            page.getByText("No flows booked for this campaign yet.")
          ).toBeVisible({ timeout: 30_000 });
        }
        await expect
          .poll(
            () =>
              page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth
              ),
            { timeout: 10_000 }
          )
          .toBe(true);
        const offenders = await page.evaluate(() => {
          const bad: string[] = [];
          for (const el of document.querySelectorAll<HTMLElement>("body *")) {
            const cs = getComputedStyle(el);
            if (cs.overflowY !== "auto" && cs.overflowY !== "scroll") continue;
            if (el.scrollHeight - el.clientHeight > 1) {
              const cls =
                typeof el.className === "string"
                  ? `.${el.className.split(" ")[0]}`
                  : "";
              bad.push(`${el.tagName.toLowerCase()}${cls}`);
            }
          }
          return bad;
        });
        expect(
          offenders,
          "only the page may scroll vertically"
        ).toEqual([]);
        await context.close();
      });
    }
  }
});
