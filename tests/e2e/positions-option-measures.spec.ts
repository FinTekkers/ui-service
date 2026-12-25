/**
 * US-472 metrics 2 and 3 on /data/positions: "Option measures" adds the
 * catalog's option measures, the request carries them, and the grid shows
 * them as the position response returns them (ledger-service LS-330).
 *
 * Mocks only, never the live ledger or broker (8085): the in-process mock
 * broker serves the options-us472 position rows, and its own
 * `node build/index.js` runs on a free port. Labels and units are read from
 * the ledger-models catalog at test time.
 */
import { test, expect, type BrowserContext } from "@playwright/test";
import { createRequire } from "module";
import {
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
import { US472_POSITIONS } from "../../src/tests/fixtures/options-us472";

const require = createRequire(import.meta.url);
const CATALOG: {
  measures: {
    name: string;
    enum_value: number;
    display_name: string;
    units: string | null;
    applies_to: string[];
  }[];
} = require("@fintekkers/ledger-models/catalog/measures.json");
// The catalog's option-only measures, as $lib/measureCatalog picks them:
// every applies_to entry is EQUITY_OPTION (under the OPTION node).
const OPTION_MEASURES = CATALOG.measures.filter(
  (m) =>
    m.applies_to.length > 0 &&
    m.applies_to.every((node) => node === "OPTION" || node === "EQUITY_OPTION")
);

const [SHORT_CALL, SHORT_PUT, NO_VOL] = US472_POSITIONS;
const START =
  "/data/positions?fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY" +
  "&positionView=DEFAULT_VIEW&positionType=TRANSACTION";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

let broker: MockSecurityBroker;
let ui: MockUiServer;
let context: BrowserContext;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  broker = await startMockSecurityBroker([], {
    optionPositions: US472_POSITIONS,
  });
  ui = await startMockUiServer(broker.address);
  context = await ui.context(browser);
});

test.afterAll(async () => {
  await context?.close();
  ui?.close();
  await broker?.close();
});

test("Option measures: the request carries them, signs and reasons as returned", async () => {
  test.setTimeout(90_000);
  expect(OPTION_MEASURES.map((m) => m.name)).toContain("DELTA_SHARES");
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${ui.baseURL}${START}`);
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Option measures" }).click();
  await page.getByRole("button", { name: "Fetch position" }).click();
  await page.waitForURL(/DELTA_SHARES/, { timeout: 30_000 });
  const table = page.getByRole("table");
  await expect(table).toBeVisible({ timeout: 30_000 });

  const sent = broker.positionMeasures().at(-1)!;
  for (const m of OPTION_MEASURES) expect(sent).toContain(m.enum_value);

  // Each option header: its catalog label and units.
  const headers = table.locator("thead th");
  const headerTexts = await headers.allTextContents();
  const columnOf = (name: string) => {
    const m = OPTION_MEASURES.find((o) => o.name === name)!;
    const i = headerTexts.findIndex(
      (t) => t.trim().startsWith(m.display_name) && t.includes(m.units!)
    );
    expect(i, `column ${m.display_name} with its units`).toBeGreaterThan(-1);
    return i;
  };
  for (const m of OPTION_MEASURES) columnOf(m.name);

  const cell = (description: string, name: string) =>
    table
      .locator("tbody tr")
      .filter({ hasText: description })
      .locator("td")
      .nth(columnOf(name));

  await expect(cell(SHORT_CALL.description, "DELTA_SHARES")).toHaveText(
    /^\s*-\d/
  );
  await expect(cell(SHORT_CALL.description, "DELTA_SHARES")).toHaveText(
    SHORT_CALL.values.DELTA_SHARES
  );
  await expect(cell(SHORT_PUT.description, "DELTA_SHARES")).toHaveText(
    SHORT_PUT.values.DELTA_SHARES
  );
  await expect(cell(SHORT_PUT.description, "DELTA_SHARES")).not.toContainText(
    "-"
  );

  for (const warning of NO_VOL.warnings) {
    const td = cell(NO_VOL.description, warning.measure!);
    await expect(td).toContainText(warning.code);
    await expect(td).toContainText(warning.message);
    await expect(td).not.toHaveText(/^\s*0?\s*$/);
  }
  await page.close();
});
