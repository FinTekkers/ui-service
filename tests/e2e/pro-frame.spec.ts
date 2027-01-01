/**
 * US-522 — the Pro frame: the Free-style top bar with Pro as the current
 * section, the grouped side menu, the phone menu and the Free footer on
 * every signed-in page.
 *
 *   M1  1440px /data/portfolios: 4 groups, 12 links at their addresses,
 *       one aria-current="page" that follows the page, 208/40/32 geometry.
 *       First headings sit 32px after the menu on four pages, and the
 *       footer sits at the bottom of the window on a short page.
 *   M2  1440px signed in: Pro current to /data/portfolios, Profile to
 *       /data/profile, no "User" placeholder, Log out ends the session.
 *   M3  375px: closed Menu with aria-expanded="false", 16px sides, the
 *       open/choose/Escape journey. First headings sit 16px from the edge.
 *   M4  Signed out, /free keeps "Pro register/login"; no old bars on Pro
 *       pages at either width; the footer matches /free.
 *   M5  Computed styles from the design on portfolios, prices and
 *       calculators at both widths (plus the Manual live look).
 *
 * US-523: every side-menu page at 375x812 is no wider than the viewport
 * with its data loaded; body carries the page background with no
 * gradient on /data/positions, /data/catalog and /free; the catalog's
 * first measure description spans the card.
 *
 * The specs wait on the frame (.auth-shell, the Primary nav), never on
 * portfolio data, so a broker without data doesn't skip them. The phone
 * panel renders a second Pro-sections nav, so locators scope to the
 * visible one or to #pro-phone-menu.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  e2eStorageState,
  getE2ECredentials,
  skipUnlessE2ECredentials,
} from "./fixtures/auth";
import { valuationTestPortfolioId } from "./fixtures/business-date";

skipUnlessE2ECredentials(test);

// storageState is provided by the chromium project (auth.setup.ts dependency).

const DOCS_URL = "https://github.com/FinTekkers/ledger-models";

const GROUPS = ["Holdings", "Reference", "Rates", "Tools"];

const MENU_HREFS = [
  "/data/portfolios",
  "/data/positions",
  "/data/transactions",
  "/data/options/expired",
  "/data/securities",
  "/data/prices",
  "/data/catalog",
  "/data/treasury_curve",
  "/data/curves",
  "/data/cpi_index",
  "/data/calculators",
  DOCS_URL,
];

// The first heading on four content pages: the frame owns the side
// spacing, so each one lines up with .content-area, not inside the pages'
// old 40px of their own. US-523: the portfolios header block spans the
// content width (its h1 only spans its text).
const FIRST_CONTENT: [string, string][] = [
  ["/data/portfolios", ".content-area .pro-head"],
  ["/data/prices", ".content-area .pro-head"],
  // US-526: the expired options page uses the shared Pro header now.
  ["/data/options/expired", ".content-area .pro-head"],
  // US-524: the new-security page uses the shared Pro header now.
  ["/data/securities/new", ".content-area .pro-head"],
];

/** The desktop side menu — the phone panel's nav lives in #pro-phone-menu. */
const sideMenu = (page: Page) =>
  page.locator('.pro-frame nav[aria-label="Pro sections"]');

const primaryNav = (page: Page) =>
  page.getByRole("navigation", { name: "Primary" });

// The frame, not the data: the nav, menu and footer render from the layout
// even when the broker has nothing for the page.
async function openFrame(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator(".auth-shell")).toBeVisible({ timeout: 10_000 });
  await expect(primaryNav(page)).toBeVisible({ timeout: 10_000 });
}

// The US-417 hydration wait: server-rendered controls do nothing until the
// page hydrates. Never a fixed sleep.
async function hydrated(page: Page) {
  await page.waitForLoadState("networkidle");
}

test.describe("M1: side menu at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("4 groups, 12 links at their addresses, 208/40/32 geometry", async ({
    page,
  }) => {
    await openFrame(page, "/data/portfolios");
    const menu = sideMenu(page);
    await expect(menu).toBeVisible();

    await expect(menu.locator(".group-title")).toHaveText(GROUPS);
    const links = menu.getByRole("link");
    await expect(links).toHaveCount(12);
    await expect(
      links.evaluateAll((els) => els.map((el) => el.getAttribute("href")))
    ).resolves.toEqual(MENU_HREFS);

    const menuBox = await menu.boundingBox();
    const contentBox = await page.locator(".content-area").boundingBox();
    expect(menuBox && contentBox).toBeTruthy();
    if (!menuBox || !contentBox) return;
    expect(menuBox.width).toBeGreaterThanOrEqual(206);
    expect(menuBox.width).toBeLessThanOrEqual(210);
    expect(menuBox.x).toBeGreaterThanOrEqual(38);
    expect(menuBox.x).toBeLessThanOrEqual(42);
    const gap = contentBox.x - (menuBox.x + menuBox.width);
    expect(gap).toBeGreaterThanOrEqual(30);
    expect(gap).toBeLessThanOrEqual(34);
  });

  test("exactly one aria-current=page, on the current page only", async ({
    page,
  }) => {
    await openFrame(page, "/data/portfolios");
    await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(
      sideMenu(page).getByRole("link", { name: "Portfolios" })
    ).toHaveAttribute("aria-current", "page");
  });

  test("on /data/prices the mark moves to Prices", async ({ page }) => {
    await openFrame(page, "/data/prices");
    await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(
      sideMenu(page).getByRole("link", { name: "Prices" })
    ).toHaveAttribute("aria-current", "page");
  });

  test("first heading sits 32px after the menu", async ({ page }) => {
    for (const [path, selector] of FIRST_CONTENT) {
      await openFrame(page, path);
      const menu = sideMenu(page);
      await expect(menu).toBeVisible();
      const heading = page.locator(selector).first();
      await expect(heading).toBeVisible();
      const menuBox = await menu.boundingBox();
      const headBox = await heading.boundingBox();
      expect(menuBox && headBox, path).toBeTruthy();
      if (!menuBox || !headBox) continue;
      const gap = headBox.x - (menuBox.x + menuBox.width);
      expect(gap, `${path} gap`).toBeGreaterThanOrEqual(30);
      expect(gap, `${path} gap`).toBeLessThanOrEqual(34);
    }
  });

  test("footer sits at the bottom of the window on a short page", async ({
    page,
  }) => {
    await openFrame(page, "/data/portfolios");
    const footer = page.locator("footer.free-footer");
    await expect(footer).toBeVisible();
    const bottom = await footer.evaluate(
      (el) => el.getBoundingClientRect().bottom
    );
    const viewportHeight = await page.evaluate(() => window.innerHeight);
    expect(bottom).toBeGreaterThanOrEqual(viewportHeight - 1);
  });
});

test.describe("M2: top bar at 1440px", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("Pro is current, Profile links to /data/profile, no User text", async ({
    page,
  }) => {
    await openFrame(page, "/data/portfolios");
    const nav = primaryNav(page);
    const pro = nav.getByRole("link", { name: "Pro", exact: true });
    await expect(pro).toHaveAttribute("href", "/data/portfolios");
    await expect(pro).toHaveAttribute("aria-current", "true");
    // The e2e user has no name, so the account link reads "Profile".
    await expect(
      nav.getByRole("link", { name: "Profile", exact: true })
    ).toHaveAttribute("href", "/data/profile");
    await expect(page.locator("header.free-nav").getByText("User")).toHaveCount(
      0
    );
    await expect(page.getByText("Hi User")).toHaveCount(0);
  });

  // Its own context, so the shared storageState is not touched.
  test("Log out ends the session", async ({ browser }, testInfo) => {
    const baseURL = testInfo.project.use.baseURL!;
    const context = await browser.newContext({ baseURL });
    try {
      const state = e2eStorageState(baseURL, getE2ECredentials());
      await context.addCookies(state.cookies);
      const page = await context.newPage();
      await openFrame(page, "/data/portfolios");
      await primaryNav(page).getByRole("link", { name: "Log out" }).click();
      await expect(page).toHaveURL(/\/login/);
      const cookies = await context.cookies();
      expect(
        cookies.find((c) => c.name === "ft_api_key"),
        "ft_api_key survives logout"
      ).toBeUndefined();
      await page.goto("/data/portfolios");
      await expect(page).toHaveURL(/\/login\?redirectTo=/);
    } finally {
      await context.close();
    }
  });
});

test.describe("M3: phone menu at 375px", () => {
  test.use({ viewport: { width: 375, height: 900 } });

  test("starts closed, 16px sides, no side column", async ({ page }) => {
    await openFrame(page, "/data/portfolios");
    const button = page.getByRole("button", { name: "Menu" });
    await expect(button).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#pro-phone-menu")).toHaveCount(0);
    await expect(sideMenu(page)).toBeHidden();

    const contentBox = await page.locator(".content-area").boundingBox();
    expect(contentBox).toBeTruthy();
    if (!contentBox) return;
    expect(contentBox.x).toBeGreaterThanOrEqual(14);
    expect(contentBox.x).toBeLessThanOrEqual(18);
    const clientRight = await page.evaluate(
      () => document.documentElement.clientWidth
    );
    const right = clientRight - (contentBox.x + contentBox.width);
    expect(right).toBeGreaterThanOrEqual(14);
    expect(right).toBeLessThanOrEqual(18);
  });

  test("first heading sits 16px from the edge", async ({ page }) => {
    for (const [path, selector] of FIRST_CONTENT) {
      await openFrame(page, path);
      const heading = page.locator(selector).first();
      await expect(heading).toBeVisible();
      const box = await heading.boundingBox();
      expect(box, path).toBeTruthy();
      if (!box) continue;
      expect(box.x, `${path} left`).toBeGreaterThanOrEqual(14);
      expect(box.x, `${path} left`).toBeLessThanOrEqual(18);
      const clientWidth = await page.evaluate(
        () => document.documentElement.clientWidth
      );
      const right = clientWidth - (box.x + box.width);
      expect(right, `${path} right`).toBeGreaterThanOrEqual(14);
      expect(right, `${path} right`).toBeLessThanOrEqual(18);
    }
  });

  test("opens, chooses a page, closes on Escape", async ({ page }) => {
    await openFrame(page, "/data/portfolios");
    await hydrated(page);
    const button = page.getByRole("button", { name: "Menu" });

    await button.click();
    const closeButton = page.getByRole("button", { name: "Close" });
    await expect(closeButton).toHaveAttribute("aria-expanded", "true");
    const panel = page.locator("#pro-phone-menu");
    await expect(panel).toBeVisible();
    await expect(panel.locator(".group-title")).toHaveText(GROUPS);
    for (const name of [
      "Free data explorer",
      "AI Benchmark",
      "Contact",
      "Profile",
      "Log out",
    ]) {
      await expect(
        panel.getByRole("link", { name, exact: true }),
        name
      ).toBeVisible();
    }

    await panel.getByRole("link", { name: "Positions" }).click();
    await expect(page).toHaveURL(/\/data\/positions$/);
    await expect(panel).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );

    await page.getByRole("button", { name: "Menu" }).click();
    await expect(page.locator("#pro-phone-menu")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#pro-phone-menu")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Menu" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });
});

test.describe("M4: old bars gone, footer matches /free", () => {
  test("signed out, /free keeps Pro register/login", async ({
    browser,
  }, testInfo) => {
    const context = await browser.newContext({
      baseURL: testInfo.project.use.baseURL,
    });
    try {
      const page = await context.newPage();
      await page.goto("/free");
      const nav = primaryNav(page);
      await expect(nav).toBeVisible();
      await expect(
        nav.getByRole("link", { name: "Pro register/login" })
      ).toHaveAttribute("href", "/login");
    } finally {
      await context.close();
    }
  });

  for (const width of [1440, 375]) {
    test(`at ${width}px no old bars and the /free footer`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await openFrame(page, "/data/portfolios");
      await expect(page.locator(".navigation_bar")).toBeHidden();
      await expect(page.locator(".mobile-nav")).toBeHidden();
      await expect(
        page.getByRole("link", { name: "Look at data now" })
      ).toHaveCount(0);

      const footer = page.locator("footer.free-footer");
      await expect(footer).toBeVisible();
      const proText = (await footer.textContent()) ?? "";
      await page.goto("/free");
      const freeText =
        (await page.locator("footer.free-footer").textContent()) ?? "";
      const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
      expect(normalize(proText)).toBe(normalize(freeText));
    });
  }
});

test.describe("M5: design styles", () => {
  const rgb = {
    white: "rgb(255, 255, 255)",
    line: "rgb(221, 225, 231)",
    page: "rgb(245, 246, 248)",
    currentBg: "rgb(232, 238, 252)",
    accent: "rgb(29, 78, 216)",
  };

  for (const path of [
    "/data/portfolios",
    "/data/prices",
    "/data/calculators",
  ]) {
    test(`${path} at 1440px matches the design`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openFrame(page, path);

      const header = page.locator("header.free-nav");
      await expect(header).toHaveCSS("background-color", rgb.white);
      await expect(header).toHaveCSS("border-bottom-width", "1px");
      await expect(header).toHaveCSS("border-bottom-color", rgb.line);
      await expect(page.locator(".auth-shell")).toHaveCSS(
        "background-color",
        rgb.page
      );

      const menu = sideMenu(page);
      const current = menu.locator('[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveCSS("background-color", rgb.currentBg);
      await expect(current).toHaveCSS("color", rgb.accent);
      await expect(current).toHaveCSS("font-weight", "600");
      await expect(current).toHaveCSS("min-height", "36px");

      const title = menu.locator(".group-title").first();
      await expect(title).toHaveCSS("font-size", "12px");
      await expect(title).toHaveCSS("text-transform", "uppercase");
      const family = await title.evaluate(
        (el) => getComputedStyle(el).fontFamily
      );
      expect(family).toContain("IBM Plex Mono");

      await expect(page.locator(".pro-frame")).toHaveCSS("max-width", "1440px");
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          )
        )
        .toBe(true);
    });

    test(`${path} at 375px matches the design`, async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 900 });
      await openFrame(page, path);
      await hydrated(page);

      const header = page.locator("header.free-nav");
      await expect(header).toHaveCSS("background-color", rgb.white);
      await expect(page.locator(".auth-shell")).toHaveCSS(
        "background-color",
        rgb.page
      );
      await expect(page.locator(".pro-frame")).toHaveCSS("max-width", "1440px");

      const button = page.getByRole("button", { name: "Menu" });
      await expect(button).toHaveCSS("min-height", "44px");
      await button.click();
      const panel = page.locator("#pro-phone-menu");
      await expect(panel).toBeVisible();
      const current = panel.locator('[aria-current="page"]');
      await expect(current).toHaveCount(1);
      await expect(current).toHaveCSS("background-color", rgb.currentBg);
      await expect(current).toHaveCSS("color", rgb.accent);
      await expect(current).toHaveCSS("font-weight", "600");
      await expect(current).toHaveCSS("min-height", "44px");
      const title = panel.locator(".group-title").first();
      await expect(title).toHaveCSS("font-size", "12px");
      await expect(title).toHaveCSS("text-transform", "uppercase");
      const family = await title.evaluate(
        (el) => getComputedStyle(el).fontFamily
      );
      expect(family).toContain("IBM Plex Mono");

      await page.keyboard.press("Escape");
      await expect(panel).toHaveCount(0);
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth
          )
        )
        .toBe(true);
    });
  }
});

test.describe("US-523: every menu page fits a phone", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  // One entry per side-menu page (MENU_HREFS without the external docs
  // link): open it, wait for its data, then the page is no wider than
  // the viewport. Addresses and markers are reused from the specs named
  // in each comment. Where the seed guarantees rows the wait is a row;
  // where it doesn't it is the loaded page's own content.
  const PHONE_PAGES: [string, (page: Page) => Promise<void>][] = [
    [
      // portfolio-filter.spec.ts: the seed holds portfolios.
      "/data/portfolios",
      async (page) => {
        await openFrame(page, "/data/portfolios");
        await expect(page.locator("table tbody tr").first()).toBeVisible({
          timeout: 15_000,
        });
      },
    ],
    [
      // portfolio-positions-business-date.spec.ts: ValuationTest's
      // positions, with fields and measures so the results table loads.
      "/data/positions",
      async (page) => {
        const portfolioId = await valuationTestPortfolioId(page);
        await page.goto(
          `/data/positions?portfolioId=${portfolioId}` +
            "&fields=SECURITY_DESCRIPTION" +
            "&measures=DIRECTED_QUANTITY,MARKET_VALUE" +
            "&positionView=DEFAULT_VIEW&positionType=TRANSACTION"
        );
        await expect(
          page.locator("section.pro-card table tbody tr").first()
        ).toBeVisible({ timeout: 30_000 });
      },
    ],
    [
      // transactions-business-date.spec.ts: ValuationTest's buys.
      "/data/transactions",
      async (page) => {
        const portfolioId = await valuationTestPortfolioId(page);
        await page.goto(`/data/transactions?portfolioId=${portfolioId}`);
        await expect(page.locator("table tbody tr").first()).toBeVisible({
          timeout: 15_000,
        });
      },
    ],
    [
      // No guaranteed rows: the heading plus either the table or the
      // "No expired options are waiting." empty state.
      "/data/options/expired",
      async (page) => {
        await openFrame(page, "/data/options/expired");
        await expect(
          page.getByRole("heading", {
            name: "Expired options awaiting exercise",
          })
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          page
            .locator(
              ".content-area .pro-card table tbody tr, .content-area .empty"
            )
            .first()
        ).toBeVisible({ timeout: 15_000 });
      },
    ],
    [
      // pro-look.spec.ts metric 2: the full list (the host holds ~3.5k
      // securities); the per-issuer fan-out takes 6-15 s on a loaded
      // host (sidebar-links-after-login.spec.ts).
      "/data/securities",
      async (page) => {
        await openFrame(page, "/data/securities");
        await expect(
          page.locator(".content-area table tbody tr").first()
        ).toBeVisible({ timeout: 30_000 });
      },
    ],
    [
      // No guaranteed rows: pro-look.spec.ts's loaded-content wait —
      // the heading, then the chart, rows or the empty line.
      "/data/prices",
      async (page) => {
        await openFrame(page, "/data/prices");
        await expect(
          page.getByRole("heading", { name: /Price History/i })
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          page
            .locator(".price-chart svg.main-svg, tbody tr, .empty-msg")
            .first()
        ).toBeVisible({ timeout: 15_000 });
      },
    ],
    [
      // pro-look.spec.ts: the catalog is static data, so rows are
      // guaranteed.
      "/data/catalog",
      async (page) => {
        await openFrame(page, "/data/catalog");
        await expect(
          page.getByRole("heading", { name: "Data Catalog" })
        ).toBeVisible({ timeout: 15_000 });
        await expect(
          page.locator(".content-area table tbody tr").first()
        ).toBeVisible({ timeout: 15_000 });
      },
    ],
    [
      // curves-pages-render.spec.ts: the pinned recent day holds 8-11
      // constituent rows.
      "/data/treasury_curve",
      async (page) => {
        await openFrame(page, "/data/treasury_curve?date=2026-05-15");
        await expect(page.locator("table tbody tr").first()).toBeVisible({
          timeout: 15_000,
        });
      },
    ],
    [
      // curves-pages-render.spec.ts: the pinned address draws three
      // chart traces.
      "/data/curves",
      async (page) => {
        await openFrame(page, "/data/curves?asof=2026-05-15&term=10");
        const chart = page.locator(".curves-chart");
        await expect(chart).toBeVisible({ timeout: 15_000 });
        await expect(chart.locator("svg.main-svg").first()).toBeVisible({
          timeout: 15_000,
        });
      },
    ],
    [
      // cpi-index-page-data.spec.ts: hundreds of monthly rows.
      "/data/cpi_index",
      async (page) => {
        await openFrame(page, "/data/cpi_index");
        await expect(page.locator("table td.value-cell").first()).toBeVisible({
          timeout: 15_000,
        });
      },
    ],
    [
      // pro-look.spec.ts: no data rows — the Calculate button is the
      // loaded page's own content.
      "/data/calculators",
      async (page) => {
        await openFrame(page, "/data/calculators");
        await expect(
          page.getByRole("button", { name: "Calculate" }).first()
        ).toBeVisible({ timeout: 15_000 });
      },
    ],
  ];

  test("the map covers every menu page except the docs link", async () => {
    expect(PHONE_PAGES.map(([path]) => path).sort()).toEqual(
      MENU_HREFS.filter((href) => href !== DOCS_URL).sort()
    );
  });

  for (const [path, open] of PHONE_PAGES) {
    test(`${path} is no wider than the viewport`, async ({ page }) => {
      test.setTimeout(120_000);
      await open(page);
      await expect
        .poll(
          () =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= window.innerWidth
            ),
          { timeout: 10_000 }
        )
        .toBe(true);
    });
  }
});

test.describe("US-523: phone background and catalog stacking", () => {
  test.use({ viewport: { width: 375, height: 812 } });

  for (const path of ["/data/positions", "/data/catalog", "/free"]) {
    test(`${path} paints the page background on body, with no gradient`, async ({
      page,
    }) => {
      if (path === "/free") {
        await page.goto("/free");
        await expect(
          page.getByRole("heading", { level: 1, name: "Free data explorer" })
        ).toBeVisible({ timeout: 15_000 });
      } else {
        await openFrame(page, path);
      }
      await expect(page.locator("body")).toHaveCSS(
        "background-color",
        "rgb(245, 246, 248)"
      );
      const image = await page.evaluate(
        () => getComputedStyle(document.body).backgroundImage
      );
      expect(image).toBe("none");
    });
  }

  test("the first measure's description spans the card", async ({ page }) => {
    await openFrame(page, "/data/catalog");
    const desc = page
      .locator(".table-wrapper table tbody tr.clickable-row td:nth-child(4)")
      .first();
    await expect(desc).not.toBeEmpty({ timeout: 15_000 });
    const box = await desc.boundingBox();
    expect(box, "the description cell has a box").toBeTruthy();
    if (!box) return;
    expect(box.width).toBeGreaterThanOrEqual(280);
  });
});
