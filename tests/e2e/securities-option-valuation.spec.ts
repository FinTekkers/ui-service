/**
 * US-472: an option's /data/securities/<uuid> page shows its Valuation
 * card from Security/GetValuation (LM-704), streamed after the page.
 *
 * Mocks only, never the live ledger or broker (8085): the in-process mock
 * broker (fixtures/mock-security-broker.ts) serves the options-us472
 * responses, and its own `node build/index.js` runs on a free port.
 * Labels and units are read from the ledger-models catalog at test time.
 *
 * - Every measure: seven tiles laid out 4 + 3 on desktop, each with its
 *   catalog units, the price date and a Projected flag (metric 5).
 * - No implied volatility, on a 375px phone: every tile names its reason,
 *   never 0 or blank; the tiles stack two across, each reason wraps inside
 *   its tile, and the card adds no page width (metric 3).
 * - A failed call: the card's error, and the details and Cashflows still
 *   render (the call never blocks the page).
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "module";
import {
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
import { US417_SECURITIES } from "../../src/tests/fixtures/securities-us417";
import {
  US472_FULL,
  US472_NO_VOL,
  US472_OPTION,
  US472_OPTION_NO_VOL,
  US472_OPTION_UNAVAILABLE,
} from "../../src/tests/fixtures/options-us472";

const require = createRequire(import.meta.url);
const CATALOG: {
  measures: { name: string; display_name: string; units: string | null }[];
} = require("@fintekkers/ledger-models/catalog/measures.json");
const entry = (name: string) => CATALOG.measures.find((m) => m.name === name)!;

const CARD = [
  "MODEL_PRICE",
  "IMPLIED_VOLATILITY",
  "DELTA",
  "GAMMA",
  "VEGA",
  "THETA",
  "RHO",
];

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockSecurityBroker;
let ui: MockUiServer;
let context: BrowserContext;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  broker = await startMockSecurityBroker(
    [
      ...Object.values(US417_SECURITIES),
      US472_OPTION,
      US472_OPTION_NO_VOL,
      US472_OPTION_UNAVAILABLE,
    ],
    {
      valuations: {
        [US472_OPTION.uuid]: US472_FULL,
        [US472_OPTION_NO_VOL.uuid]: US472_NO_VOL,
        [US472_OPTION_UNAVAILABLE.uuid]: "unavailable",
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

async function openOption(page: Page, uuid: string) {
  await page.goto(`${ui.baseURL}/data/securities/${uuid}`);
  const card = page.getByRole("region", { name: "Valuation", exact: true });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await expect(card.getByText("Valuing…")).toHaveCount(0, { timeout: 30_000 });
  return card;
}

test("every measure: seven tiles, 4 + 3, units, price date and Projected flags", async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = await openOption(page, US472_OPTION.uuid);

  const tiles = card.locator("li.tile");
  await expect(tiles).toHaveCount(7);
  for (const measure of CARD) {
    const t = tiles.filter({
      has: page.getByText(entry(measure).display_name, { exact: true }),
    });
    await expect(t.locator(".value")).toHaveText(US472_FULL.values[measure]);
    await expect(t.locator(".unit")).toHaveText(entry(measure).units!);
  }

  // 4 + 3: tiles 1–4 share a top, tiles 5–7 a second, lower one.
  const tops: number[] = [];
  for (let i = 0; i < 7; i++) {
    tops.push((await tiles.nth(i).boundingBox())!.y);
  }
  expect(new Set(tops.slice(0, 4)).size).toBe(1);
  expect(new Set(tops.slice(4)).size).toBe(1);
  expect(tops[4]).toBeGreaterThan(tops[0]);

  await expect(card.getByText("Price date 2026-09-30")).toBeVisible();
  await expect(card.getByText("245.10, as of 2026-09-29")).toBeVisible();
  await expect(card.locator(".flag")).toHaveCount(1);
  await expect(card.locator("tbody tr").nth(1)).toContainText("Projected");
  await page.close();
});

test("no implied volatility, on a phone: every tile names its reason, inside the card", async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 375, height: 800 });
  const card = await openOption(page, US472_OPTION_NO_VOL.uuid);

  const tiles = card.locator("li.tile");
  await expect(tiles).toHaveCount(7);
  for (const measure of CARD) {
    const warning = US472_NO_VOL.warnings.find((w) => w.measure === measure)!;
    const t = tiles.filter({
      has: page.getByText(entry(measure).display_name, { exact: true }),
    });
    await expect(t.locator(".value")).toHaveCount(0);
    await expect(t.locator(".reason")).toHaveText(warning.message);
    await expect(t.locator(".reason-code")).toHaveText(warning.code);
  }

  // The card adds no width of its own. (The authenticated shell's sidebar
  // and the security header's identifier row already widen this page at
  // 375px, card or no card: a pre-existing layout, not this card's.)
  const widths = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>(".option-valuation")!;
    const withCard = document.documentElement.scrollWidth;
    el.style.display = "none";
    const withoutCard = document.documentElement.scrollWidth;
    el.style.display = "";
    return { withCard, withoutCard };
  });
  expect(widths.withCard).toBe(widths.withoutCard);
  const cardBox = (await card.boundingBox())!;
  // Two tiles across, stacked down the card.
  const first = (await tiles.nth(0).boundingBox())!;
  const third = (await tiles.nth(2).boundingBox())!;
  expect(third.y).toBeGreaterThan(first.y);
  expect(Math.abs(third.x - first.x)).toBeLessThan(1);
  for (let i = 0; i < 7; i++) {
    const t = tiles.nth(i);
    const box = (await t.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(
      cardBox.x + cardBox.width + 1
    );
    const code = (await t.locator(".reason-code").boundingBox())!;
    expect(code.x + code.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  await page.close();
});

test("a failed call shows the card's error; the details and Cashflows still render", async () => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = await openOption(page, US472_OPTION_UNAVAILABLE.uuid);
  await expect(card.getByRole("alert")).toContainText(
    "UNAVAILABLE: US-472 mock broker: valuation unavailable"
  );
  await expect(card.locator("li.tile")).toHaveCount(0);
  await expect(
    page.getByText(US472_OPTION_UNAVAILABLE.identifier).first()
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Cashflows", exact: true })
  ).toBeVisible();
  await page.close();
});

test("a bond's page sends no valuation call and shows no Valuation card", async () => {
  const page = await context.newPage();
  const before = broker.valuationCalls().length;
  await page.goto(
    `${ui.baseURL}/data/securities/${US417_SECURITIES.bond.uuid}`
  );
  await expect(
    page.getByRole("heading", { name: "Cashflows", exact: true })
  ).toBeVisible({ timeout: 30_000 });
  await expect(
    page.getByRole("region", { name: "Valuation", exact: true })
  ).toHaveCount(0);
  expect(broker.valuationCalls().length).toBe(before);
  await page.close();
});
