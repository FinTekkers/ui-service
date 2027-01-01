/**
 * US-531: sign-in attempts and results in Google Analytics, by method.
 *
 * Browser tests replace Analytics with a recorder (see
 * ./fixtures/gtag-recorder.ts): each click and submit sends exactly one
 * event, success sends once on the first page, each failure lands on
 * /login with its fixed sentence and a working retry button, and no
 * personal data ever goes out. No test reads FT_E2E_PASSWORD; the server
 * half of success is proven in Vitest, and the wrong-password submit is a
 * read-only broker Login call.
 */
import { test, expect, type Page } from "@playwright/test";
import { e2eSessionOrSkip, type StorageState } from "./fixtures/auth";
import {
  expectNoPersonalData,
  installGtagRecorder,
  waitForGtagCalls,
  type GtagRecorder,
} from "./fixtures/gtag-recorder";

// Fresh empty session per test, never the setup project's file: traces and
// failure screenshots would record the session cookie.
test.use({
  storageState: { cookies: [], origins: [] },
  trace: "off",
  screenshot: "off",
  video: "off",
});

const GOOGLE_LINK = { name: "Continue with Google" };

// The three design sentences, word for word.
const CANCELLED_SENTENCE =
  "Google sign-in was cancelled. You can try again, or log in with your email and password.";
const EXPIRED_SENTENCE =
  "That sign-in took too long and expired. Please try again.";
const GOOGLE_ERROR_SENTENCE =
  "Google couldn't sign you in just now. Please try again in a moment.";

/** Requests to accounts.google.com this test issued (routed and aborted). */
let googleRequests: string[];

test.beforeEach(async ({ page, baseURL }) => {
  googleRequests = [];
  // Abort third-party origins (fonts, Google) so a stalled one can't hold
  // a load off; an aborted request still fires "request" below.
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  page.on("request", (request) => {
    if (request.url().includes("accounts.google.com")) {
      googleRequests.push(request.url());
    }
  });
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

test.describe("login_start", () => {
  let recorder: GtagRecorder;

  test.beforeEach(async ({ page }) => {
    recorder = await installGtagRecorder(page);
  });

  test.afterEach(() => {
    expectNoPersonalData(recorder);
  });

  test('clicking "Continue with Google" on /login records one login_start', async ({
    page,
  }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    const clicked = page.waitForRequest("**/login/google");
    await page.getByRole("link", GOOGLE_LINK).click();
    // The button still starts a sign-in: the request left the page.
    await clicked;
    expect(recorder.calls).toEqual([
      {
        event: "login_start",
        params: { method: "google", transport_type: "beacon" },
        path: "/login",
      },
    ]);
  });

  test('clicking "Continue with Google" on /register records one login_start', async ({
    page,
  }) => {
    await page.goto("/register");
    await page.waitForLoadState("networkidle");
    const clicked = page.waitForRequest("**/login/google");
    await page.getByRole("link", GOOGLE_LINK).click();
    await clicked;
    expect(recorder.calls).toEqual([
      {
        event: "login_start",
        params: { method: "google", transport_type: "beacon" },
        path: "/register",
      },
    ]);
  });

  test("submitting the login form records one login_start with password", async ({
    page,
  }) => {
    recorder.banned.push("e2e-wrong@example.invalid");
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.locator('input[name="email"]').fill("e2e-wrong@example.invalid");
    await page.locator('input[name="password"]').fill("wrong-password-1");
    await page.getByRole("button", { name: "Sign In" }).click();
    // login_start plus the wrong_details login_failed below.
    await waitForGtagCalls(page, 2);
    expect(
      recorder.calls.filter((call) => call.event === "login_start")
    ).toEqual([
      { event: "login_start", params: { method: "password" }, path: "/login" },
    ]);
  });

  test("submitting /register with an empty signupcode records nothing and calls no broker", async ({
    page,
  }) => {
    await page.goto("/register");
    await page.waitForLoadState("networkidle");
    await page.locator('input[name="firstname"]').fill("E2E");
    await page.locator('input[name="lastname"]').fill("Wrong");
    await page
      .locator('input[name="email"]')
      .fill("e2e-unused@example.invalid");
    await page.locator('input[name="password"]').fill("wrong-password-1");
    await page
      .locator('input[name="confirmpassword"]')
      .fill("wrong-password-1");
    // signupcode stays empty: server validation fails before any broker call.
    await page.getByRole("button", { name: "Sign Up" }).click();
    await expect(page.getByText("Please fix the errors below")).toBeVisible();
    expect(recorder.calls).toEqual([]);
  });
});

test.describe("signed-in success handoff", () => {
  let recorder: GtagRecorder;
  let session: StorageState;

  test.beforeAll(async ({ playwright, baseURL }) => {
    session = await e2eSessionOrSkip(
      test,
      playwright,
      baseURL ?? "http://127.0.0.1"
    );
  });

  test.beforeEach(async ({ page }) => {
    recorder = await installGtagRecorder(page);
    await page.context().addCookies(session.cookies);
  });

  test.afterEach(() => {
    expectNoPersonalData(recorder);
  });

  const proSectionsPrices = (page: Page) =>
    page
      .getByRole("navigation", { name: "Pro sections" })
      .getByRole("link", { name: "Prices", exact: true });

  test("password success records one login on /data/portfolios, then none", async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(120_000);
    // The server half (Set-Cookie) is proven in Vitest; Chromium does not
    // reliably apply Set-Cookie inside route.fulfill, so the cookie is
    // planted and only the action result is stubbed.
    await page.route(
      (url) => url.pathname === "/login" && url.searchParams.has("/login"),
      (route) =>
        route.request().method() === "POST"
          ? route.fulfill({
              // SvelteKit 1.30's action protocol: JSON with the result;
              // only `data` is devalue-encoded, and a redirect has none.
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                type: "redirect",
                status: 303,
                location: "/data/portfolios",
              }),
            })
          : route.fallback()
    );
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    // Plant after /login has loaded: planting before would let /login
    // itself consume the cookie and send the event on the wrong page.
    const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
    await page.context().addCookies([
      {
        name: "ft_auth_event",
        value: "login.password",
        domain: host,
        path: "/",
      },
    ]);
    await page
      .locator('input[name="email"]')
      .fill("e2e-stubbed@example.invalid");
    await page.locator('input[name="password"]').fill("stubbed-password-1");
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL("**/data/portfolios", { timeout: 30_000 });
    await waitForGtagCalls(page, 2);
    expect(recorder.calls.filter((call) => call.event === "login")).toEqual([
      {
        event: "login",
        params: { method: "password" },
        path: "/data/portfolios",
      },
    ]);
    // The cookie is gone: consumed, not left behind.
    expect(await page.evaluate(() => document.cookie)).not.toContain(
      "ft_auth_event"
    );

    await page.reload();
    await expect(proSectionsPrices(page)).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    expect(recorder.calls).toHaveLength(2);

    await proSectionsPrices(page).click();
    await page.waitForURL("**/data/prices", { timeout: 30_000 });
    expect(recorder.calls).toHaveLength(2);
  });

  for (const [cookie, expected] of [
    ["login.google", [["login", "google"]]],
    [
      "sign_up.google",
      [
        ["sign_up", "google"],
        ["login", "google"],
      ],
    ],
    [
      "sign_up.password",
      [
        ["sign_up", "password"],
        ["login", "password"],
      ],
    ],
  ] as const) {
    test(`planted ${cookie} sends ${expected
      .map(([event]) => event)
      .join(" then ")} once`, async ({ page, baseURL }) => {
      test.setTimeout(120_000);
      const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
      await page
        .context()
        .addCookies([
          { name: "ft_auth_event", value: cookie, domain: host, path: "/" },
        ]);
      await page.goto("/data/portfolios");
      await waitForGtagCalls(page, expected.length);
      expect(recorder.calls).toEqual(
        expected.map(([event, method]) => ({
          event,
          params: { method },
          path: "/data/portfolios",
        }))
      );

      await page.reload();
      await expect(proSectionsPrices(page)).toBeVisible({ timeout: 30_000 });
      await page.waitForLoadState("networkidle");
      expect(recorder.calls).toHaveLength(expected.length);
    });
  }
});

test.describe("Google failure landings", () => {
  let recorder: GtagRecorder;

  test.beforeEach(async ({ page }) => {
    recorder = await installGtagRecorder(page);
  });

  test.afterEach(() => {
    expectNoPersonalData(recorder);
  });

  const FAILURES = [
    {
      name: "cancelled",
      params: "error=access_denied&state=cb-state-1",
      plantCookies: true,
      reason: "cancelled",
      sentence: CANCELLED_SENTENCE,
    },
    {
      name: "expired",
      params: "code=cb-code-2&state=cb-state-2",
      plantCookies: false,
      reason: "expired",
      sentence: EXPIRED_SENTENCE,
    },
    {
      name: "google_error",
      params: "error=server_error&state=cb-state-3",
      plantCookies: true,
      reason: "google_error",
      sentence: GOOGLE_ERROR_SENTENCE,
    },
    {
      name: "expired on state mismatch",
      params: "code=cb-code-4&state=WRONG-STATE-4",
      plantCookies: true,
      reason: "expired",
      sentence: EXPIRED_SENTENCE,
    },
  ] as const;

  for (const failure of FAILURES) {
    test(`${failure.name}: sentence, one login_failed, stripped param, working retry`, async ({
      page,
      baseURL,
    }) => {
      const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
      const plantedState = `planted-state-${failure.reason}`;
      const plantedVerifier = `planted-verifier-${failure.reason}`;
      recorder.banned.push(plantedState, plantedVerifier);
      if (failure.plantCookies) {
        await page.context().addCookies([
          {
            name: "google_oauth_state",
            value: plantedState,
            domain: host,
            path: "/",
          },
          {
            name: "google_code_verifier",
            value: plantedVerifier,
            domain: host,
            path: "/",
          },
        ]);
      }
      await page.goto(`/login/google/callback?${failure.params}`);
      await expect(page.getByRole("alert")).toHaveText(failure.sentence);
      // The param is stripped from the address bar.
      expect(new URL(page.url()).searchParams.has("error")).toBe(false);
      expect(recorder.calls).toEqual([
        {
          event: "login_failed",
          params: { method: "google", reason: failure.reason },
          path: "/login",
        },
      ]);

      await page.reload();
      await expect(page.getByRole("link", GOOGLE_LINK)).toBeVisible();
      await page.waitForLoadState("networkidle");
      expect(recorder.calls).toHaveLength(1);

      // The retry button starts a fresh sign-in, not the planted one.
      const googleRequest = page.waitForRequest(/accounts\.google\.com/);
      await page.getByRole("link", GOOGLE_LINK).click();
      const state = new URL((await googleRequest).url()).searchParams.get(
        "state"
      );
      expect(state).toBeTruthy();
      expect(state).not.toBe(plantedState);
      const jar = await page.context().cookies();
      const fresh = (name: string) =>
        jar.find((cookie) => cookie.name === name)?.value;
      if (failure.plantCookies) {
        expect(fresh("google_oauth_state")).not.toBe(plantedState);
        expect(fresh("google_code_verifier")).not.toBe(plantedVerifier);
      }
      expect(fresh("google_oauth_state")).toBe(state);
      // ... and the click itself records a fresh login_start.
      expect(
        recorder.calls.filter((call) => call.event === "login_start")
      ).toEqual([
        {
          event: "login_start",
          params: { method: "google", transport_type: "beacon" },
          path: "/login",
        },
      ]);
    });
  }

  test("the failure sentence overlaps neither the email box nor the Google button at 1440 and 375px", async ({
    page,
  }) => {
    recorder.banned.push("overlap-state-1");
    const overlaps = (
      a: { x: number; y: number; width: number; height: number },
      b: { x: number; y: number; width: number; height: number }
    ) =>
      a.x < b.x + b.width &&
      b.x < a.x + a.width &&
      a.y < b.y + b.height &&
      b.y < a.y + a.height;
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(
        "/login/google/callback?error=access_denied&state=overlap-state-1"
      );
      await expect(page.getByRole("alert")).toHaveText(CANCELLED_SENTENCE);
      const alert = await page.getByRole("alert").boundingBox();
      const email = await page.locator('input[name="email"]').boundingBox();
      const google = await page.getByRole("link", GOOGLE_LINK).boundingBox();
      expect(alert, `alert box at ${width}px`).not.toBeNull();
      expect(email, `email box at ${width}px`).not.toBeNull();
      expect(google, `Google button box at ${width}px`).not.toBeNull();
      expect(
        overlaps(alert!, email!),
        `sentence overlaps the email box at ${width}px`
      ).toBe(false);
      expect(
        overlaps(alert!, google!),
        `sentence overlaps the Google button at ${width}px`
      ).toBe(false);
    }
  });

  test("a wrong password records one login_failed with wrong_details", async ({
    page,
  }) => {
    recorder.banned.push("e2e-wrong@example.invalid");
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.locator('input[name="email"]').fill("e2e-wrong@example.invalid");
    await page.locator('input[name="password"]').fill("wrong-password-1");
    await page.getByRole("button", { name: "Sign In" }).click();
    await waitForGtagCalls(page, 2);
    expect(
      recorder.calls.filter((call) => call.event === "login_failed")
    ).toEqual([
      {
        event: "login_failed",
        params: { method: "password", reason: "wrong_details" },
        path: "/login",
      },
    ]);
  });

  test("Google's error text never shows on the page", async ({ page }) => {
    await page.goto(
      "/login/google/callback?error=access_denied&error_description=EVILMARKER9&state=STATE999"
    );
    await expect(page.getByRole("alert")).toHaveText(CANCELLED_SENTENCE);
    const content = await page.content();
    expect(content).not.toContain("EVILMARKER9");
    expect(content).not.toContain("STATE999");
    expect(content).not.toContain("access_denied");
  });

  for (const probe of ["<script>x", "https://evil"]) {
    test(`/login?error=${probe} shows nothing from the URL`, async ({
      page,
    }) => {
      await page.goto(`/login?error=${encodeURIComponent(probe)}`);
      await expect(page.getByRole("link", GOOGLE_LINK)).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
      expect(await page.content()).not.toContain(probe);
      expect(recorder.calls).toEqual([]);
    });
  }
});

test.describe("Analytics blocked", () => {
  // No recorder: window.gtag stays undefined, as with Analytics blocked.

  test.beforeEach(async ({ page }) => {
    page.on("pageerror", (error) => {
      throw error;
    });
  });

  test("the wrong-password submit still shows its message", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.locator('input[name="email"]').fill("e2e-wrong@example.invalid");
    await page.locator('input[name="password"]').fill("wrong-password-1");
    const posted = page.waitForResponse(
      (response) =>
        response.url().includes("?/login") &&
        response.request().method() === "POST"
    );
    await page.getByRole("button", { name: "Sign In" }).click();
    await posted;
    // A message paragraph appears above the "Don't have an account?" line.
    // Retryable: `enhance` renders it just after the response lands.
    await expect(page.locator("form p").first()).not.toContainText(
      "Don't have an account?"
    );
    const firstParagraph = await page.locator("form p").first().innerText();
    expect(firstParagraph.trim().length).toBeGreaterThan(0);
    await expect(page.getByRole("button", { name: "Sign In" })).toBeEnabled();
  });

  test("the cancelled landing shows its sentence and the button works", async ({
    page,
    baseURL,
  }) => {
    const host = new URL(baseURL ?? "http://127.0.0.1").hostname;
    await page.context().addCookies([
      {
        name: "google_oauth_state",
        value: "planted-state-blocked",
        domain: host,
        path: "/",
      },
      {
        name: "google_code_verifier",
        value: "planted-verifier-blocked",
        domain: host,
        path: "/",
      },
    ]);
    await page.goto("/login/google/callback?error=access_denied&state=s");
    await expect(page.getByRole("alert")).toHaveText(CANCELLED_SENTENCE);
    const googleRequest = page.waitForRequest(/accounts\.google\.com/);
    await page.getByRole("link", GOOGLE_LINK).click();
    expect((await googleRequest).url()).toContain("accounts.google.com");
  });
});
