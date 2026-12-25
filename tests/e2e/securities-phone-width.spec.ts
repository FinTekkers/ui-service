/**
 * US-487 metric 4: a security page for an ETF, a bond and an option has no
 * sideways page scroll at 375px, and the desktop layout is unchanged.
 *
 * Mocks only, never the live ledger or broker (8085): the in-process mock
 * broker (fixtures/mock-security-broker.ts) serves the fixtures, and its own
 * `node build/index.js` runs on a free port (fixtures/mock-ui-server.ts).
 * Needs a fresh `npm run build`.
 *
 * Desktop: at 1280px each page's box widths and scrollWidth equal those an
 * origin/main build gave with these same fixtures (measured 25 Dec 2026,
 * before the US-487 phone rules). Numbers, not screenshots.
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

const PAGES = [
  { name: "ETF (SPY)", uuid: SPY.uuid },
  { name: "bond", uuid: US417_SECURITIES.bond.uuid },
  { name: "option", uuid: US472_OPTION.uuid },
];

/** The boxes compared at 1280px. */
const BOXES = [
  ".dashboard-sidebar",
  ".content-area",
  ".detail-container",
  ".detail-header",
  ".identifier-row",
  ".section-grid",
  ".card",
  ".option-valuation",
  "section",
  "table",
];

/** origin/main at 1280px (25 Dec 2026), per page: box → widths in order. */
const MAIN_1280: Record<string, Record<string, number[]>> = {
  "ETF (SPY)": {
    scrollWidth: [1280],
    ".dashboard-sidebar": [320],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [233.73],
    ".section-grid": [880],
    ".card": [292.66, 292.67],
    ".option-valuation": [],
    section: [880, 880],
    table: [],
  },
  bond: {
    scrollWidth: [1280],
    ".dashboard-sidebar": [320],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [378.27],
    ".section-grid": [880],
    ".card": [292.66, 292.67, 292.66, 292.66],
    ".option-valuation": [],
    section: [880, 880],
    table: [],
  },
  option: {
    scrollWidth: [1280],
    ".dashboard-sidebar": [320],
    ".content-area": [960],
    ".detail-container": [880],
    ".detail-header": [880],
    ".identifier-row": [671.28],
    ".section-grid": [880],
    ".card": [292.66, 292.67, 292.66],
    ".option-valuation": [880],
    section: [880, 880, 880],
    table: [660],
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
    { valuations: { [US472_OPTION.uuid]: US472_FULL } }
  );
  ui = await startMockUiServer(broker.address);
  context = await ui.context(browser);
});

test.afterAll(async () => {
  await context?.close();
  ui?.close();
  await broker?.close();
});

async function open(page: Page, uuid: string, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${ui.baseURL}/data/securities/${uuid}`);
  await expect(page.locator(".detail-container")).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForLoadState("networkidle");
  // The option's Valuation card streams in after the page.
  await expect(page.getByText("Valuing…")).toHaveCount(0, { timeout: 30_000 });
}

for (const { name, uuid } of PAGES) {
  test(`${name}: no sideways page scroll at 375px`, async () => {
    const page = await context.newPage();
    await open(page, uuid, 375);
    const scrollWidth = await page.evaluate(
      () => document.documentElement.scrollWidth
    );
    expect(scrollWidth).toBeLessThanOrEqual(375);
    await page.close();
  });

  test(`${name}: desktop box widths match origin/main at 1280px`, async () => {
    const page = await context.newPage();
    await open(page, uuid, 1280);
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
