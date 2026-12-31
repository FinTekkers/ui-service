/**
 * US-203 — sidebar links go to the same page straight after login.
 *
 * Starts at /data/portfolios/ (trailing slash) with the e2e user's session,
 * and every sidebar link must then go to its fixed /data/<route> (clicks
 * are client-side). Before the fix, Portfolio went to
 * /data/portfolios/portfolios.
 *
 * US-233: no form login. A login rotates the e2e user's API key (BS-33)
 * and breaks any other run using it; the session is the provisioned key.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  e2eSessionOrSkip,
  skipUnlessE2ECredentials,
  type StorageState,
} from "./fixtures/auth";

skipUnlessE2ECredentials(test);

// The session comes from beforeAll, never the setup project's file. Traces
// and failure screenshots would record the session cookie.
test.use({
  storageState: { cookies: [], origins: [] },
  viewport: { width: 1920, height: 1080 },
  trace: "off",
  screenshot: "off",
  video: "off",
});

const MENU: [string, string][] = [
  ["Profile", "/data/profile"],
  ["Portfolio", "/data/portfolios"],
  ["Security", "/data/securities"],
  ["Transaction", "/data/transactions"],
  ["Position", "/data/positions"],
  ["Expired options", "/data/options/expired"],
  ["Calculators", "/data/calculators"],
  ["Prices", "/data/prices"],
  ["Treasuries", "/data/treasury_curve"],
  ["Curves", "/data/curves"],
  ["CPI Index", "/data/cpi_index"],
  ["Data Catalog", "/data/catalog"],
];

const menuLink = (page: Page, name: string) =>
  page
    .locator(".dashboard-sidebar .dashboard_user_menu_options")
    .getByRole("link", { name, exact: true });

const pathname = (page: Page) => new URL(page.url()).pathname;

// A client-side click changes the URL only once the target page's load
// resolves, and /data/securities' per-issuer fan-out takes 6-15 s on a
// loaded host: the default 5 s expect timeout made the journey flaky.
const NAV_TIMEOUT = { timeout: 30_000 };

let session: StorageState;

test.beforeAll(async ({ playwright }) => {
  // Skips here, naming the reason, if the key is missing or rejected —
  // rather than as a URL timeout on the /login redirect below.
  session = await e2eSessionOrSkip(
    test,
    playwright,
    test.info().project.use.baseURL!
  );
});

test("logged in at /data/portfolios/, every sidebar link goes to its fixed path", async ({
  page,
}) => {
  // 12 page loads, one of them the securities fan-out.
  test.setTimeout(120_000);
  await page.context().addCookies(session.cookies);
  await page.goto("/data/portfolios/");
  await expect(page).toHaveURL(/\/data\/portfolios\/?$/, { timeout: 15_000 });

  for (const [name, path] of MENU) {
    await menuLink(page, name).click();
    await expect
      .poll(() => pathname(page), { message: name, ...NAV_TIMEOUT })
      .toBe(path);
  }

  await page.reload();
  await menuLink(page, "Portfolio").click();
  await expect.poll(() => pathname(page), NAV_TIMEOUT).toBe("/data/portfolios");

  // The top bar's "Look at data now" was relative too: from /data/positions
  // it went to /data/data/portfolios.
  await menuLink(page, "Position").click();
  await expect.poll(() => pathname(page), NAV_TIMEOUT).toBe("/data/positions");
  await page
    .locator(".navigation_bar")
    .getByRole("link", { name: "Look at data now" })
    .click();
  await expect.poll(() => pathname(page), NAV_TIMEOUT).toBe("/data/portfolios");
});

// US-527: the removed pages show the not-found page, signed in. The session
// comes from beforeAll, like the journey above; without the cookies this
// would be a second signed-out test.
for (const route of ["/treasuries", "/treasuries2", "/treasuries3"]) {
  test(`${route} returns 404 with the not-found page when signed in`, async ({
    page,
  }) => {
    await page.context().addCookies(session.cookies);
    const response = await page.goto(route);
    expect(response?.status(), route).toBe(404);
    await expect(page, route).toHaveURL(new RegExp(`${route}$`));
    await expect(
      page.getByRole("heading", { name: "404 - Page Not Found" }),
      route
    ).toBeVisible();
    await expect(page.getByRole("table"), route).toHaveCount(0);
  });
}
