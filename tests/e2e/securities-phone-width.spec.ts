/**
 * US-487 metric 4: a security page for an ETF, a bond and an option has no
 * sideways page scroll at 375px, and the desktop layout is unchanged.
 * US-491: SPY also has dividends, a split and a price chart, and the bond a
 * price chart only; the dividend table scrolls inside its own box.
 *
 * Mocks only, never the live ledger or broker (8085): the in-process mock
 * broker (fixtures/mock-security-broker.ts) serves the fixtures, and its own
 * `node build/index.js` runs on a free port (fixtures/mock-ui-server.ts).
 * Needs a fresh `npm run build`.
 *
 * US-524: the desktop box-width table (US-522's 1280px measurements) pinned
 * the old cards, so the desktop test is updated, not deleted: at 1440px
 * each page has no sideways page scroll and its inner boxes fit. The 375px
 * tests stay as they are. The securities list and the new-security page
 * join both widths, and every page also checks that only the page scrolls
 * up and down.
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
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
import {
  US472_FULL,
  US472_OPTION,
} from "../../src/tests/fixtures/options-us472";
import { buildDividends } from "../../src/tests/fixtures/income-us453";

/** An ETF, as GetByIds returns it. Fixture values, not market data. */
const SPY: Us417Fixture & { firstTradeDate: string } = {
  uuid: "48700000-0000-4000-8000-000000000001",
  productType: "ETF",
  assetClass: "EQUITY",
  issuerName: "SPDR S&P 500 ETF Trust",
  identifierType: "EXCH_TICKER",
  identifier: "SPY",
  firstTradeDate: "1993-01-29",
  settlementCurrency: "USD",
};

/** US-491: 120 month-end closes from Jan 2016. Fixture values. */
const CLOSES = Array.from({ length: 120 }, (_, i) => ({
  date: new Date(Date.UTC(2016, i + 1, 0)).toISOString().slice(0, 10),
  value: (200 + i * 2.5 + (i % 7) * 3).toFixed(2),
}));

const PAGES = [
  { name: "ETF (SPY)", uuid: SPY.uuid, chart: true, dividends: true },
  {
    name: "bond",
    uuid: US417_SECURITIES.bond.uuid,
    chart: true,
    dividends: false,
  },
  { name: "option", uuid: US472_OPTION.uuid, chart: false, dividends: false },
];

/** US-524: the rogue-vertical-scroller check from
 * single-page-scrollbar.spec.ts: only the page may scroll up and down. */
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

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockSecurityBroker;
let ui: MockUiServer;
let context: BrowserContext;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  broker = await startMockSecurityBroker(
    [...Object.values(US417_SECURITIES), US472_OPTION, SPY],
    {
      valuations: { [US472_OPTION.uuid]: US472_FULL },
      dividends: { [SPY.uuid]: buildDividends },
      splits: { [SPY.uuid]: [{ exDate: "2020-08-31", from: "1", to: "4" }] },
      priceSeries: {
        [SPY.uuid]: CLOSES,
        [US417_SECURITIES.bond.uuid]: CLOSES,
      },
    }
  );
  ui = await startMockUiServer(broker.address);
  context = await ui.context(browser);
});

test.afterAll(async () => {
  await context?.close();
  ui?.close();
  await broker?.close();
});

async function open(
  page: Page,
  { uuid, chart, dividends }: SecurityPage,
  width: number
) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${ui.baseURL}/data/securities/${uuid}`);
  await expect(page.locator(".detail-container")).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForLoadState("networkidle");
  // The option's Valuation card streams in after the page.
  await expect(page.getByText("Valuing…")).toHaveCount(0, { timeout: 30_000 });
  // US-491: Plotly draws the price chart after mount.
  if (chart) {
    await expect(
      page.locator("[data-testid=price-history-chart] .main-svg").first()
    ).toBeVisible({ timeout: 30_000 });
  }
  if (dividends) {
    await expect(page.getByRole("table", { name: "Dividends" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Splits" })).toBeVisible();
  }
}

type SecurityPage = (typeof PAGES)[number];

/** Each `inner`'s left and right edges against its closest `outer`. */
function edges(page: Page, inner: string, outer: string) {
  return page.evaluate(
    ([inner, outer]) =>
      Array.from(document.querySelectorAll(inner)).map((e) => {
        const box = e.getBoundingClientRect();
        const parent = e.closest(outer)!.getBoundingClientRect();
        return {
          left: box.left - parent.left,
          right: parent.right - box.right,
        };
      }),
    [inner, outer]
  );
}

/** The chart and the dividend scroll box fit inside their sections. */
async function expectInnerBoxesFit(page: Page, p: SecurityPage) {
  const boxes = [
    ...(p.chart
      ? await edges(page, "[data-testid=price-history-chart]", ".ph-section")
      : []),
    ...(p.dividends
      ? await edges(page, ".ca-section .scroll", ".ca-section")
      : []),
  ];
  expect(boxes).toHaveLength((p.chart ? 1 : 0) + (p.dividends ? 1 : 0));
  for (const b of boxes) {
    expect(b.left).toBeGreaterThanOrEqual(0);
    expect(b.right).toBeGreaterThanOrEqual(0);
  }
}

for (const p of PAGES) {
  const { name } = p;
  test(`${name}: no sideways page scroll at 375px`, async () => {
    const page = await context.newPage();
    await open(page, p, 375);
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(scrollWidth).toBeLessThanOrEqual(375);
    // US-491: the chart, and the dividend table's scroll box, fit inside
    // their sections; a wide table scrolls inside its own box.
    await expectInnerBoxesFit(page, p);
    // The sections keep the details' 12px phone margins, not 40px.
    const offsets = await page.evaluate(() => {
      const details = document
        .querySelector(".detail-container")!
        .getBoundingClientRect();
      return Array.from(
        document.querySelectorAll(".ca-section, .ph-section")
      ).map((e) => {
        const box = e.getBoundingClientRect();
        return [box.left - details.left, details.right - box.right];
      });
    });
    expect(offsets).toHaveLength(1 + (p.dividends ? 1 : 0));
    for (const offset of offsets.flat()) {
      expect(Math.abs(offset)).toBeLessThan(1);
    }
    // US-522: every card lines up with the details box — the grid cards
    // plus Cashflows and Valuation, which used to sit 12px in. The grid's
    // 1px border insets its cards, hence the looser bound.
    const cardOffsets = await page.evaluate(() => {
      const details = document
        .querySelector(".detail-container")!
        .getBoundingClientRect();
      return Array.from(
        document.querySelectorAll(
          ".section-grid .card, .cashflows, .option-valuation"
        )
      ).map((e) => {
        const box = e.getBoundingClientRect();
        return [box.left - details.left, details.right - box.right];
      });
    });
    expect(cardOffsets.length).toBeGreaterThanOrEqual(2);
    for (const offset of cardOffsets.flat()) {
      expect(Math.abs(offset)).toBeLessThan(2);
    }
    await page.close();
  });

  // US-524: the 1280px box-width table pinned the old cards; the desktop
  // test now checks no sideways scroll and fitting inner boxes at 1440px.
  test(`${name}: no sideways page scroll at 1440px`, async () => {
    const page = await context.newPage();
    await open(page, p, 1440);
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(scrollWidth).toBeLessThanOrEqual(1440);
    await expectInnerBoxesFit(page, p);
    await page.close();
  });

  test(`${name}: only the page scrolls up and down at 1440px and 375px`, async () => {
    const page = await context.newPage();
    for (const width of [1440, 375]) {
      await open(page, p, width);
      await expectNoVerticalScrollers(
        page,
        `/data/securities/${p.uuid} @${width}px`
      );
    }
    await page.close();
  });
}

// US-524: the securities list and the new-security page at both widths.
for (const path of ["/data/securities", "/data/securities/new"]) {
  for (const width of [1440, 375]) {
    test(`${path}: no sideways page scroll at ${width}px`, async () => {
      const page = await context.newPage();
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${ui.baseURL}${path}`);
      if (path === "/data/securities") {
        await expect(page.locator("table tbody tr").first()).toBeVisible({
          timeout: 30_000,
        });
      } else {
        await expect(
          page.getByRole("button", { name: "Create" })
        ).toBeVisible({ timeout: 30_000 });
      }
      await page.waitForLoadState("networkidle");
      const scrollWidth = await page.evaluate(
        () => document.documentElement.scrollWidth
      );
      expect(scrollWidth).toBeLessThanOrEqual(width);
      await expectNoVerticalScrollers(page, `${path} @${width}px`);
      await page.close();
    });
  }
}
