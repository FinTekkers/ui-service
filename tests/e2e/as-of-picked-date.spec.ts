/**
 * US-488 metric 4: picking 24 Dec 2026 shows 24 Dec 2026 on /data/curves,
 * /data/treasury_curve, the TIPS Pricer and an option's security page, with
 * the browser in UTC and in America/Los_Angeles. Each page sends the end of
 * 24 Dec in New York, endOfDay('2026-12-24', 'America/New_York') (LM-707),
 * and still shows 24 Dec after a reload.
 *
 * The curve pages and the Pricer pick the date in their date field, found
 * by its label. An option's page has no date picker: `?asOf=2026-12-24` is
 * how a date is picked there.
 *
 * /free/tips is not here: it has no date to pick, and it values the latest
 * price within 7 days of the server's clock, so no fixed 24 Dec price stays
 * on it. Its as-of is covered by src/tests/as-of-from-date.test.ts and
 * free-tips-sample-run.test.ts.
 *
 * Mocks only, never the live ledger, price store or broker (8085): two
 * in-process mock brokers (fixtures/mock-as-of-broker.ts for the curves and
 * the Pricer, fixtures/mock-security-broker.ts for the option), each with
 * its own `node build/index.js` on a free port. Needs a fresh `npm run
 * build`.
 */
import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createRequire } from "module";
import {
  PRICE_24_DEC,
  startMockAsOfBroker,
  type MockAsOfBroker,
} from "./fixtures/mock-as-of-broker";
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
  US472_OPTION,
} from "../../src/tests/fixtures/options-us472";

const require = createRequire(import.meta.url);
const {
  endOfDay,
} = require("@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp.js");

const DATE = "2026-12-24";
const NEW_YORK = "America/New_York";
/** What every page must send for 24 Dec: seconds, nanos and zone. */
const END_OF_24_DEC = (() => {
  const millis: number = endOfDay(DATE, NEW_YORK).toMillis();
  const seconds = Math.floor(millis / 1000);
  return {
    seconds,
    nanos: (millis - seconds * 1000) * 1_000_000,
    timeZone: NEW_YORK,
  };
})();

/** The Pricer's manual TIPS, everything but the settlement date. */
const TIPS_QUERY = new URLSearchParams({
  tab: "tips",
  tipsMode: "manual",
  tipsPrice: "98.5",
  currentCpi: "330.5",
  tipsFaceValue: "1000",
  realCouponRate: "0.75",
  tipsCouponFrequency: "SEMIANNUALLY",
  tipsIssueDate: "2015-02-15",
  tipsMaturityDate: "2045-02-15",
  referenceCpi: "236.12",
}).toString();

/** Picks 24 Dec in the date field labelled `label`, as a user does, and
 * waits for the page it navigates to. A fill before the page hydrates is
 * lost (no change handler yet), so it is tried again until it navigates. */
async function pick(page: Page, label: string, url: RegExp) {
  await expect(async () => {
    await page.getByLabel(label).fill(DATE);
    await page.waitForURL(url, { timeout: 5_000, waitUntil: "commit" });
  }).toPass({ timeout: 120_000 });
}

test.use({ storageState: { cookies: [], origins: [] } });
// Each curves load also scans 31 days back for the latest-priced hint.
test.describe.configure({ mode: "serial", timeout: 180_000 });

let curveBroker: MockAsOfBroker;
let securityBroker: MockSecurityBroker;
let curveUi: MockUiServer;
let securityUi: MockUiServer;

test.beforeAll(async () => {
  test.setTimeout(180_000);
  curveBroker = await startMockAsOfBroker();
  securityBroker = await startMockSecurityBroker(
    [...Object.values(US417_SECURITIES), US472_OPTION],
    {
      valuations: { [US472_OPTION.uuid]: US472_FULL },
      pricedOnAsOfDate: true,
    }
  );
  curveUi = await startMockUiServer(curveBroker.address);
  securityUi = await startMockUiServer(securityBroker.address);
});

test.afterAll(async () => {
  curveUi?.close();
  securityUi?.close();
  await curveBroker?.close();
  await securityBroker?.close();
});

for (const timezoneId of ["UTC", "America/Los_Angeles"]) {
  test.describe(`browser in ${timezoneId}`, () => {
    let curves: BrowserContext;
    let securities: BrowserContext;

    test.beforeAll(async ({ browser }) => {
      curves = await curveUi.context(browser, { timezoneId });
      securities = await securityUi.context(browser, { timezoneId });
    });

    test.afterAll(async () => {
      await curves?.close();
      await securities?.close();
    });

    test("/data/treasury_curve: pick 24 Dec, see 24 Dec and its price", async () => {
      const page = await curves.newPage();
      await page.goto("/data/treasury_curve");
      expect(
        await page.evaluate(
          () => Intl.DateTimeFormat().resolvedOptions().timeZone
        )
      ).toBe(timezoneId);
      await expect(page.locator(".pro-lede")).toBeVisible({
        timeout: 60_000,
      });

      curveBroker.reset();
      await pick(page, "Curve date", /\?date=2026-12-24$/);
      for (const pass of ["picked", "reloaded"]) {
        if (pass === "reloaded") {
          curveBroker.reset();
          await page.reload();
        }
        await expect(page.locator(".pro-lede")).toHaveText(
          "On-the-run Treasury yields as of 24 Dec 2026.",
          { timeout: 60_000 }
        );
        await expect(page.getByLabel("Curve date")).toHaveValue(DATE);
        await expect(page.locator(".price-cell").first()).toContainText(
          PRICE_24_DEC
        );
        expect(curveBroker.asOfs("GetByIds")[0]).toEqual(END_OF_24_DEC);
        expect(curveBroker.asOfs("RunCurve")).toContainEqual(END_OF_24_DEC);
        expect(curveBroker.curvePrices().at(-1)).toEqual(
          Array(4).fill(PRICE_24_DEC)
        );
      }
      await page.close();
    });

    test("/data/curves: pick 24 Dec, see the 24 Dec curve", async () => {
      const page = await curves.newPage();
      await page.goto("/data/curves");
      await expect(page.locator(".pro-lede")).toBeVisible({
        timeout: 60_000,
      });

      curveBroker.reset();
      await pick(page, "As of", /asof=2026-12-24/);
      for (const pass of ["picked", "reloaded"]) {
        if (pass === "reloaded") {
          curveBroker.reset();
          await page.reload();
        }
        await expect(page.locator(".pro-lede")).toContainText(
          "as of 24 Dec 2026.",
          {
            timeout: 60_000,
          }
        );
        await expect(page.getByLabel("As of")).toHaveValue(DATE);
        expect(curveBroker.asOfs("GetByIds")[0]).toEqual(END_OF_24_DEC);
        expect(curveBroker.asOfs("RunCurve")).toContainEqual(END_OF_24_DEC);
        expect(curveBroker.curvePrices()[0]).toEqual(
          Array(4).fill(PRICE_24_DEC)
        );
      }
      await page.close();
    });

    test("TIPS Pricer: settle on 24 Dec, see 24 Dec", async () => {
      const page = await curves.newPage();
      await page.goto(`/data/calculators?${TIPS_QUERY}`);
      // Manual Entry's fields show once the page has read its URL.
      await expect(page.getByLabel("Face Value ($)")).toHaveValue("1000", {
        timeout: 60_000,
      });
      const settlement = page.getByLabel("Settlement Date", { exact: true });

      curveBroker.reset();
      await settlement.fill(DATE);
      await page.getByRole("button", { name: "Calculate" }).click();
      await page.waitForURL(/settlementDate=2026-12-24/, { timeout: 60_000 });
      for (const pass of ["picked", "reloaded"]) {
        if (pass === "reloaded") {
          curveBroker.reset();
          await page.reload();
        }
        await expect(
          page.getByLabel("Settlement Date", { exact: true })
        ).toHaveValue(DATE, {
          timeout: 60_000,
        });
        await expect(page.locator("td.value").first()).not.toHaveText("—");
        expect(curveBroker.asOfs("RunValuation")).toEqual([END_OF_24_DEC]);
      }
      await page.close();
    });

    test("an option's page with ?asOf=2026-12-24: priced on 24 Dec", async () => {
      const page = await securities.newPage();
      const sent = securityBroker.valuationAsOfs().length;
      await page.goto(`/data/securities/${US472_OPTION.uuid}?asOf=${DATE}`);
      for (const pass of ["picked", "reloaded"]) {
        if (pass === "reloaded") await page.reload();
        const card = page.getByRole("region", {
          name: "Valuation",
          exact: true,
        });
        await expect(card.getByText(`Price date ${DATE}`)).toBeVisible({
          timeout: 60_000,
        });
        expect(securityBroker.valuationAsOfs().at(-1)).toEqual(END_OF_24_DEC);
      }
      expect(securityBroker.valuationAsOfs().length).toBe(sent + 2);
      await page.close();
    });
  });
}
