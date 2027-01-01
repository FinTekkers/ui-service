/**
 * US-460 metric 4: on /data/prices, a stock's dividends and splits and a
 * bond's coupon dates show as markers along the bottom of the chart, with a
 * legend, a "Show events" checkbox (ticked by default) and an events
 * table, at 1280 px and 390 px with no sideways scroll.
 *
 * - Guardrail 2: the price trace and the price axis are the same before
 *   the events arrive, after the markers are drawn and after a toggle; the
 *   range buttons still move the x range with events on and off.
 * - Guardrail 3: with the events replies held back, the price table and
 *   chart show and the events table doesn't; then the reply is released.
 *
 * Mocks only, never the live ledger or broker (8085): this spec starts its
 * own in-process gRPC broker (fixtures/mock-prices-broker.ts) and its own
 * `node build/index.js` pointed at it, both on free ports (never 4203).
 *
 * Needs a fresh `npm run build` (scripts/checks/e2e.sh builds first).
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";
import {
  BOND_DATES,
  STOCK_DATES,
  startMockPricesBroker,
  type MockPricesBroker,
} from "./fixtures/mock-prices-broker";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockPricesBroker;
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
  broker = await startMockPricesBroker();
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

async function newPage(browser: Browser, width: number) {
  const context = await browser.newContext({
    baseURL,
    viewport: { width, height: 900 },
  });
  await context.addCookies([
    { name: "ft_api_key", value: "e2e-fixture", url: baseURL },
  ]);
  const origin = new URL(baseURL).origin;
  await context.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
  return { context, page: await context.newPage() };
}

type ChartState = {
  traces: number;
  priceX: number;
  priceY: number;
  yRange: unknown;
  xRange: unknown;
  shapes: number;
  eventsVisible: unknown;
  legend: unknown;
};

/** What Plotly holds for the chart, read from its graph div. */
function chartState(page: Page): Promise<ChartState> {
  // US-525: the chart draws through PlotlyChart, so the graph div is the
  // inner plot, not the .price-chart wrapper.
  return page.getByTestId("prices-plot").evaluate((el: any) => ({
    traces: el.data?.length ?? 0,
    priceX: el.data?.[0]?.x?.length ?? 0,
    priceY: el.data?.[0]?.y?.length ?? 0,
    yRange: el._fullLayout?.yaxis?.range,
    xRange: el._fullLayout?.xaxis?.range,
    // Split lines showing: hidden ones stay in the list, visible false.
    shapes: (el.layout?.shapes ?? []).filter((s: any) => s.visible !== false)
      .length,
    eventsVisible: el.data?.[1]?.visible,
    legend: el._fullLayout?.showlegend,
  }));
}

/** Clicks an HTML range button until the x range moves off `from`. */
async function clickRange(page: Page, label: string, from: unknown) {
  await expect(async () => {
    await page.mouse.move(0, 0);
    await page
      .getByRole("group", { name: "Chart range" })
      .getByRole("button", { name: label })
      .click();
    await expect
      .poll(async () => (await chartState(page)).xRange, { timeout: 2_000 })
      .not.toEqual(from);
  }).toPass({ timeout: 15_000 });
}

/** 1Y narrows the x range and All restores the prices' full range. US-525:
 * the buttons are HTML above the chart (the Plotly rangeselector is
 * gone), so every button is visible at 390 px too and both widths take
 * the same path. The price data is left alone. */
async function expectRangeButtons(page: Page, before: ChartState) {
  await clickRange(page, "1Y", (await chartState(page)).xRange);
  await clickRange(page, "All", (await chartState(page)).xRange);
  const after = await chartState(page);
  expect(after.xRange).toEqual(before.xRange);
  expect([after.priceX, after.priceY]).toEqual([before.priceX, before.priceY]);
  await expect(page.locator(".price-chart .rangeslider-container")).toHaveCount(
    1
  );
}

const CASES = [
  {
    name: "stock (AAPL)",
    url: "/data/prices?type=ticker&id=AAPL",
    priceRows: STOCK_DATES.length,
    table: "Dividends and splits",
    legend: ["D Dividend", "S Split"],
    rows: [
      ["10 Nov 2026", "Dividend", "$0.26 per share"],
      ["10 Aug 2026", "Dividend", "$0.26 per share"],
      ["11 May 2026", "Dividend", "$0.26 per share"],
      ["9 Feb 2026", "Dividend", "—"],
    ],
    rowCount: 29,
    splitLines: 1,
    nextCoupon: null,
  },
  {
    name: "bond (91282CMM0)",
    url: "/data/prices?type=cusip&id=91282CMM0",
    priceRows: BOND_DATES.length,
    table: "Coupon payments",
    legend: ["C Coupon"],
    rows: [
      ["15 Aug 2026", "Coupon", "$2.3125 per $100"],
      ["15 Feb 2026", "Coupon", "$2.3125 per $100"],
      ["15 Aug 2025", "Coupon", "$2.3125 per $100"],
    ],
    rowCount: 3,
    splitLines: 0,
    nextCoupon: "Next coupon: 15 Feb 2027, $2.3125 per $100",
  },
] as const;

for (const width of [1280, 390]) {
  for (const c of CASES) {
    test(`${c.name} at ${width} px: markers, legend and table; the toggle hides the markers; prices first`, async ({
      browser,
    }, testInfo) => {
      test.setTimeout(90_000);
      const { context, page } = await newPage(browser, width);
      const valuationsBefore = broker.valuationCalls();
      // Guardrail 3: the events replies wait until released.
      const release = broker.hold();
      try {
        // The events stream in the same response, so it stays open until
        // the held reply is released: don't wait for "load".
        await page.goto(c.url, { waitUntil: "commit" });
        const priceTable = page.getByRole("table", { name: "Daily closes" });
        // US-525: the table pages 100 rows at a time; both fixtures hold
        // more than that, so the first window plus the pager prove the rows.
        await expect(priceTable.locator("tbody tr")).toHaveCount(100, {
          timeout: 30_000,
        });
        await expect(
          page.getByRole("button", { name: "Show 100 more" })
        ).toBeVisible();
        await expect.poll(async () => (await chartState(page)).traces).toBe(1);
        await expect(page.getByRole("table", { name: c.table })).toHaveCount(0);
        await expect(
          page.getByRole("checkbox", { name: "Show events" })
        ).toHaveCount(0);
        const before = await chartState(page);
        const pricesOnlyWidth = await page.evaluate(
          () => document.documentElement.scrollWidth
        );
        expect([before.priceX, before.priceY]).toEqual([
          c.priceRows,
          c.priceRows,
        ]);

        release();
        // The markers are drawn: a second trace exists. No fixed sleeps.
        await expect
          .poll(async () => (await chartState(page)).traces, {
            timeout: 30_000,
          })
          .toBe(2);
        const box = page.getByRole("checkbox", { name: "Show events" });
        await expect(box).toBeChecked();
        await expect(
          page
            .getByRole("list", { name: "Chart markers" })
            .getByRole("listitem")
        ).toHaveText([...c.legend]);
        if (c.nextCoupon) {
          await expect(page.getByText(c.nextCoupon)).toBeVisible();
        }
        const table = page.getByRole("table", { name: c.table });
        await expect(table).toBeVisible();
        const rows = table.locator("tbody tr");
        await expect(rows).toHaveCount(c.rowCount);
        for (const [i, cells] of c.rows.entries()) {
          await expect(rows.nth(i).locator("td")).toHaveText([...cells]);
        }
        if (c.splitLines) {
          await expect(
            rows.filter({ hasText: "31 Aug 2020" }).locator("td")
          ).toHaveText(["31 Aug 2020", "Split", "4-for-1"]);
        }

        // Guardrail 2: the price trace and axis as drawn before the events.
        const drawn = await chartState(page);
        expect(drawn).toMatchObject({
          priceX: before.priceX,
          priceY: before.priceY,
          yRange: before.yRange,
          xRange: before.xRange,
          shapes: c.splitLines,
          legend: before.legend,
          eventsVisible: true,
        });

        // Metric 4: the events never widen the page past what the prices
        // alone gave, and their table fits its card.
        const widths = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          viewport: window.innerWidth,
        }));
        expect(widths.scroll).toBeLessThanOrEqual(
          Math.max(widths.viewport, pricesOnlyWidth)
        );
        // US-525: the events table has its own card; it fits that card.
        expect(
          await page
            .locator(".pro-card", { has: page.locator("#prices-events-title") })
            .locator(".scroll")
            .evaluate((el) => el.scrollWidth <= el.clientWidth)
        ).toBe(true);
        if (width < 500) {
          // US-522: no sidebar to fold — the phone frame has no side
          // column, so the page, events and all, must fit the screen as
          // it stands.
          await expect
            .poll(() =>
              page.evaluate(
                () => document.documentElement.scrollWidth <= window.innerWidth
              )
            )
            .toBe(true);
        }
        await page
          .locator(".pro-card", { has: page.locator("#prices-chart-title") })
          .screenshot({
            path: testInfo.outputPath(
              `us460-${c.splitLines ? "stock" : "bond"}-${width}.png`
            ),
          });

        await expectRangeButtons(page, before);

        // Unticking hides the markers and the split lines (no shape left
        // visible); the table stays.
        await box.uncheck();
        await expect
          .poll(async () => (await chartState(page)).eventsVisible)
          .toBe(false);
        const off = await chartState(page);
        expect(off).toMatchObject({
          shapes: 0,
          priceX: before.priceX,
          priceY: before.priceY,
          yRange: before.yRange,
        });
        await expect(table).toBeVisible();
        await expectRangeButtons(page, before);

        await box.check();
        await expect
          .poll(async () => (await chartState(page)).eventsVisible)
          .toBe(true);
        expect((await chartState(page)).shapes).toBe(c.splitLines);

        // At most one valuation per page view; none for a stock.
        expect(broker.valuationCalls() - valuationsBefore).toBe(
          c.nextCoupon ? 1 : 0
        );
      } finally {
        release();
        await context.close();
      }
    });
  }
}
