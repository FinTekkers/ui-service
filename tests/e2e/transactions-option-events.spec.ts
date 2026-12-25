/**
 * US-473: the option event forms on /data/transactions, in a browser.
 *
 * - Write → Preview → Record: the broker gets one Validate, then one
 *   CreateOrUpdate whose transaction is a SELL with position_effect OPEN and
 *   a cash child of 142 (1 contract at 1.42, multiplier 100).
 * - A refusal: the page shows the broker's message word for word, Record
 *   stays disabled, and nothing after the one Validate is sent.
 * - At 390 px with preview rows, the panel is at most a screen wide and
 *   nothing runs out of it.
 *
 * Mocks only, never the live ledger (8082), broker (8085) or the production
 * tenant: this spec starts its own in-process gRPC broker
 * (fixtures/mock-option-broker.ts) and its own `node build/index.js` pointed
 * at it, both on free ports (never 4203). The ledger variables point at a
 * closed port, so only the broker can answer. It ignores the config's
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
import { createRequire } from "module";
import {
  OPTION_ID,
  PORTFOLIO_ID,
  PORTFOLIO_NAME,
  startMockOptionBroker,
  type MockOptionBroker,
} from "./fixtures/mock-option-broker";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const {
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_type_pb.js`);
const {
  PositionEffectProto,
} = require(`${LM}/fintekkers/models/transaction/position_effect_pb.js`);
const {
  decodeDecimal,
  toDecimalJs,
} = require(`${LM}/wrappers/models/utils/decimal.js`);

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockOptionBroker;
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
  broker = await startMockOptionBroker();
  const port = await freePort();
  const closed = await freePort();
  baseURL = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["build/index.js"], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: "127.0.0.1",
      ORIGIN: baseURL,
      // The mock, never the host broker e2e.sh exports; nothing listens on
      // the ledger's.
      BROKER_HOST: broker.address,
      LEDGER_SERVICE_HOST: "127.0.0.1",
      LEDGER_SERVICE_PORT: String(closed),
      API_URL: `http://127.0.0.1:${closed}`,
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

test.beforeEach(() => {
  broker.reset();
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

const transactionRpcs = () =>
  broker.log
    .map((r) => r.rpc)
    .filter((rpc) => rpc === "Validate" || rpc === "CreateOrUpdate");

/** Opens the drawer once hydrated (the toggle is enabled on mount). */
async function openWrite(page: Page) {
  await page.goto(`/data/transactions?portfolioId=${PORTFOLIO_ID}`);
  const toggle = page.getByRole("button", { name: "Record option event" });
  await expect(toggle).toBeEnabled({ timeout: 30_000 });
  await toggle.click();
  await page.getByRole("radio", { name: "Write" }).check();
  await expect(page.getByLabel("Portfolio")).toHaveValue(PORTFOLIO_ID);
  await expect(
    page.getByLabel("Portfolio").locator("option:checked")
  ).toHaveText(PORTFOLIO_NAME);
  await page.getByLabel("Option security ID").fill(OPTION_ID);
  await page.getByLabel("Contracts").fill("1");
  await page.getByLabel("Premium per share").fill("1.42");
  await page.getByLabel("Trade date").fill("2026-09-21");
  await page.getByLabel("Settle date").fill("2026-09-22");
}

test.describe("option event forms on /data/transactions (US-473)", () => {
  test("write: preview, then record, sends SELL OPEN with a cash child of 142", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await openWrite(page);
    const record = page.getByRole("button", { name: "Record write" });
    await expect(record).toBeDisabled();

    await page.getByRole("button", { name: "Preview" }).click();
    const table = page.getByRole("table", { name: "Preview (dry run)" });
    await expect(table).toBeVisible({ timeout: 30_000 });
    const rows = table.locator("tbody tr");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0).locator("td").nth(0)).toHaveText("Parent");
    await expect(rows.nth(0).locator("td").nth(1)).toHaveText("SELL OPEN");
    await expect(rows.nth(1).locator("td").nth(1)).toHaveText("Cash DEPOSIT");
    await expect(rows.nth(1).locator("td").nth(5)).toHaveText(/^142(\.0+)?$/);
    expect(transactionRpcs()).toEqual(["Validate"]);
    await page.screenshot({
      path: testInfo.outputPath("us473-write-preview.png"),
      fullPage: true,
    });

    await expect(record).toBeEnabled();
    await record.click();
    await expect(
      page.getByRole("status").filter({ hasText: "recorded" })
    ).toHaveText("Write of 1 contract recorded.", { timeout: 30_000 });
    expect(transactionRpcs()).toEqual(["Validate", "CreateOrUpdate"]);
    // Recorded once: Record is off again until the next preview.
    await expect(record).toBeDisabled();

    const [tx] = broker.created();
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.SELL);
    expect(tx.getPositionEffect()).toBe(PositionEffectProto.OPEN);
    const children = tx.getChildtransactionsList();
    expect(children).toHaveLength(1);
    expect(toDecimalJs(decodeDecimal(children[0].getQuantity())).eq(142)).toBe(
      true
    );
    await context.close();
  });

  test("a refusal shows the broker's message word for word and sends nothing more", async ({
    browser,
  }, testInfo) => {
    const message =
      'Uncovered call: 1 contract(s) <AMZN>  needs 100 shares & none held "now".';
    broker.refusal = message;
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await openWrite(page);

    await page.getByRole("button", { name: "Preview" }).click();
    const alert = page.getByRole("alert");
    await expect(alert.getByTestId("option-event-refusal")).toHaveText(
      message,
      { timeout: 30_000 }
    );
    await expect(
      page.getByRole("table", { name: "Preview (dry run)" })
    ).toHaveCount(0);
    const record = page.getByRole("button", { name: "Record write" });
    await expect(record).toBeDisabled();
    await record.click({ force: true });
    await page.screenshot({
      path: testInfo.outputPath("us473-write-refused.png"),
      fullPage: true,
    });
    expect(transactionRpcs()).toEqual(["Validate"]);
    await context.close();
  });

  // The page itself is wider than a phone before this item (the existing
  // transactions grid), so this checks the new panel: at most a screen wide,
  // with nothing running out of it.
  test("at 390 px the preview stacks and nothing runs out of the panel", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await page.setViewportSize({ width: 390, height: 844 });
    await openWrite(page);
    await page.getByRole("button", { name: "Preview" }).click();
    await expect(
      page.getByRole("table", { name: "Preview (dry run)" })
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/^Cash DEPOSIT$/)).toBeVisible();
    const fits = await page.evaluate(() => {
      const panel = document.getElementById("option-event-panel")!;
      const scroll = panel.querySelector(".table-scroll")!;
      return {
        panelAtMostScreenWide: panel.offsetWidth <= window.innerWidth,
        panelFits: panel.scrollWidth <= panel.clientWidth,
        tableFits: scroll.scrollWidth <= scroll.clientWidth,
      };
    });
    await page.screenshot({
      path: testInfo.outputPath("us473-write-preview-390.png"),
      fullPage: true,
    });
    expect(fits).toEqual({
      panelAtMostScreenWide: true,
      panelFits: true,
      tableFits: true,
    });
    await context.close();
  });
});
