/**
 * US-474: /data/options/expired in a browser.
 *
 * - Metric 4: the list shows the three positions the mock marks "expired,
 *   awaiting exercise"; loading, reloading and going back and forward send
 *   no transaction, and Record expiry only opens the review row.
 * - Metric 3: Book on a recorded expiry sends one CreateOrUpdate, the
 *   position query runs again and the row is gone; the others stay.
 * - Metric 5: a refused uncovered call assignment shows the broker's text
 *   word for word under that row, and the row stays listed.
 * - Guardrail 3: a double click on Book sends one CreateOrUpdate.
 *
 * Mocks only, never the live ledger (8082), broker (8085) or the production
 * tenant: this spec starts its own in-process gRPC broker
 * (fixtures/mock-option-broker.ts) and its own `node build/index.js` pointed
 * at it, both on free ports (never 4203). The ledger variables point at a
 * closed port, so only the broker can answer; afterAll checks the mock was
 * asked. It ignores the config's baseURL and the stored e2e key and sets
 * its own ft_api_key cookie. Every URL names its business date, 2026-10-19,
 * after the 16 Oct expiry.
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
  AWAITING_TEXT,
  OPTION_ID,
  OPTION_LONG_ID,
  OPTION_LONG_OSI,
  OPTION_OSI,
  OPTION_PUT_ID,
  OPTION_PUT_OSI,
  startMockOptionBroker,
  type MockOptionBroker,
} from "./fixtures/mock-option-broker";

const require = createRequire(import.meta.url);
const LM = "@fintekkers/ledger-models/node";
const {
  TransactionTypeProto,
} = require(`${LM}/fintekkers/models/transaction/transaction_type_pb.js`);
const { FieldProto } = require(`${LM}/fintekkers/models/position/field_pb.js`);
const { UUID } = require(`${LM}/wrappers/models/utils/uuid.js`);

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const BUSINESS_DATE = "2026-10-19";
const PAGE = `/data/options/expired?businessDate=${BUSINESS_DATE}`;
const UNCOVERED =
  'Assignment refused: the call is not covered. 3 contract(s) need 300 AMZN & the portfolio holds "0".';

let broker: MockOptionBroker;
let server: ChildProcess;
let serverLog = "";
let baseURL = "";
let expiredQueriesSeen = 0;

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
  // The page was served by the mock, not by any other broker.
  expect(expiredQueriesSeen).toBeGreaterThan(0);
});

test.beforeEach(() => {
  broker.reset();
});

test.afterEach(() => {
  expiredQueriesSeen += expiredQueries();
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

/** CreateOrUpdate and Validate requests: anything that could book. */
const transactionRpcs = () =>
  broker.log
    .map((r) => r.rpc)
    .filter((rpc) => rpc === "Validate" || rpc === "CreateOrUpdate");

/** The expired options query: Position/Search asking for SECURITY_ID. */
const expiredQueries = () =>
  broker.log.filter(
    (r) =>
      r.rpc === "Position/Search" &&
      r.request.getFieldsList().includes(FieldProto.SECURITY_ID)
  ).length;

const createdFor = (securityId: string) =>
  broker
    .created()
    .filter(
      (tx) =>
        UUID.fromU8Array(
          tx.getSecurity().getUuid().getRawUuid_asU8()
        ).toString() === securityId
    );

/** The row header text: the OSI symbol (spaces collapsed) and Call or Put. */
const label = (osi: string, putCall: string) =>
  `${osi.replace(/\s+/g, " ")} · ${putCall}`;
const SHORT_CALL = label(OPTION_OSI, "Call");
const LONG_CALL = label(OPTION_LONG_OSI, "Call");
const SHORT_PUT = label(OPTION_PUT_OSI, "Put");

const row = (page: Page, name: string) =>
  page
    .getByRole("row")
    .filter({ has: page.getByRole("rowheader", { name, exact: true }) });

/** Opens the page and waits for hydration (SSR rows have no handlers before it). */
async function open(page: Page, path = PAGE) {
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.getByRole("rowheader")).toHaveCount(3, { timeout: 30_000 });
}

/** Opens a row's review and waits for US-473's preview. */
async function review(page: Page, name: string, button: string) {
  await row(page, name)
    .getByRole("button", { name: new RegExp(`^${button}`) })
    .click();
  await expect(
    page.getByRole("table", { name: "Preview (dry run)" })
  ).toBeVisible({ timeout: 30_000 });
}

test.describe("expired options awaiting exercise (US-474)", () => {
  test("lists the three awaiting positions; load, reload, back, forward and opening a review send nothing", async ({
    browser,
  }, testInfo) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await open(page);
    for (const name of [SHORT_CALL, LONG_CALL, SHORT_PUT]) {
      await expect(row(page, name)).toContainText(AWAITING_TEXT);
    }
    await expect(row(page, SHORT_CALL)).toContainText("Short");
    await expect(row(page, LONG_CALL)).toContainText("Long");

    await page.reload({ waitUntil: "networkidle" });
    await open(page, `/data/options/expired?businessDate=2026-10-20`);
    await page.goBack({ waitUntil: "networkidle" });
    await expect(page).toHaveURL(new RegExp(`businessDate=${BUSINESS_DATE}`));
    await page.goForward({ waitUntil: "networkidle" });
    await page.goBack({ waitUntil: "networkidle" });
    await expect(page.getByRole("rowheader")).toHaveCount(3);
    expect(transactionRpcs()).toEqual([]);

    await review(page, LONG_CALL, "Record expiry");
    await expect(
      page.getByRole("button", { name: "Book expiry" })
    ).toBeEnabled();
    await page.screenshot({
      path: testInfo.outputPath("us474-review.png"),
      fullPage: true,
    });
    expect(transactionRpcs()).toEqual([]);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Book expiry" })).toHaveCount(
      0
    );
    expect(transactionRpcs()).toEqual([]);
    await context.close();
  });

  test("Book on a recorded expiry sends one CreateOrUpdate, runs the query again and the row is gone", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await open(page);
    await review(page, SHORT_PUT, "Record expiry");
    const before = expiredQueries();

    await page.getByRole("button", { name: "Book expiry" }).click();
    await expect(row(page, SHORT_PUT)).toHaveCount(0, { timeout: 30_000 });
    await expect(row(page, SHORT_CALL)).toHaveCount(1);
    await expect(row(page, LONG_CALL)).toHaveCount(1);

    expect(transactionRpcs()).toEqual(["CreateOrUpdate"]);
    const [tx] = createdFor(OPTION_PUT_ID);
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.OPTION_EXPIRY);
    // The action's re-check, then the page's reload.
    expect(expiredQueries()).toBeGreaterThanOrEqual(before + 2);
    await context.close();
  });

  test("a refused uncovered call assignment shows the broker's text under the row, which stays", async ({
    browser,
  }, testInfo) => {
    broker.createError = { code: 9, details: UNCOVERED }; // FAILED_PRECONDITION
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await open(page);
    await review(page, SHORT_CALL, "Confirm assignment");
    await page.getByRole("button", { name: "Book assignment" }).click();

    const refusal = page.getByTestId("expired-option-refusal");
    await expect(refusal).toHaveText(UNCOVERED, { timeout: 30_000 });
    await expect(row(page, SHORT_CALL)).toHaveCount(1);
    await expect(page.getByRole("rowheader")).toHaveCount(3);
    expect(createdFor(OPTION_ID)).toHaveLength(1);
    await page.screenshot({
      path: testInfo.outputPath("us474-refused.png"),
      fullPage: true,
    });
    await context.close();
  });

  test("a double click on Book sends one CreateOrUpdate", async ({
    browser,
  }) => {
    const context = await fixtureContext(browser);
    const page = await context.newPage();
    await open(page);
    await review(page, LONG_CALL, "Confirm exercise");
    await page.getByRole("button", { name: "Book exercise" }).dblclick();
    await expect(row(page, LONG_CALL)).toHaveCount(0, { timeout: 30_000 });
    // Let any second submit land before counting.
    await page.waitForLoadState("networkidle");
    expect(createdFor(OPTION_LONG_ID)).toHaveLength(1);
    expect(transactionRpcs()).toEqual(["CreateOrUpdate"]);
    await context.close();
  });
});

test.describe("expired options width and scroll (US-526)", () => {
  for (const width of [1440, 375]) {
    test(`at ${width}px the page fits the viewport and only it scrolls vertically`, async ({
      browser,
    }) => {
      const context = await fixtureContext(browser);
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 900 });
      // The mock always lists three rows, so no data skip can hide this.
      await open(page);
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
});
