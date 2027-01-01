/**
 * US-524: the redesigned /data/transactions list, in a browser.
 *
 * - With 250 rows the list shows 100 and the full count; "Show 100 more"
 *   shows the next 100 in the same order and sends no new request.
 * - "Show bond details" adds and removes the seven bond columns; the
 *   Portfolio column shows only with 2+ portfolios listed.
 * - At 1440 px and 375 px (bond details ticked) the page never scrolls
 *   sideways, and only the page scrolls up and down.
 * - Delete still asks for confirmation; cancelling deletes nothing.
 *
 * Mocks only, never the live ledger (8082), broker (8085) or the
 * production tenant: this spec starts its own in-process gRPC broker
 * (fixtures/mock-option-broker.ts, with 250 list trades) and its own
 * `node build/index.js` pointed at it, both on free ports (never 4203).
 *
 * Needs a fresh `npm run build` (scripts/checks/e2e.sh builds first).
 */
import {
  test,
  expect,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import {
  LIST_PORTFOLIO_A,
  startMockOptionBroker,
  us524ListTrades,
  type MockOptionBroker,
} from "./fixtures/mock-option-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
import { formatDate } from "./fixtures/business-date";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const TRADES = us524ListTrades(250);
const BOND_HEADERS = [
  "Issue date",
  "Maturity",
  "Term",
  "Coupon frequency",
  "Coupon type",
  "Coupon rate",
  "Product type",
];

let broker: MockOptionBroker;
let ui: MockUiServer;
let context: BrowserContext;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  broker = await startMockOptionBroker({ listTrades: TRADES });
  ui = await startMockUiServer(broker.address);
  context = await ui.context(browser);
});

test.afterAll(async () => {
  await context?.close();
  ui?.close();
  await broker?.close();
});

const rows = (page: Page) => page.locator("table tbody tr");

async function openList(page: Page, url: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${ui.baseURL}${url}`);
  await expect(rows(page)).toHaveCount(100, { timeout: 30_000 });
  await page.waitForLoadState("networkidle");
}

/** The rogue-vertical-scroller check from single-page-scrollbar.spec.ts. */
async function expectNoVerticalScrollers(page: Page, label: string) {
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
    `${label}: only the page may scroll vertically`
  ).toEqual([]);
}

test.describe("/data/transactions pro list (US-524)", () => {
  test("250 rows show 100 and the full count; one click shows 200 in order, with no new request", async () => {
    const page = await context.newPage();
    let requests = 0;
    page.on("request", () => (requests += 1));
    await openList(page, "/data/transactions?businessDate=all", 1440);
    await expect(page.getByText("250 transactions")).toBeVisible();
    // The server sorts ascending by trade date; the fixture dates rise
    // with the index, so row i shows trade i.
    await expect(rows(page).nth(0).locator("td").nth(0)).toHaveText(
      formatDate(TRADES[0].tradeDate)
    );

    const logLength = broker.log.length;
    const requestCount = requests;
    await page.getByRole("button", { name: "Show 100 more" }).click();
    await expect(rows(page)).toHaveCount(200);
    await expect(rows(page).nth(0).locator("td").nth(0)).toHaveText(
      formatDate(TRADES[0].tradeDate)
    );
    await expect(rows(page).nth(100).locator("td").nth(0)).toHaveText(
      formatDate(TRADES[100].tradeDate)
    );
    await expect(rows(page).nth(199).locator("td").nth(0)).toHaveText(
      formatDate(TRADES[199].tradeDate)
    );
    await expect(page.getByText("250 transactions")).toBeVisible();
    expect(broker.log.length).toBe(logLength);
    expect(requests).toBe(requestCount);
    await page.close();
  });

  test("\"Show bond details\" adds the seven headers and takes them away", async () => {
    const page = await context.newPage();
    await openList(page, "/data/transactions?businessDate=all", 1440);
    const box = page.getByRole("checkbox", { name: "Show bond details" });
    for (const name of BOND_HEADERS) {
      await expect(
        page.getByRole("columnheader", { name, exact: true })
      ).toHaveCount(0);
    }
    await box.check();
    for (const name of BOND_HEADERS) {
      await expect(
        page.getByRole("columnheader", { name, exact: true })
      ).toBeVisible();
    }
    await box.uncheck();
    for (const name of BOND_HEADERS) {
      await expect(
        page.getByRole("columnheader", { name, exact: true })
      ).toHaveCount(0);
    }
    await page.close();
  });

  test("the Portfolio column shows with 2 portfolios and hides with 1", async () => {
    const page = await context.newPage();
    await openList(page, "/data/transactions?businessDate=all", 1440);
    await expect(
      page.getByRole("columnheader", { name: "Portfolio", exact: true })
    ).toBeVisible();

    await page.goto(
      `${ui.baseURL}/data/transactions?businessDate=all&portfolioId=${LIST_PORTFOLIO_A.id}`
    );
    await expect(rows(page)).toHaveCount(100, { timeout: 30_000 });
    await expect(page.getByText("125 transactions")).toBeVisible();
    await expect(
      page.getByRole("columnheader", { name: "Portfolio", exact: true })
    ).toHaveCount(0);
    await page.close();
  });

  test("no sideways page scroll at 1440 px and 375 px, bond details ticked", async () => {
    const page = await context.newPage();
    for (const width of [1440, 375]) {
      await openList(page, "/data/transactions?businessDate=all", width);
      await page
        .getByRole("checkbox", { name: "Show bond details" })
        .check();
      await expect(
        page.getByRole("columnheader", { name: "Product type", exact: true })
      ).toBeVisible();
      const scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth
      );
      expect(scrollWidth, `page scrolls sideways at ${width}px`).toBeLessThanOrEqual(
        width
      );
    }
    await page.close();
  });

  test("only the page scrolls up and down at 1440 px and 375 px", async () => {
    const page = await context.newPage();
    for (const width of [1440, 375]) {
      await openList(page, "/data/transactions?businessDate=all", width);
      await expectNoVerticalScrollers(
        page,
        `/data/transactions @${width}px`
      );
    }
    await page.close();
  });

  test("Delete opens the confirm modal and Cancel deletes nothing", async () => {
    const page = await context.newPage();
    let dryRuns = 0;
    await page.route(
      (url) =>
        url.pathname === "/data/transactions" && url.search === "?/dryRun",
      async (route) => {
        dryRuns += 1;
        const uuidHex =
          /name="uuidHex"\r\n\r\n([0-9a-f]+)/.exec(
            route.request().postData() ?? ""
          )?.[1] ?? "";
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
    await openList(page, "/data/transactions?businessDate=all", 1440);
    await rows(page)
      .nth(0)
      .getByRole("button", { name: /^Delete/ })
      .click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText("AMZN");
    expect(dryRuns).toBe(1);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(broker.deleteCalls()).toBe(0);
    await page.close();
  });

  test("the mock broker never received a Delete", () => {
    expect(broker.deleteCalls()).toBe(0);
  });
});
