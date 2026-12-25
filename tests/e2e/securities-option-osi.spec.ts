/**
 * US-471: options in a browser, on mocks only.
 *
 * - Search (metric 1): pick OSI in the identifier type list, type
 *   `AMZN  261016C00265000` (two spaces) and search; the URL keeps both
 *   spaces and the option's page shows. At 1280 px the identifier box shows
 *   the whole symbol (no scrolling inside it); at 390 px it fills its cell.
 * - Create (metric 2): open the form from the New option link, fill it in
 *   by label, and the preview built by ledger-models' helper in the real
 *   client bundle reads `AMZN  261016C00265000`. The mock ledger refuses
 *   the option: both violations show as sent and the page stays put.
 *
 * Never the live ledger or broker (8085): this spec starts its own
 * in-process gRPC broker (fixtures/mock-security-broker.ts), whose
 * CreateOrUpdate never writes, and its own `node build/index.js` pointed at
 * it, both on free ports (never 4203).
 *
 * Needs a fresh `npm run build` (scripts/checks/e2e.sh builds first).
 */
import { test, expect, type Browser, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";
import {
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import {
  US471_OPTIONS,
  buildUs471Amzn,
  buildUs471Option,
} from "../../src/tests/fixtures/option-us471";

test.use({ storageState: { cookies: [], origins: [] } });
test.describe.configure({ mode: "serial" });

const OSI = "AMZN  261016C00265000";
const VIOLATIONS = [
  {
    field: "option_details.expiry_date",
    message: "expiry_date is required and must be a valid date",
  },
  {
    field: "option_details.multiplier",
    message: "multiplier must be 100 shares per contract: multiplier=102",
  },
];

let broker: MockSecurityBroker;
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
  broker = await startMockSecurityBroker([], {
    securities: (lm) => [
      buildUs471Amzn(lm),
      buildUs471Option(US471_OPTIONS.call, lm),
    ],
    violations: VIOLATIONS,
  });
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

/** A signed-in page at `width` px that can reach only the UI server. */
async function openPage(browser: Browser, width: number): Promise<Page> {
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
  return context.newPage();
}

/** Opens /data/securities, hydrated, with the OSI symbol typed in. */
async function typeOsi(page: Page) {
  await page.goto("/data/securities");
  await page.waitForLoadState("networkidle");
  // The type list clears the box on change, so pick the type first.
  await page.getByLabel("Identifier type").selectOption({
    label: "OSI Option Symbol",
  });
  const input = page.locator("#identifier-input");
  await input.fill(OSI);
  return input;
}

test.describe("options: search by OSI and create (US-471)", () => {
  test("OSI search keeps both spaces and opens the option; the box fits the symbol at 1280 px", async ({
    browser,
  }) => {
    const page = await openPage(browser, 1280);
    const input = await typeOsi(page);

    const fits = await input.evaluate(
      (el: HTMLInputElement) => el.scrollWidth <= el.clientWidth
    );
    expect(fits, "the OSI symbol overflows the identifier box").toBe(true);

    await page.getByRole("button", { name: "Fetch Securities" }).click();
    await page.waitForURL((url) => url.searchParams.get("identifier") === OSI);
    const url = new URL(page.url());
    expect(url.searchParams.get("identifierType")).toBe("OSI");
    expect(url.searchParams.get("identifier")).toBe(OSI);

    const identifier = page.locator(".identifier-value");
    await expect(identifier).toBeVisible();
    expect(await identifier.textContent()).toBe(OSI);
    await expect(page.getByText("EQUITY_VANILLA").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Option", exact: true })
    ).toBeVisible();
  });

  test("at 390 px the identifier box fills its cell", async ({ browser }) => {
    const page = await openPage(browser, 390);
    const input = await typeOsi(page);
    const { inputRight, cellRight, minWidth } = await input.evaluate(
      (el: HTMLInputElement) => ({
        inputRight: el.getBoundingClientRect().right,
        cellRight: el.closest(".value-col")!.getBoundingClientRect().right,
        minWidth: getComputedStyle(el).minWidth,
      })
    );
    expect(Math.abs(inputRight - cellRight)).toBeLessThanOrEqual(1);
    expect(["0px", "auto"]).toContain(minWidth);
  });

  test("the create form previews the helper's OSI and lists the ledger's violations as sent", async ({
    browser,
  }) => {
    const page = await openPage(browser, 1280);
    await page.goto("/data/securities");
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "New option" }).click();
    await page.waitForURL("**/data/securities/new");
    await page.waitForLoadState("networkidle");

    await page.getByLabel("Underlier").fill("AMZN");
    await page.getByLabel("OSI root").fill("AMZN");
    await page.getByLabel("Expiry").fill("2026-10-16");
    await page.getByLabel("Call", { exact: true }).check();
    await page.getByLabel("Strike").fill("265");
    await page.getByLabel("Multiplier").fill("102");

    const preview = page.getByTestId("osi");
    await expect.poll(() => preview.textContent()).toBe(OSI);

    await page.getByRole("button", { name: "Create" }).click();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("(2 violations)");
    const items = await alert.locator("li").allTextContents();
    expect(items.map((t) => t.replace(/\s+/g, " ").trim())).toEqual(
      VIOLATIONS.map((v) => `${v.field}: ${v.message}`)
    );
    expect(new URL(page.url()).pathname).toBe("/data/securities/new");
    await expect(page.getByLabel("Multiplier")).toHaveValue("102");
    expect(broker.validateCalls()).toBe(1);
    expect(broker.createCalls()).toBe(0);
  });
});
