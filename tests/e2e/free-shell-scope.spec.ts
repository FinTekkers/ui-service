/**
 * US-251: the Free data explorer shell (src/routes/free/+layout.svelte)
 * hides the app's Navbar with `body:has(.ft-free)`. Every other route keeps
 * it. US-254: /free renders the explorer shell, so it hides the Navbar too.
 * US-526: /login, /register, /investors and the not-found page render in
 * the Free shell (PublicShell) too. US-527: the removed treasuries pages
 * show the not-found page.
 * Logged out, except where noted.
 */
import { test, expect, type Page } from "@playwright/test";

test.use({ storageState: { cookies: [], origins: [] } });

async function expectShell(page: Page, where: string): Promise<void> {
  await expect(page.locator(".ft-free"), `${where}: one shell`).toHaveCount(1);
  await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible({
    timeout: 10_000,
  });
  // FreeFooter sits inside the app shell's <main>, so it is not a
  // contentinfo landmark in the browser.
  await expect(page.locator(".free-footer")).toBeVisible();
  await expect(page.locator(".navigation_bar")).toBeHidden();
}

async function expectFits(page: Page, where: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth
        ),
      { timeout: 10_000 }
    )
    .toBe(true);
}

for (const route of ["/register", "/login"]) {
  for (const width of [1440, 375]) {
    test(`${route} at ${width}px renders in the Free shell and fits the viewport`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      await expectShell(page, route);
      // One white form card with the Google button in it.
      await expect(page.locator(".ft-form .card")).toHaveCount(1);
      const google = page.getByRole("link", {
        name: "Continue with Google",
      });
      await expect(google).toBeVisible();
      await expect(google).toHaveAttribute("href", "/login/google");
      await expectFits(page, `${route} at ${width}px`);
    });
  }
}

test("/login keeps its heading, fields and account line", async ({ page }) => {
  await page.goto("/login");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign In" })
  ).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('input[name="email"]')).toBeVisible();
  await expect(page.locator('input[name="password"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign In" })).toBeVisible();
  const switchLine = page.getByText("Don't have an account?");
  await expect(switchLine).toBeVisible();
  await expect(switchLine.locator('a[href="/register"]')).toBeVisible();
});

test("/register keeps its heading, fields and account line", async ({
  page,
}) => {
  await page.goto("/register");
  await expect(
    page.getByRole("heading", { level: 1, name: "Sign Up" })
  ).toBeVisible({ timeout: 10_000 });
  for (const name of [
    "firstname",
    "lastname",
    "email",
    "password",
    "confirmpassword",
    "signupcode",
  ]) {
    await expect(page.locator(`input[name="${name}"]`)).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Sign Up" })).toBeVisible();
  const switchLine = page.getByText("Already have an account?");
  await expect(switchLine).toBeVisible();
  await expect(switchLine.locator('a[href="/login"]')).toBeVisible();
});

for (const route of ["/login", "/register"]) {
  test(`typing on ${route} before the scripts load keeps the text`, async ({
    page,
  }) => {
    // Hold every _app chunk: the SSR HTML renders but Svelte can't
    // hydrate until the scripts arrive.
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/_app/immutable/**", async (req) => {
      await gate;
      await req.continue();
    });
    // "commit": module scripts are deferred, so "load" would wait on
    // the held chunks.
    await page.goto(route, { waitUntil: "commit" });
    const email = page.locator('input[name="email"]');
    await expect(email).toBeVisible({ timeout: 10_000 });
    await email.fill("early-typed@example.com");
    release();
    await page.waitForLoadState("networkidle");
    // Hydration proof: the eye toggle only works once Svelte runs.
    // Clicks before that land on nothing, so retry until it flips.
    const password = page.locator('input[name="password"]');
    const toggle = page.getByRole("button", { name: "Show password" });
    await expect
      .poll(
        async () => {
          await toggle.click();
          return await password.getAttribute("type");
        },
        { timeout: 15_000 }
      )
      .toBe("text");
    await expect(email).toHaveValue("early-typed@example.com");
    await page.unroute("**/_app/immutable/**");
  });
}

test("one failed /login attempt with a made-up address shows the error and stays on /login", async ({
  page,
}) => {
  // Never the test account, one attempt, no retry: a login rotates the
  // shared e2e key (e2e.sh). The message comes from the broker, so the
  // test asserts it shows — without pinning its wording.
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page
    .locator('input[name="email"]')
    .fill("us526-nobody@example.invalid");
  await page.locator('input[name="password"]').fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/login/);
  const error = page.getByRole("alert");
  await expect(error).toBeVisible({ timeout: 15_000 });
  expect(((await error.textContent()) ?? "").trim().length).toBeGreaterThan(0);
  const google = page.getByRole("link", { name: "Continue with Google" });
  await expect(google).toBeVisible();
  await expect(google).toHaveAttribute("href", "/login/google");
});

// US-527: the removed pages show the not-found page, signed out.
for (const route of ["/treasuries", "/treasuries2", "/treasuries3"]) {
  test(`${route} returns 404 with the not-found page`, async ({ page }) => {
    const response = await page.goto(route);
    expect(response?.status()).toBe(404);
    await expect(
      page.getByRole("heading", { level: 1, name: "Page not found" })
    ).toBeVisible();
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
}

for (const width of [1440, 375]) {
  test(`signed out, an unknown address at ${width}px is the not-found page linking to /free`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/us-526-no-such-page");
    expect(response?.status()).toBe(404);
    await expectShell(page, "signed-out 404");
    await expect(page.getByText("This page doesn't exist.")).toBeVisible();
    const link = page.getByRole("link", {
      name: "Go to the Free data explorer",
    });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/free");
    await expectFits(page, `signed-out 404 at ${width}px`);
  });
}

for (const width of [1440, 375]) {
  test(`/investors at ${width}px renders in the Free shell and fits the viewport`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    const response = await page.goto("/investors");
    expect(response?.status()).toBe(200);
    await expectShell(page, "/investors");
    await expectFits(page, `/investors at ${width}px`);
  });
}

test("/free stays on /free in the shell, without the app Navbar", async ({
  page,
}) => {
  await page.goto("/free");
  await expect(page).toHaveURL(/\/free$/);
  await expect(page.locator(".ft-free")).toHaveCount(1);
  await expect(page.locator(".navigation_bar")).toBeHidden();
});
