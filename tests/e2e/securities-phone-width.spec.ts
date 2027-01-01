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
 * Desktop: at 1280px each page's box widths and scrollWidth equal those an
 * origin/main build gave with these same fixtures (measured 25 Dec 2026,
 * before the US-487 phone rules; re-measured for US-491 on origin/main
 * a2a1d32 with its fixtures, before its phone rules). Numbers, not
 * screenshots.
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

/** The boxes compared at 1280px. US-522: the grouped Pro menu replaces
 * the old sidebar; at 1280px the frame gives the same 960px content. */
const BOXES = [
  'nav[aria-label="Pro sections"]',
  ".content-area",
  ".detail-container",
  ".detail-header",
  ".identifier-row",
  ".section-grid",
  ".card",
  ".option-valuation",
  "section",
  "table",
  ".ca-section",
  ".ph-section",
  "[data-testid=price-history-chart]",
];

/** origin/main at 1280px (25 Dec 2026), per page: box → widths in order.
 * US-491: re-measured on a2a1d32 with SPY's dividends, split and closes
 * and the bond's closes. US-522: the menu row is the new frame's 208px
 * Pro menu, not a main measurement; every other row is still main's. */
const MAIN_1280: Record<string, Record<string, number[]>> = {
  "ETF (SPY)": {
    scrollWidth: [1280],
    'nav[aria-label="Pro sections"]': [208],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [233.73],
    ".section-grid": [880],
    ".card": [292.66, 292.67],
    ".option-valuation": [],
    section: [880, 880],
    table: [407, 407],
    ".ca-section": [880],
    ".ph-section": [880],
    "[data-testid=price-history-chart]": [838],
  },
  bond: {
    scrollWidth: [1280],
    'nav[aria-label="Pro sections"]': [208],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [378.27],
    ".section-grid": [880],
    ".card": [292.66, 292.67, 292.66, 292.66],
    ".option-valuation": [],
    section: [880, 880],
    table: [],
    ".ca-section": [],
    ".ph-section": [880],
    "[data-testid=price-history-chart]": [838],
  },
  option: {
    scrollWidth: [1280],
    'nav[aria-label="Pro sections"]': [208],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [671.28],
    ".section-grid": [880],
    ".card": [292.66, 292.67, 292.66],
    ".option-valuation": [880],
    section: [880, 880, 880],
    table: [660],
    ".ca-section": [],
    ".ph-section": [880],
    "[data-testid=price-history-chart]": [],
  },
};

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
    await page.close();
  });

  test(`${name}: desktop box widths match origin/main at 1280px`, async () => {
    const page = await context.newPage();
    await open(page, p, 1280);
    const widths = await page.evaluate((selectors) => {
      const out: Record<string, number[]> = {
        scrollWidth: [document.documentElement.scrollWidth],
      };
      for (const s of selectors) {
        out[s] = Array.from(document.querySelectorAll(s)).map(
          (e) => e.getBoundingClientRect().width
        );
      }
      return out;
    }, BOXES);
    const expected = MAIN_1280[name];
    for (const key of Object.keys(expected)) {
      expect(widths[key], key).toHaveLength(expected[key].length);
      expected[key].forEach((w, i) =>
        expect(Math.abs(widths[key][i] - w), `${key}[${i}]`).toBeLessThan(1)
      );
    }
    await page.close();
  });
}
