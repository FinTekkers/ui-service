/**
 * US-525: the four pro market-data pages read header, choices, chart, table;
 * every chart states its units and period with a text key above it; long
 * tables page 100 rows at a time; nothing scrolls sideways and only the
 * page scrolls vertically, at 1440 px and 375 px.
 *
 * Mocks only, never the live ledger or broker (8085): the as-of broker
 * serves curves, treasury and CPI (with the opt-in cpiMonths: 130), the
 * prices broker serves prices and events, each with its own
 * `node build/index.js` on a free port. Needs a fresh `npm run build`.
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import {
  cpiMonths,
  startMockAsOfBroker,
  type MockAsOfBroker,
} from "./fixtures/mock-as-of-broker";
import {
  STOCK_DATES,
  mockClose,
  startMockPricesBroker,
  type MockPricesBroker,
} from "./fixtures/mock-prices-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
import { expectNoVerticalScrollers } from "./fixtures/no-vertical-scrollers";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const CURVES = "/data/curves?asof=2026-12-24&term=10";
const TREASURY = "/data/treasury_curve?date=2026-12-24";
const CPI = "/data/cpi_index";
const AAPL = "/data/prices?type=ticker&id=AAPL";

const CPI_ROWS = cpiMonths(130);
const STOCK_TOTAL = STOCK_DATES.length;

let asOfBroker: MockAsOfBroker;
let pricesBroker: MockPricesBroker;
let asOfUi: MockUiServer;
let pricesUi: MockUiServer;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  asOfBroker = await startMockAsOfBroker({ cpiMonths: 130 });
  pricesBroker = await startMockPricesBroker();
  asOfUi = await startMockUiServer(asOfBroker.address);
  pricesUi = await startMockUiServer(pricesBroker.address);
});

test.afterAll(async () => {
  asOfUi?.close();
  pricesUi?.close();
  await asOfBroker?.close();
  await pricesBroker?.close();
});

async function openAsOf(browser: Browser, width: number) {
  const context = await asOfUi.context(browser, {
    viewport: { width, height: 900 },
  });
  return { context, page: await context.newPage() };
}

async function openPrices(browser: Browser, width: number) {
  const context = await pricesUi.context(browser, {
    viewport: { width, height: 900 },
  });
  return { context, page: await context.newPage() };
}

async function chartReady(page: Page, testid: string) {
  await expect(
    page.getByTestId(testid).locator("svg.main-svg").first()
  ).toBeVisible({ timeout: 30_000 });
}

/** Metric 1: html never scrolls sideways. */
async function expectNoSideScroll(page: Page) {
  const widths = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(widths.scroll, "html never scrolls sideways").toBeLessThanOrEqual(
    widths.client + 1
  );
}

/** Metric 1: every chart fits its card horizontally. */
async function expectChartsFitCards(page: Page) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    for (const card of Array.from(document.querySelectorAll(".pro-card"))) {
      const svg = card.querySelector("svg.main-svg");
      if (!svg) continue;
      const c = card.getBoundingClientRect();
      const s = svg.getBoundingClientRect();
      if (s.left < c.left - 1 || s.right > c.right + 1) {
        out.push(
          `${card.querySelector("h2")?.textContent}: svg [${Math.round(
            s.left
          )}, ${Math.round(s.right)}] vs card [${Math.round(
            c.left
          )}, ${Math.round(c.right)}]`
        );
      }
    }
    return out;
  });
  expect(bad, "every chart fits its card").toEqual([]);
}

/** Metric 1: a table wider than its card scrolls inside that card. */
async function expectTableScrollers(page: Page, label: string) {
  const scrollers = await page.evaluate(() =>
    Array.from(document.querySelectorAll(".pro-card .scroll")).map((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }))
  );
  expect(
    scrollers.length,
    `${label}: the page has table scrollers`
  ).toBeGreaterThan(0);
  for (const s of scrollers) {
    if (s.scroll > s.client + 1) {
      expect(
        s.scroll,
        `${label}: the wide table scrolls inside its card`
      ).toBeGreaterThan(s.client);
    }
  }
  await expectNoSideScroll(page);
}

/**
 * Metric 2: the header (found by its h1), choices, chart and table cards in
 * that order, in the DOM and on screen.
 */
async function expectCardOrder(
  page: Page,
  chartTitleId: string,
  tableTitleId: string
) {
  const selectors = [
    "h1",
    "[data-testid='choices-card']",
    `#${chartTitleId}`,
    `#${tableTitleId}`,
  ];
  const dom = await page.evaluate((sels: string[]) => {
    const all = Array.from(document.querySelectorAll("*"));
    return sels.map((s) => all.indexOf(document.querySelector(s) as Element));
  }, selectors);
  for (const [i, sel] of selectors.entries()) {
    expect(dom[i], `${sel} is on the page`).toBeGreaterThanOrEqual(0);
    if (i > 0)
      expect(
        dom[i],
        `${sel} follows ${selectors[i - 1]} in the DOM`
      ).toBeGreaterThan(dom[i - 1]);
  }
  const tops: number[] = [];
  for (const sel of selectors) {
    tops.push((await page.locator(sel).first().boundingBox())!.y);
  }
  for (let i = 1; i < tops.length; i++) {
    expect(
      tops[i],
      `${selectors[i]} sits below ${selectors[i - 1]}`
    ).toBeGreaterThan(tops[i - 1]);
  }
}

/**
 * Moves the mouse onto one of a trace's points: `trace` selects the trace
 * and `frac` the point along it. Between sparse points there is nothing
 * to show, so the point is targeted by data (the US-337 recipe): its
 * pixel position from the axis, re-measured on each try, as a late
 * resize (Plotly is responsive) can move the plot.
 */
async function hoverPoint(
  page: Page,
  testid: string,
  trace: number,
  frac: number
) {
  const plot = page.getByTestId(testid);
  await plot.scrollIntoViewIfNeeded();
  const box = await plot.boundingBox();
  if (!box) throw new Error(`${testid}: no plot box`);
  const [px, py] = await plot.evaluate(
    (el: any, [t, f]: [number, number]) => {
      const points = el.data[t];
      const i = Math.min(
        points.x.length - 1,
        Math.floor((points.x.length - 1) * f)
      );
      const xa = el._fullLayout.xaxis;
      const ya = el._fullLayout.yaxis;
      return [
        xa._offset + xa.d2p(points.x[i]),
        ya._offset + ya.d2p(points.y[i]),
      ];
    },
    [trace, frac]
  );
  // Plotly throttles hover: the label can follow the move.
  await page.mouse.move(box.x + px - 2, box.y + py);
  await page.mouse.move(box.x + px, box.y + py);
}

/** Metric 3: hover a trace's point and read what Plotly shows. */
async function hoverText(
  page: Page,
  testid: string,
  trace: number,
  frac: number
): Promise<string> {
  const hover = page.getByTestId(testid).locator(".hoverlayer");
  await expect(async () => {
    await hoverPoint(page, testid, trace, frac);
    const text = ((await hover.textContent()) ?? "").trim();
    expect(text).not.toEqual("");
  }).toPass({ timeout: 20_000 });
  return (await hover.textContent()) ?? "";
}

/**
 * Metric 5 proxy: a hover on a trace's point stays inside the chart card.
 * Hover labels are one fact per line so a wide box is never cut at an
 * edge.
 */
async function expectHoverInsideCard(
  page: Page,
  testid: string,
  trace: number,
  frac: number
) {
  const plot = page.getByTestId(testid);
  const hover = plot.locator(".hoverlayer");
  const card = page.locator(".pro-card", { has: plot }).first();
  await expect(async () => {
    await hoverPoint(page, testid, trace, frac);
    const text = ((await hover.textContent()) ?? "").trim();
    expect(text).not.toEqual("");
    const hoverBox = (await hover.boundingBox())!;
    const cardBox = (await card.boundingBox())!;
    expect(
      hoverBox.x,
      `the hover at ${frac} starts inside the card`
    ).toBeGreaterThanOrEqual(cardBox.x - 1);
    expect(
      hoverBox.x + hoverBox.width,
      `the hover at ${frac} ends inside the card`
    ).toBeLessThanOrEqual(cardBox.x + cardBox.width + 1);
  }).toPass({ timeout: 20_000 });
}

/** Metric 3: the key sits above the chart and names every line. */
async function expectKeyAbove(page: Page, chartClass: string, names: string[]) {
  const key = page.getByTestId("chart-key");
  const text = (await key.textContent()) ?? "";
  for (const name of names) {
    expect(text, `the key names ${name}`).toContain(name);
  }
  const keyBox = (await key.boundingBox())!;
  const svgBox = (await page
    .locator(`${chartClass} svg.main-svg`)
    .first()
    .boundingBox())!;
  expect(
    keyBox.y + keyBox.height,
    "the key sits above the chart"
  ).toBeLessThanOrEqual(svgBox.y + 1);
}

/** Metric 3: the card's units line above a table. */
async function expectTableUnits(page: Page, titleId: string, units: string) {
  const card = page.locator(".pro-card", { has: page.locator(`#${titleId}`) });
  await expect(card.locator(".pro-card-count")).toContainText(units);
}

const day = (v: unknown): string =>
  typeof v === "number"
    ? new Date(v).toISOString().slice(0, 10)
    : String(v).slice(0, 10);

async function pricesChartState(page: Page) {
  return page.getByTestId("prices-plot").evaluate((el: any) => ({
    traces: el.data?.length ?? 0,
    priceX: el.data?.[0]?.x?.length ?? 0,
    xRange: el._fullLayout?.xaxis?.range as unknown,
    yRange: el._fullLayout?.yaxis?.range as unknown,
    shapes: (el.layout?.shapes ?? []).filter((s: any) => s.visible !== false)
      .length,
    eventsVisible: el.data?.[1]?.visible as unknown,
  }));
}

for (const width of [1440, 375]) {
  test.describe(`layout at ${width} px`, () => {
    test(`curves fits: no sideways scroll, chart in its card`, async ({
      browser,
    }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(CURVES);
        await chartReady(page, "curves-plot");
        await expectNoSideScroll(page);
        await expectChartsFitCards(page);
      } finally {
        await context.close();
      }
    });

    test(`treasury fits: no sideways scroll, chart in its card`, async ({
      browser,
    }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(TREASURY);
        await chartReady(page, "treasury-plot");
        await expectNoSideScroll(page);
        await expectChartsFitCards(page);
      } finally {
        await context.close();
      }
    });

    test(`cpi fits: no sideways scroll, chart in its card`, async ({
      browser,
    }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(CPI);
        await chartReady(page, "cpi-plot");
        await expectNoSideScroll(page);
        await expectChartsFitCards(page);
      } finally {
        await context.close();
      }
    });

    test(`prices fits after picking an identifier and View Prices`, async ({
      browser,
    }) => {
      const { context, page } = await openPrices(browser, width);
      try {
        await page.goto("/data/prices");
        await chartReady(page, "prices-plot");
        await expectNoSideScroll(page);
        await expectChartsFitCards(page);
        // Pick the mock bond through the filter, as a user does.
        await page.waitForLoadState("networkidle");
        await page.locator("select.type-select").selectOption("CUSIP");
        await page.locator("input.cusip-input").fill("91282CMM0");
        await page.getByRole("button", { name: "View Prices" }).click();
        await page.waitForURL(/type=cusip&id=91282CMM0/);
        await chartReady(page, "prices-plot");
        await expectNoSideScroll(page);
        await expectChartsFitCards(page);
      } finally {
        await context.close();
      }
    });
  });
}

test.describe("wide tables scroll inside their card at 375 px", () => {
  test("treasury: the 8-column table scrolls, the page does not", async ({
    browser,
  }) => {
    const { context, page } = await openAsOf(browser, 375);
    try {
      await page.goto(TREASURY);
      await chartReady(page, "treasury-plot");
      const scroller = page
        .locator(".pro-card", { has: page.locator("#treasury-table-title") })
        .locator(".scroll");
      await expect
        .poll(
          async () =>
            await scroller.evaluate(
              (el) => el.scrollWidth > el.clientWidth + 1
            ),
          { timeout: 10_000 }
        )
        .toBe(true);
      await expectTableScrollers(page, "treasury");
    } finally {
      await context.close();
    }
  });

  test("prices and its events table never widen the page", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 375);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      await expect(
        page.getByRole("table", { name: "Dividends and splits" })
      ).toBeVisible({ timeout: 30_000 });
      await expectTableScrollers(page, "prices");
    } finally {
      await context.close();
    }
  });
});

test.describe("card order: header, choices, chart, table", () => {
  test("curves", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CURVES);
      await chartReady(page, "curves-plot");
      await expectCardOrder(page, "curves-chart-title", "par-spot-title");
    } finally {
      await context.close();
    }
  });

  test("treasury", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(TREASURY);
      await chartReady(page, "treasury-plot");
      await expectCardOrder(
        page,
        "treasury-chart-title",
        "treasury-table-title"
      );
    } finally {
      await context.close();
    }
  });

  test("cpi", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CPI);
      await chartReady(page, "cpi-plot");
      await expectCardOrder(page, "cpi-chart-title", "cpi-table-title");
    } finally {
      await context.close();
    }
  });

  test("prices, with the range buttons above the chart", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      await expectCardOrder(page, "prices-chart-title", "prices-table-title");
      const buttons = page.getByRole("group", { name: "Chart range" });
      await expect(buttons.getByRole("button", { name: "1M" })).toBeVisible();
      const buttonsBox = (await buttons.boundingBox())!;
      const svgBox = (await page
        .locator(".price-chart svg.main-svg")
        .first()
        .boundingBox())!;
      expect(
        buttonsBox.y + buttonsBox.height,
        "the 1M to All buttons sit above the chart"
      ).toBeLessThanOrEqual(svgBox.y + 1);
    } finally {
      await context.close();
    }
  });
});

test.describe("units, key and dashes", () => {
  test("curves: one chart, exact axis titles, every line hovered", async ({
    browser,
  }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CURVES);
      await chartReady(page, "curves-plot");
      const chart = page.locator(".curves-chart");
      await expect(chart.locator("svg.main-svg .xtitle")).toHaveText(
        "Years to maturity (forward: starting year)"
      );
      await expect(chart.locator("svg.main-svg .ytitle")).toHaveText(
        "Yield, % a year"
      );
      await expectKeyAbove(page, ".curves-chart", [
        "Par yield",
        "Spot rate",
        "10-year forward rate",
      ]);
      // Each line's hover states units and period: hovering a par point
      // shows par and spot, and hovering a forward point shows the
      // forward line.
      const mid = await hoverText(page, "curves-plot", 0, 0.5);
      expect(mid).toContain("Par yield");
      expect(mid).toContain("Spot rate");
      expect(mid).toContain("% a year");
      const forward = await hoverText(page, "curves-plot", 2, 0);
      expect(forward).toContain("10-year forward from year");
      expect(forward).toContain("% a year");
      await expectTableUnits(page, "par-spot-title", "% a year");
      await expectTableUnits(page, "forward-title", "% a year");
    } finally {
      await context.close();
    }
  });

  test("treasury: hover, key and table units", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(TREASURY);
      await chartReady(page, "treasury-plot");
      await expectKeyAbove(page, ".curve-chart", ["Par yield"]);
      const text = await hoverText(page, "treasury-plot", 0, 0.5);
      expect(text).toContain("Par yield");
      expect(text).toContain("% a year");
      await expectTableUnits(page, "treasury-table-title", "% a year");
    } finally {
      await context.close();
    }
  });

  test("cpi: hover, key and table units", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CPI);
      await chartReady(page, "cpi-plot");
      await expectKeyAbove(page, ".cpi-chart", ["CPI-U Level"]);
      const text = await hoverText(page, "cpi-plot", 0, 0.5);
      expect(text).toContain("CPI-U Level, monthly");
      await expectTableUnits(page, "cpi-table-title", "monthly");
    } finally {
      await context.close();
    }
  });

  test("prices: hover, key and table units", async ({ browser }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      await expectKeyAbove(page, ".price-chart", ["Daily closes"]);
      const text = await hoverText(page, "prices-plot", 0, 0.5);
      expect(text).toContain("Daily close");
      expect(text).toContain("USD a share");
      await expectTableUnits(page, "prices-table-title", "USD a share");
    } finally {
      await context.close();
    }
  });
});

test.describe("paging: 100 rows, the count, Show 100 more", () => {
  test("prices: the first 100 match the fixture order, then 100 more", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      const table = page.getByRole("table", { name: "Daily closes" });
      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(100, { timeout: 30_000 });
      // The events card renders above the table once streamed; wait for it
      // so its layout shift cannot move the pager under a click.
      await expect(
        page.getByRole("table", { name: "Dividends and splits" })
      ).toBeVisible({ timeout: 30_000 });
      const dates = await rows.locator("td:first-child").allTextContents();
      const newestFirst = [...STOCK_DATES].reverse();
      expect(dates.slice(0, 3)).toEqual(newestFirst.slice(0, 3));
      expect(dates.slice(97, 100)).toEqual(newestFirst.slice(97, 100));
      const card = page.locator(".pro-card", {
        has: page.locator("#prices-table-title"),
      });
      await expect(card.locator(".pro-card-count")).toContainText(
        STOCK_TOTAL.toLocaleString("en-US")
      );
      const more = page.getByRole("button", { name: "Show 100 more" });
      await more.click();
      await expect(rows).toHaveCount(200);
      // To the end: the last click adds only the rest, then the button
      // disappears. Each click waits for its rows, so a still-attached
      // button is never clicked twice for one window.
      for (;;) {
        if ((await more.count()) === 0) break;
        const before = await rows.count();
        await more.click();
        await expect(rows).toHaveCount(Math.min(before + 100, STOCK_TOTAL), {
          timeout: 15_000,
        });
      }
      await expect(rows).toHaveCount(STOCK_TOTAL);
      await expect(more).toHaveCount(0);
    } finally {
      await context.close();
    }
  });

  test("cpi: the last click adds only the rest", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CPI);
      const table = page.getByRole("table", { name: "Monthly CPI data" });
      const rows = table.locator("tbody tr");
      await expect(rows).toHaveCount(100, { timeout: 30_000 });
      const dates = await rows.locator("td:first-child").allTextContents();
      const newestFirst = [...CPI_ROWS].reverse();
      expect(dates.slice(0, 3)).toEqual(
        newestFirst.slice(0, 3).map((r) => r.date)
      );
      expect(dates.slice(97, 100)).toEqual(
        newestFirst.slice(97, 100).map((r) => r.date)
      );
      const card = page.locator(".pro-card", {
        has: page.locator("#cpi-table-title"),
      });
      await expect(card.locator(".pro-card-count")).toContainText("130");
      const more = page.getByRole("button", { name: "Show 100 more" });
      await more.click();
      await expect(rows).toHaveCount(130);
      await expect(more).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe("values match the mock fixtures", () => {
  test("curves par and forward rows", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CURVES);
      await chartReady(page, "curves-plot");
      const par = page.getByRole("table", { name: "Par and spot rates" });
      await expect(
        par.locator("tbody tr").filter({ hasText: "2Y" }).locator("td")
      ).toHaveText(["2Y", "4.100", "4.100"]);
      const forward = page.getByRole("table", {
        name: "10-year forward rates",
      });
      await expect(
        forward.locator("tbody tr").first().locator("td")
      ).toHaveText(["0Y", "4.100"]);
    } finally {
      await context.close();
    }
  });

  test("treasury coupon, par yield and clean price", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(TREASURY);
      await chartReady(page, "treasury-plot");
      const row = page
        .getByRole("table", { name: "On-the-run Treasury constituents" })
        .locator("tbody tr")
        .filter({ hasText: "FIXTURE2Y" });
      await expect(row.locator("td.yield-cell")).toHaveText("3.500%");
      await expect(row.locator("td.par-yield-cell")).toHaveText("4.100%");
      await expect(row.locator("td.price-cell")).toHaveText("99.2400");
    } finally {
      await context.close();
    }
  });

  test("cpi newest row and its month-over-month", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CPI);
      const table = page.getByRole("table", { name: "Monthly CPI data" });
      await expect(table.locator("tbody tr").first()).toBeVisible({
        timeout: 30_000,
      });
      const newest = CPI_ROWS[CPI_ROWS.length - 1];
      const prev = CPI_ROWS[CPI_ROWS.length - 2];
      const mom =
        ((Number(newest.value) - Number(prev.value)) / Number(prev.value)) *
        100;
      await expect(table.locator("tbody tr").first().locator("td")).toHaveText([
        newest.date,
        newest.value,
        `+${mom.toFixed(3)}%`,
      ]);
    } finally {
      await context.close();
    }
  });

  test("prices newest close at 2 decimals", async ({ browser }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      const table = page.getByRole("table", { name: "Daily closes" });
      await expect(table.locator("tbody tr").first()).toBeVisible({
        timeout: 30_000,
      });
      const expected = Number(mockClose(STOCK_TOTAL - 1, 70, 0.1)).toFixed(2);
      await expect(table.locator("tbody tr").first().locator("td")).toHaveText([
        STOCK_DATES[STOCK_TOTAL - 1],
        expected,
      ]);
    } finally {
      await context.close();
    }
  });
});

test.describe("prices range buttons and events toggle", () => {
  test("1M narrows to the last month, All restores the full span, y refits", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      const first = await pricesChartState(page);
      // The default window on load is the full span, as before (Plotly
      // autoranges over every close on both).
      expect(day((first.xRange as unknown[])[0]) <= STOCK_DATES[0]).toBe(true);
      expect(
        day((first.xRange as unknown[])[1]) >= STOCK_DATES[STOCK_TOTAL - 1]
      ).toBe(true);
      const buttons = page.getByRole("group", { name: "Chart range" });
      await buttons.getByRole("button", { name: "1M" }).click();
      await expect
        .poll(async () => (await pricesChartState(page)).xRange, {
          timeout: 10_000,
        })
        .not.toEqual(first.xRange);
      const narrowed = await pricesChartState(page);
      expect(day((narrowed.xRange as unknown[])[0])).toBe("2026-11-21");
      expect(day((narrowed.xRange as unknown[])[1])).toBe("2026-12-21");
      expect(narrowed.yRange).not.toEqual(first.yRange);
      await buttons.getByRole("button", { name: "All" }).click();
      await expect
        .poll(async () => (await pricesChartState(page)).xRange, {
          timeout: 10_000,
        })
        .toEqual(first.xRange);
      expect((await pricesChartState(page)).yRange).toEqual(first.yRange);
    } finally {
      await context.close();
    }
  });

  test("the events toggle keeps the zoom and hides the markers", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 1440);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      const box = page.getByRole("checkbox", { name: "Show events" });
      await expect(box).toBeChecked({ timeout: 30_000 });
      const buttons = page.getByRole("group", { name: "Chart range" });
      const loaded = await pricesChartState(page);
      await buttons.getByRole("button", { name: "1Y" }).click();
      await expect
        .poll(async () => (await pricesChartState(page)).xRange, {
          timeout: 10_000,
        })
        .not.toEqual(loaded.xRange);
      const before = await pricesChartState(page);
      expect(before.eventsVisible).toBe(true);
      await box.uncheck();
      await expect
        .poll(async () => (await pricesChartState(page)).eventsVisible)
        .toBe(false);
      const off = await pricesChartState(page);
      expect(off.xRange).toEqual(before.xRange);
      expect(off.shapes).toBe(0);
      await box.check();
      await expect
        .poll(async () => (await pricesChartState(page)).eventsVisible)
        .toBe(true);
      const on = await pricesChartState(page);
      expect(on.xRange).toEqual(before.xRange);
      expect(on.shapes).toBe(before.shapes);
      expect(on.shapes).toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });

  test("at 375 px the markers sit below the price plot area", async ({
    browser,
  }) => {
    const { context, page } = await openPrices(browser, 375);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      await expect(
        page.getByRole("checkbox", { name: "Show events" })
      ).toBeChecked({ timeout: 30_000 });
      const geometry = await page
        .getByTestId("prices-plot")
        .evaluate((el: any) => {
          const f = el._fullLayout;
          const box = (ax: any) => ({
            top: ax._offset as number,
            bottom: (ax._offset as number) + (ax._length as number),
          });
          return {
            overlaying: f.yaxis2.overlaying as unknown,
            domain: f.yaxis2.domain as unknown,
            price: box(f.yaxis),
            strip: box(f.yaxis2),
            markerCount: el.data?.[1]?.x?.length ?? 0,
          };
        });
      expect(geometry.markerCount).toBeGreaterThan(0);
      // A plain second axis: Plotly ignores domain on an overlaying one.
      expect(geometry.overlaying).toBe(false);
      expect(geometry.domain).toEqual([0, 0.1]);
      expect(
        geometry.strip.top,
        "the drawn event strip sits below the drawn price axis"
      ).toBeGreaterThanOrEqual(geometry.price.bottom - 1);
    } finally {
      await context.close();
    }
  });
});

test.describe("hovers stay inside the card at 375 px", () => {
  test("prices: left, middle and right", async ({ browser }) => {
    const { context, page } = await openPrices(browser, 375);
    try {
      await page.goto(AAPL);
      await chartReady(page, "prices-plot");
      await expect(
        page.getByRole("checkbox", { name: "Show events" })
      ).toBeChecked({ timeout: 30_000 });
      for (const frac of [0, 0.5, 1]) {
        await expectHoverInsideCard(page, "prices-plot", 0, frac);
      }
    } finally {
      await context.close();
    }
  });

  test("curves: left, middle and right, and the x title draws small", async ({
    browser,
  }) => {
    const { context, page } = await openAsOf(browser, 375);
    try {
      await page.goto(CURVES);
      await chartReady(page, "curves-plot");
      for (const frac of [0, 0.5, 1]) {
        await expectHoverInsideCard(page, "curves-plot", 0, frac);
      }
      // The long x title draws at 10px at phone widths, so it is not cut.
      const size = await page
        .locator(".curves-chart svg.main-svg .xtitle")
        .evaluate((el) => getComputedStyle(el).fontSize);
      expect(size).toBe("10px");
    } finally {
      await context.close();
    }
  });
});

test.describe("cpi range buttons", () => {
  test("1Y narrows to the last year, All restores the full span", async ({
    browser,
  }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto(CPI);
      await chartReady(page, "cpi-plot");
      const xRange = () =>
        page
          .getByTestId("cpi-plot")
          .evaluate((el: any) => el._fullLayout?.xaxis?.range as unknown);
      const first = await xRange();
      expect(day((first as unknown[])[0]) <= CPI_ROWS[0].date).toBe(true);
      expect(day((first as unknown[])[1]) >= CPI_ROWS[129].date).toBe(true);
      const buttons = page.getByRole("group", { name: "Chart range" });
      await buttons.getByRole("button", { name: "1Y" }).click();
      await expect.poll(xRange, { timeout: 10_000 }).not.toEqual(first);
      const narrowed = (await xRange()) as unknown[];
      expect(day(narrowed[0])).toBe("2025-11-15");
      expect(day(narrowed[1])).toBe("2026-11-15");
      await buttons.getByRole("button", { name: "All" }).click();
      await expect.poll(xRange, { timeout: 10_000 }).toEqual(first);
    } finally {
      await context.close();
    }
  });
});

test.describe("curves forward term keeps its URL", () => {
  test("1Y navigates, presses and survives a reload", async ({ browser }) => {
    const { context, page } = await openAsOf(browser, 1440);
    try {
      await page.goto("/data/curves?asof=2026-12-24");
      await chartReady(page, "curves-plot");
      const group = page.getByRole("group", { name: "Forward term" });
      await expect(group.getByRole("button", { name: "10Y" })).toHaveAttribute(
        "aria-pressed",
        "true",
        { timeout: 30_000 }
      );
      await group.getByRole("button", { name: "1Y" }).click();
      await page.waitForURL(/\/data\/curves\?asof=2026-12-24&term=1$/, {
        timeout: 15_000,
      });
      expect(page.url()).toContain("/data/curves?asof=2026-12-24&term=1");
      await expect(group.getByRole("button", { name: "1Y" })).toHaveAttribute(
        "aria-pressed",
        "true"
      );
      await expect(
        page.getByRole("heading", { name: "1Y Forward Rate by Start Year" })
      ).toBeVisible();
      await page.reload();
      await expect(
        page.getByRole("group", { name: "Forward term" }).getByRole("button", {
          name: "1Y",
        })
      ).toHaveAttribute("aria-pressed", "true");
    } finally {
      await context.close();
    }
  });
});

for (const width of [1440, 375]) {
  test.describe(`only the page scrolls vertically at ${width} px`, () => {
    test("curves", async ({ browser }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(CURVES);
        await chartReady(page, "curves-plot");
        await expectNoVerticalScrollers(page, `curves @${width}`);
      } finally {
        await context.close();
      }
    });

    test("treasury", async ({ browser }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(TREASURY);
        await chartReady(page, "treasury-plot");
        await expectNoVerticalScrollers(page, `treasury @${width}`);
      } finally {
        await context.close();
      }
    });

    test("cpi", async ({ browser }) => {
      const { context, page } = await openAsOf(browser, width);
      try {
        await page.goto(CPI);
        await chartReady(page, "cpi-plot");
        await expectNoVerticalScrollers(page, `cpi @${width}`);
      } finally {
        await context.close();
      }
    });

    test("prices", async ({ browser }) => {
      const { context, page } = await openPrices(browser, width);
      try {
        await page.goto(AAPL);
        await chartReady(page, "prices-plot");
        await expect(
          page.getByRole("table", { name: "Dividends and splits" })
        ).toBeVisible({ timeout: 30_000 });
        await expectNoVerticalScrollers(page, `prices @${width}`);
      } finally {
        await context.close();
      }
    });
  });
}
