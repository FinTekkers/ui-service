/**
 * US-521: the signed-in pages match the Free section look.
 *
 * Metric 1 (5 /data/* pages): page background #f5f6f8, IBM Plex headings
 * and table text, every visible text at 4.5:1 or better — including SVG
 * chart text and the prices range buttons, after data has loaded.
 * Metric 2 (1440 px): no sideways page scroll on securities, transactions
 * and positions; a table wider than its card scrolls inside its card
 * (proven with a mock broker, never the live ledger).
 * Guardrail 2: /free, / and the menu/top bar render exactly as before,
 * including after client-side navigation from a signed-in page.
 * US-522: the menu/top bar pins moved to the new Pro frame (R7), and the
 * navigation test leaves Pro through its new brand link.
 *
 * Signed in through the config's storageState (auth.setup.ts), except the
 * logged-out fingerprint block and the mock-broker overflow case, which
 * set their own state. Needs `npm run build` for the mock case
 * (scripts/checks/e2e.sh builds first).
 */
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import { createServer } from "net";
import { portfolioIdFromRow } from "./fixtures/portfolio-row";
import {
  startMockSecurityBroker,
  type MockSecurityBroker,
} from "./fixtures/mock-security-broker";
import {
  startMockSomaBroker,
  type MockSomaBroker,
} from "./fixtures/mock-soma-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";
import { US417_SECURITIES } from "../../src/tests/fixtures/securities-us417";

test.use({ viewport: { width: 1440, height: 900 } });

// =============================================================================
// The contrast walk (metrics 1, R1 + R2)
// =============================================================================

interface WalkFailure {
  text: string;
  fg: string;
  bg: string;
  ratio: number;
  at: string;
}

interface WalkResult {
  checked: number;
  failures: WalkFailure[];
  skippedDisabled: number;
  skippedGradient: number;
}

/**
 * Every visible text node in .content-area, checked at 4.5:1 against the
 * background actually behind it. SVG text uses its computed `fill` (R1).
 * Only disabled controls and background images/gradients are skipped (R2);
 * anything else unresolvable is a failure, and 0 checked nodes fails.
 */
async function contrastWalk(page: Page): Promise<WalkResult> {
  return page.evaluate(() => {
    const failures: WalkFailure[] = [];
    let checked = 0;
    let skippedDisabled = 0;
    let skippedGradient = 0;

    function parse(
      s: string
    ): { r: number; g: number; b: number; a: number } | null {
      const t = s.trim();
      if (t === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
      const m = t.match(/^rgba?\(([^)]+)\)$/);
      if (!m) return null;
      const p = m[1].split(",").map((v) => parseFloat(v));
      if (p.length < 3 || p.some((v) => Number.isNaN(v))) return null;
      return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
    }

    function composite(
      fg: { r: number; g: number; b: number; a: number },
      bg: { r: number; g: number; b: number; a: number }
    ): { r: number; g: number; b: number; a: number } {
      const a = fg.a + bg.a * (1 - fg.a);
      if (a === 0) return { r: 255, g: 255, b: 255, a: 1 };
      return {
        r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
        g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
        b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
        a,
      };
    }

    function luminance(c: { r: number; g: number; b: number }): number {
      const [rs, gs, bs] = [c.r, c.g, c.b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * rs + 0.7152 * gs + 0.0722 * bs;
    }

    function ratio(
      a: { r: number; g: number; b: number },
      b: { r: number; g: number; b: number }
    ): number {
      const l1 = luminance(a);
      const l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }

    function describe(el: Element): string {
      const parts: string[] = [];
      let cur: Element | null = el;
      for (let i = 0; i < 3 && cur; i++) {
        const cls =
          typeof cur.className === "string" && cur.className
            ? `.${cur.className.split(" ")[0]}`
            : "";
        parts.unshift(`${cur.tagName.toLowerCase()}${cls}`);
        cur = cur.parentElement;
      }
      return parts.join(" > ");
    }

    const root = document.querySelector(".content-area");
    if (!root) {
      return {
        checked: 0,
        failures: [
          { text: "", fg: "", bg: "", ratio: 0, at: ".content-area missing" },
        ],
        skippedDisabled: 0,
        skippedGradient: 0,
      };
    }

    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Text | null;
    while ((node = walker.nextNode() as Text | null)) {
      const text = node.nodeValue ?? "";
      if (!text.trim()) continue;
      const el = node.parentElement;
      if (!el) continue;
      // Never-rendered text (tooltips, defs, embedded code): not visible.
      if (el.closest("title, desc, defs, script, style, clipPath")) continue;

      // Visibility: every ancestor up to the root must render, and some
      // ancestor-or-self must own a box (a closed <select>'s options use
      // the select's box, so the shown value is still checked).
      let cur: Element | null = el;
      let hidden = false;
      let boxEl: Element | null = null;
      while (cur && cur !== root) {
        const cs = getComputedStyle(cur);
        if (
          cs.display === "none" ||
          cs.visibility === "hidden" ||
          cs.visibility === "collapse" ||
          parseFloat(cs.opacity || "1") === 0
        ) {
          hidden = true;
          break;
        }
        if (!boxEl && (cur as HTMLElement).getClientRects?.().length > 0) {
          boxEl = cur;
        }
        cur = cur.parentElement;
      }
      if (hidden || !boxEl) continue;
      if (root.getClientRects().length === 0) continue;

      // The metric's only exemptions.
      if (
        el.closest(
          "button:disabled, input:disabled, select:disabled, textarea:disabled"
        )
      ) {
        skippedDisabled++;
        continue;
      }

      const isSvg = el instanceof SVGElement;
      const fgRaw = isSvg
        ? getComputedStyle(el).fill
        : getComputedStyle(el).color;
      const fg = parse(fgRaw);
      if (!fg || fgRaw === "none") {
        failures.push({
          text: text.trim().slice(0, 60),
          fg: fgRaw,
          bg: "?",
          ratio: 0,
          at: describe(boxEl),
        });
        continue;
      }

      // The background: layer the box's background over each ancestor's
      // going up, to the first solid one (the page, never transparent
      // here) — the accumulated inner paint stays the foreground.
      let bg = { r: 255, g: 255, b: 255, a: 0 };
      let layer: Element | null = boxEl;
      let gradient = false;
      while (layer) {
        const cs = getComputedStyle(layer);
        if (cs.backgroundImage !== "none") gradient = true;
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0) bg = composite(bg, c);
        if (c && c.a >= 1) break;
        layer = layer.parentElement;
      }
      if (gradient) {
        skippedGradient++;
        continue;
      }
      bg = composite(bg, { r: 255, g: 255, b: 255, a: 1 });
      const front = composite(fg, bg);
      const r = ratio(front, bg);
      checked++;
      if (r < 4.5) {
        failures.push({
          text: text.trim().slice(0, 60),
          fg: fgRaw,
          bg: `rgb(${Math.round(bg.r)}, ${Math.round(bg.g)}, ${Math.round(
            bg.b
          )})`,
          ratio: Math.round(r * 100) / 100,
          at: describe(boxEl),
        });
      }
    }

    return { checked, failures, skippedDisabled, skippedGradient };
  });
}

async function expectReadable(page: Page, where: string): Promise<void> {
  const walk = await contrastWalk(page);
  expect(
    walk.checked,
    `${where}: the walk checked 0 text nodes (empty page passes nothing)`
  ).toBeGreaterThan(0);
  const shown = walk.failures
    .slice(0, 10)
    .map((f) => `  ${f.ratio}:1 "${f.text}" ${f.fg} on ${f.bg} at ${f.at}`)
    .join("\n");
  expect(
    walk.failures.length,
    `${where}: ${walk.failures.length} text node(s) below 4.5:1 of ${walk.checked} checked (${walk.skippedDisabled} disabled, ${walk.skippedGradient} gradient skipped)\n${shown}`
  ).toBe(0);
}

/** A server-rendered grid is present (rows when the tenant holds data). */
async function waitForGrid(page: Page): Promise<void> {
  await expect(page.locator(".content-area table").first()).toBeVisible({
    timeout: 15_000,
  });
  const rows = page.locator(".content-area table tbody tr");
  if ((await rows.count()) > 0) {
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  }
}

async function expectProLook(page: Page, where: string): Promise<void> {
  const bg = await page
    .locator(".content-area")
    .evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(bg, `${where}: .content-area background`).toBe("rgb(245, 246, 248)");

  const families = await page.evaluate(() => {
    const root = document.querySelector(".content-area")!;
    const read = (sel: string): string[] =>
      Array.from(root.querySelectorAll(sel)).map(
        (el) => getComputedStyle(el).fontFamily
      );
    return {
      headings: read("h1, h2"),
      headers: read("th"),
      cells: Array.from(root.querySelectorAll("td"))
        .slice(0, 200)
        .map((el) => getComputedStyle(el).fontFamily),
    };
  });
  expect(
    families.headings.length,
    `${where}: expected an h1 or h2 to pin the heading font`
  ).toBeGreaterThan(0);
  for (const [kind, list] of Object.entries(families)) {
    for (const family of list) {
      expect(family, `${where}: ${kind} font`).toContain("IBM Plex");
    }
  }
}

// =============================================================================
// Metric 1: background, Plex, contrast on the 5 /data/* pages
// =============================================================================

test.describe("Pro look, metric 1", () => {
  for (const path of [
    "/data/portfolios",
    "/data/securities",
    "/data/transactions",
  ]) {
    test(`${path} uses the Free background, Plex and readable text`, async ({
      page,
    }) => {
      await page.goto(path);
      await waitForGrid(page);
      await expectProLook(page, path);
      await expectReadable(page, path);
    });
  }

  test("/data/positions uses the Free background, Plex and readable text", async ({
    page,
  }) => {
    // A grid needs scope: resolve a portfolio from the list first (the
    // positions specs' own pattern), then load its positions.
    await page.goto("/data/portfolios");
    const firstRow = page.locator("table tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 15_000 });
    const portfolioId = await portfolioIdFromRow(firstRow);
    await page.goto(
      `/data/positions?portfolioId=${portfolioId}` +
        "&fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY" +
        "&positionView=DEFAULT_VIEW&positionType=TRANSACTION"
    );
    await expect(
      page.locator("table, .empty-state, .error-banner").first()
    ).toBeVisible({ timeout: 15_000 });
    await waitForGrid(page);
    await expectProLook(page, "/data/positions");
    await expectReadable(page, "/data/positions");
  });

  test("/data/prices uses the Free background, Plex and readable text", async ({
    page,
  }) => {
    await page.goto("/data/prices");
    await expect(
      page.getByRole("heading", { name: /Price History/i })
    ).toBeVisible({ timeout: 15_000 });
    // Loaded, whichever the host holds: chart, table rows, or the empty
    // line. Rows mean a chart is coming, so wait for its SVG too — the
    // walk must include the chart text (R1).
    await expect(
      page.locator(".price-chart svg.main-svg, tbody tr, .empty-msg").first()
    ).toBeVisible({ timeout: 15_000 });
    if (
      (await page.locator(".table-wrapper tbody tr").count()) > 0 &&
      (await page.locator(".price-chart svg.main-svg").count()) === 0
    ) {
      await expect(
        page.locator(".price-chart svg.main-svg").first()
      ).toBeVisible({
        timeout: 15_000,
      });
    }
    await expectProLook(page, "/data/prices");
    await expectReadable(page, "/data/prices");
  });

  test("/data/calculators uses the Free background, Plex and readable text", async ({
    page,
  }) => {
    await page.goto("/data/calculators");
    await expect(
      page.getByRole("button", { name: "Calculate" }).first()
    ).toBeVisible({ timeout: 15_000 });
    await expectProLook(page, "/data/calculators");
    await expectReadable(page, "/data/calculators");
  });

  test("/data/catalog uses the Free background, Plex and readable text", async ({
    page,
  }) => {
    await page.goto("/data/catalog");
    await expect(
      page.getByRole("heading", { name: "Data Catalog" })
    ).toBeVisible({ timeout: 15_000 });
    await waitForGrid(page);
    await expectProLook(page, "/data/catalog");
    await expectReadable(page, "/data/catalog");
  });

  test("/preview/positions-pnl uses the Free background, Plex and readable text", async ({
    page,
  }) => {
    // Fixture data, no ledger call: the grid renders on load.
    await page.goto("/preview/positions-pnl");
    await expect(
      page.getByRole("heading", { name: /Positions with P&L/ }).first()
    ).toBeVisible({ timeout: 15_000 });
    await waitForGrid(page);
    await expectProLook(page, "/preview/positions-pnl");
    await expectReadable(page, "/preview/positions-pnl");
  });

  test("securities table headers render at 12px", async ({ page }) => {
    await page.goto("/data/securities");
    await waitForGrid(page);
    const sizes = await page
      .locator(".content-area table thead th")
      .evaluateAll((els) => els.map((el) => getComputedStyle(el).fontSize));
    expect(sizes.length).toBeGreaterThan(0);
    for (const size of sizes) {
      expect(size, "table header font size").toBe("12px");
    }
  });

  test("every prices range button stays readable, selected or not (R3)", async ({
    page,
  }) => {
    await page.goto("/data/prices");
    await expect(
      page.getByRole("heading", { name: /Price History/i })
    ).toBeVisible({ timeout: 15_000 });
    const chart = page.locator(".price-chart svg.main-svg");
    await expect(chart)
      .toBeVisible({ timeout: 30_000 })
      .catch(() => {});
    if ((await chart.count()) === 0) {
      test.skip(true, "no price history on the host, so no chart to check");
    }
    const buttons = page.locator(".price-chart .rangeselector g.button");
    const labels = await buttons.evaluateAll((els) =>
      els.map((el) => el.textContent?.trim() ?? "")
    );
    expect(labels.length).toBeGreaterThan(0);
    expect(labels).toContain("1M");
    expect(labels).toContain("All");
    // Click one by its visible text, then wait until exactly one button
    // shows the selected fill (#e8eefc, PRO_RANGE_ACTIVE) — the relayout is
    // client-side and quick.
    await buttons.filter({ hasText: /^3M$/ }).click();
    await page.waitForFunction(
      () => {
        const rects = Array.from(
          document.querySelectorAll(".price-chart .rangeselector g.button")
        );
        const fills = rects.map(
          (g) => getComputedStyle(g.querySelector("rect")!).fill
        );
        const selected = fills.filter((f) => f === "rgb(232, 238, 252)").length;
        return rects.length > 0 && selected === 1;
      },
      null,
      { timeout: 10_000 }
    );
    // Every button, selected and unselected, from the drawn fills.
    const ratios = await page.evaluate(() => {
      function parse(s: string): [number, number, number] {
        const m = s.match(/^rgba?\(([^)]+)\)$/)![1].split(",");
        return [parseFloat(m[0]), parseFloat(m[1]), parseFloat(m[2])];
      }
      function lum([r, g, b]: [number, number, number]): number {
        const f = (v: number): number => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      }
      return Array.from(
        document.querySelectorAll(".price-chart .rangeselector g.button")
      ).map((g) => {
        const rect = parse(getComputedStyle(g.querySelector("rect")!).fill);
        const ink = parse(getComputedStyle(g.querySelector("text")!).fill);
        const l1 = lum(rect);
        const l2 = lum(ink);
        const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        return {
          label: g.textContent?.trim() ?? "",
          ratio: Math.round(ratio * 100) / 100,
        };
      });
    });
    expect(ratios.length).toBeGreaterThan(0);
    for (const { label, ratio } of ratios) {
      expect(ratio, `range button "${label}" contrast`).toBeGreaterThanOrEqual(
        4.5
      );
    }
  });
});

// =============================================================================
// Metric 2: no sideways page scroll at 1440 px; in-card sideways scroll
// =============================================================================

async function expectNoSidewaysPageScroll(
  page: Page,
  where: string
): Promise<void> {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${where}: page scrolls sideways (${overflow.scrollWidth} > ${overflow.clientWidth})`
  ).toBeLessThanOrEqual(overflow.clientWidth);
}

async function expectCardScrollWrappers(page: Page): Promise<void> {
  // US-524: the redesigned lists scroll in .pro-card .scroll; pages whose
  // item has not shipped yet still use .ft-table-scroll.
  const overflows = await page
    .locator(".content-area .ft-table-scroll, .content-area .pro-card .scroll")
    .evaluateAll((els) => els.map((el) => getComputedStyle(el).overflowX));
  expect(overflows.length).toBeGreaterThan(0);
  for (const overflowX of overflows) {
    expect(overflowX).toBe("auto");
  }
}

test.describe("Pro look, metric 2", () => {
  for (const path of ["/data/securities", "/data/transactions"]) {
    test(`${path} has no sideways page scroll at 1440 px`, async ({ page }) => {
      await page.goto(path);
      await waitForGrid(page);
      await expectNoSidewaysPageScroll(page, path);
      await expectCardScrollWrappers(page);
    });
  }

  test("/data/positions has no sideways page scroll at 1440 px", async ({
    page,
  }) => {
    await page.goto("/data/portfolios");
    const firstRow = page.locator("table tbody tr").first();
    await expect(firstRow).toBeVisible({ timeout: 15_000 });
    const portfolioId = await portfolioIdFromRow(firstRow);
    await page.goto(
      `/data/positions?portfolioId=${portfolioId}` +
        "&fields=SECURITY_DESCRIPTION&measures=DIRECTED_QUANTITY" +
        "&positionView=DEFAULT_VIEW&positionType=TRANSACTION"
    );
    await expect(
      page.locator("table, .empty-state, .error-banner").first()
    ).toBeVisible({ timeout: 15_000 });
    await expectNoSidewaysPageScroll(page, "/data/positions");
    if ((await page.locator(".content-area .ft-table-scroll").count()) > 0) {
      await expectCardScrollWrappers(page);
    }
  });
});

/** Weekdays from `from` to `to`, both included, as YYYY-MM-DD. */
function mockWeekdays(from: string, to: string): string[] {
  const out: string[] = [];
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    const day = new Date(t).getUTCDay();
    if (day !== 0 && day !== 6)
      out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

test.describe("Pro look, metric 2 over a mock broker (R4)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.describe.configure({ mode: "serial" });

  let broker: MockSecurityBroker;
  let server: ChildProcess;
  let serverLog = "";
  let mockBaseURL = "";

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
    // R3 shares this server: AAPL closes so /data/prices always draws a
    // chart with range buttons, whatever the host holds.
    const aapl = US417_SECURITIES.equity.uuid;
    const dates = mockWeekdays("2020-01-02", "2026-12-21");
    broker = await startMockSecurityBroker(Object.values(US417_SECURITIES), {
      priceSeries: {
        [aapl]: dates.map((date, i) => ({
          date,
          value: (70 + i * 0.1).toFixed(4),
        })),
      },
    });
    const port = await freePort();
    mockBaseURL = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, ["build/index.js"], {
      env: {
        ...process.env,
        PORT: String(port),
        HOST: "127.0.0.1",
        ORIGIN: mockBaseURL,
        BROKER_HOST: broker.address,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout?.on("data", (d) => (serverLog += d));
    server.stderr?.on("data", (d) => (serverLog += d));
    const deadline = Date.now() + 90_000;
    for (;;) {
      if (server.exitCode !== null) {
        throw new Error(`UI server exited before it was ready:\n${serverLog}`);
      }
      try {
        if ((await fetch(`${mockBaseURL}/login`)).ok) break;
      } catch {
        /* not listening yet */
      }
      if (Date.now() > deadline) {
        throw new Error(`UI server not ready at ${mockBaseURL}:\n${serverLog}`);
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  });

  test.afterAll(async () => {
    server?.kill();
    await broker?.close();
  });

  async function mockContext(browser: Browser): Promise<BrowserContext> {
    const context = await browser.newContext({ baseURL: mockBaseURL });
    await context.addCookies([
      { name: "ft_api_key", value: "e2e-fixture", url: mockBaseURL },
    ]);
    const origin = new URL(mockBaseURL).origin;
    await context.route(
      (url) => url.origin !== origin,
      (route) => route.abort()
    );
    return context;
  }

  test("a table wider than its card scrolls inside the card, not the page", async ({
    browser,
  }) => {
    const context = await mockContext(browser);
    const page = await context.newPage();
    try {
      // US-524: the redesigned 6-column grid (860 px at its narrowest)
      // fits its card at 1440 px, so the overflow case runs at 375 px,
      // where it must scroll inside the card.
      await page.setViewportSize({ width: 375, height: 900 });
      await page.goto("/data/securities");
      await expect(
        page.getByRole("link", { name: US417_SECURITIES.bond.identifier })
      ).toBeVisible({ timeout: 30_000 });

      const wrapper = page.locator(".content-area .pro-card .scroll").first();
      await expect(wrapper).toBeVisible();
      await expectCardScrollWrappers(page);

      // A table that REALLY overflows: this fails first when it fits.
      const sizes = await wrapper.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(
        sizes.scrollWidth,
        `the card table must overflow (${sizes.scrollWidth} <= ${sizes.clientWidth} proves nothing)`
      ).toBeGreaterThan(sizes.clientWidth);

      // Scroll it fully: the last header comes into the card's view and
      // the page itself never moves sideways.
      await wrapper.evaluate((el) => {
        el.scrollLeft = el.scrollWidth;
      });
      const after = await page.evaluate(() => {
        const wrap = document.querySelector(
          ".content-area .pro-card .scroll"
        ) as HTMLElement;
        const last = wrap.querySelector("thead th:last-child") as HTMLElement;
        const wrapRect = wrap.getBoundingClientRect();
        const lastRect = last.getBoundingClientRect();
        return {
          scrolled: wrap.scrollLeft,
          lastRight: lastRect.right,
          wrapRight: wrapRect.right,
          pageX: window.scrollX,
          pageOverflow:
            document.documentElement.scrollWidth -
            document.documentElement.clientWidth,
        };
      });
      expect(after.scrolled).toBeGreaterThan(0);
      expect(
        after.lastRight,
        "the last header is in the card's view after scrolling fully"
      ).toBeLessThanOrEqual(after.wrapRight + 2);
      expect(after.pageX, "the page never scrolls sideways").toBe(0);
      expect(after.pageOverflow).toBeLessThanOrEqual(0);
    } finally {
      await context.close();
    }
  });

  test("every prices range button stays readable over the mock broker (R3)", async ({
    browser,
  }) => {
    const context = await mockContext(browser);
    const page = await context.newPage();
    try {
      // No skip: the mock always serves AAPL closes, so the chart draws.
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto("/data/prices?type=ticker&id=AAPL");
      await expect(
        page.getByRole("heading", { name: /Price History/i })
      ).toBeVisible({ timeout: 15_000 });
      const chart = page.locator(".price-chart svg.main-svg").first();
      await expect(chart).toBeVisible({ timeout: 30_000 });
      const buttons = page.locator(".price-chart .rangeselector g.button");
      const labels = await buttons.evaluateAll((els) =>
        els.map((el) => el.textContent?.trim() ?? "")
      );
      expect(labels.length).toBeGreaterThan(0);
      expect(labels).toContain("1M");
      expect(labels).toContain("All");
      await buttons.filter({ hasText: /^3M$/ }).click();
      await page.waitForFunction(
        () => {
          const rects = Array.from(
            document.querySelectorAll(".price-chart .rangeselector g.button")
          );
          const fills = rects.map(
            (g) => getComputedStyle(g.querySelector("rect")!).fill
          );
          const selected = fills.filter(
            (f) => f === "rgb(232, 238, 252)"
          ).length;
          return rects.length > 0 && selected === 1;
        },
        null,
        { timeout: 10_000 }
      );
      const ratios = await page.evaluate(() => {
        function parse(s: string): [number, number, number] {
          const m = s.match(/^rgba?\(([^)]+)\)$/)![1].split(",");
          return [parseFloat(m[0]), parseFloat(m[1]), parseFloat(m[2])];
        }
        function lum([r, g, b]: [number, number, number]): number {
          const f = (v: number): number => {
            const s = v / 255;
            return s <= 0.03928
              ? s / 12.92
              : Math.pow((s + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
        }
        return Array.from(
          document.querySelectorAll(".price-chart .rangeselector g.button")
        ).map((g) => {
          const rect = parse(getComputedStyle(g.querySelector("rect")!).fill);
          const ink = parse(getComputedStyle(g.querySelector("text")!).fill);
          const l1 = lum(rect);
          const l2 = lum(ink);
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          return {
            label: g.textContent?.trim() ?? "",
            ratio: Math.round(ratio * 100) / 100,
          };
        });
      });
      expect(ratios.length).toBeGreaterThan(0);
      for (const { label, ratio } of ratios) {
        expect(
          ratio,
          `range button "${label}" contrast`
        ).toBeGreaterThanOrEqual(4.5);
      }
    } finally {
      await context.close();
    }
  });
});

// =============================================================================
// Guardrail 2: /free, / and the shell render exactly as before (R6 + R7)
//
// The pins below are origin/main's computed values, read from the sources
// US-521 leaves alone (PublicShell, FreeHeader, SomaSnapshot, Hero,
// ft-form.css's declarations, charts.ts's paper): the diff only adds token
// selectors and identical font links around them.
// =============================================================================

async function computed(
  page: Page,
  selector: string,
  prop: string
): Promise<string> {
  return page
    .locator(selector)
    .first()
    .evaluate((el, p) => getComputedStyle(el)[p as never] as string, prop);
}

test.describe("Pro look, guardrail 2 (R6)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("/free keeps its shell, heading and dark snapshot card", async ({
    page,
  }) => {
    await page.goto("/free");
    await expect(
      page.getByRole("heading", { level: 1, name: "Free data explorer" })
    ).toBeVisible({ timeout: 15_000 });
    expect(await computed(page, ".ft-free", "backgroundColor")).toBe(
      "rgb(245, 246, 248)"
    );
    expect(await computed(page, ".ft-free", "color")).toBe("rgb(13, 27, 42)");
    const h1 = page.locator(".ft-free h1").first();
    await expect(h1).toBeVisible();
    expect(await computed(page, ".ft-free h1", "color")).toBe(
      "rgb(13, 27, 42)"
    );
    expect(await computed(page, ".ft-free h1", "fontFamily")).toContain(
      "IBM Plex Sans"
    );
    expect(await computed(page, ".ft-free .snapshot", "backgroundColor")).toBe(
      "rgb(13, 27, 42)"
    );
  });

  test("/free keeps its snapshot table and chart look (needs data)", async ({
    page,
  }) => {
    await page.goto("/free");
    await expect(
      page.getByRole("heading", { level: 1, name: "Free data explorer" })
    ).toBeVisible({ timeout: 15_000 });
    // The table and chart only render with ledger data; without it this
    // pin has nothing to read (free-pages.spec.ts tolerates that too).
    const gated = await page
      .locator(".snapshot tbody td")
      .first()
      .waitFor({ state: "attached", timeout: 30_000 })
      .then(
        () => true,
        () => false
      );
    if (!gated) {
      test.skip(true, "no SOMA data on the host, so no table or chart");
    }
    expect(await computed(page, ".snapshot thead th", "color")).toBe(
      "rgb(154, 166, 184)"
    );
    expect(await computed(page, ".snapshot thead th", "fontFamily")).toContain(
      "IBM Plex Mono"
    );
    expect(
      await computed(
        page,
        ".snapshot tbody tr:not(.total-row) td:first-child",
        "color"
      )
    ).toBe("rgb(230, 234, 240)");
    const chart = page.locator(".ft-free svg.main-svg").first();
    await expect(chart).toBeVisible({ timeout: 30_000 });
    expect(
      await computed(page, ".ft-free svg.main-svg", "backgroundColor")
    ).toBe("rgb(255, 255, 255)");
  });

  test("/free/request keeps its input look", async ({ page }) => {
    await page.goto("/free/request");
    const input = page.locator(".ft-form input[type='text']").first();
    await expect(input).toBeVisible({ timeout: 15_000 });
    expect(
      await computed(page, ".ft-form input[type='text']", "backgroundColor")
    ).toBe("rgb(255, 255, 255)");
    expect(
      await computed(page, ".ft-form input[type='text']", "borderTopColor")
    ).toBe("rgb(201, 207, 216)");
    expect(await computed(page, ".ft-form input[type='text']", "color")).toBe(
      "rgb(13, 27, 42)"
    );
  });

  test("/ keeps its shell and hero heading", async ({ page }) => {
    await page.goto("/");
    const h1 = page.getByRole("heading", {
      level: 1,
      name: "The plumbing behind your fintech product.",
    });
    await expect(h1).toBeVisible({ timeout: 15_000 });
    expect(await computed(page, ".ft-home", "backgroundColor")).toBe(
      "rgb(245, 246, 248)"
    );
    expect(await computed(page, ".ft-home h1", "color")).toBe(
      "rgb(13, 27, 42)"
    );
    expect(await computed(page, ".ft-home h1", "fontFamily")).toContain(
      "IBM Plex Sans"
    );
  });
});

test.describe("Pro look, guardrail 2 /free pins over a mock broker (R6)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test.describe.configure({ mode: "serial" });

  let broker: MockSomaBroker;
  let ui: MockUiServer;

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    broker = await startMockSomaBroker();
    // /free reads the homepage key, never the e2e key.
    process.env.FT_HOMEPAGE_API_KEY = "e2e-fixture-key";
    ui = await startMockUiServer(broker.address);
  });

  test.afterAll(async () => {
    ui?.close();
    await broker?.close();
    delete process.env.FT_HOMEPAGE_API_KEY;
  });

  test("/free snapshot table and chart pins hold on recorded SOMA data", async ({
    browser,
  }) => {
    const context = await ui.context(browser);
    const page = await context.newPage();
    try {
      // No skip: the mock always serves the snapshot table and charts.
      await page.goto("/free");
      await expect(
        page.getByRole("heading", { level: 1, name: "Free data explorer" })
      ).toBeVisible({ timeout: 15_000 });
      await expect(page.locator(".snapshot tbody td").first()).toBeVisible({
        timeout: 30_000,
      });
      expect(await computed(page, ".snapshot thead th", "color")).toBe(
        "rgb(154, 166, 184)"
      );
      expect(
        await computed(page, ".snapshot thead th", "fontFamily")
      ).toContain("IBM Plex Mono");
      expect(
        await computed(
          page,
          ".snapshot tbody tr:not(.total-row) td:first-child",
          "color"
        )
      ).toBe("rgb(230, 234, 240)");
      const chart = page.locator(".ft-free svg.main-svg").first();
      await expect(chart).toBeVisible({ timeout: 30_000 });
      expect(
        await computed(page, ".ft-free svg.main-svg", "backgroundColor")
      ).toBe("rgb(255, 255, 255)");
    } finally {
      await context.close();
    }
  });
});

test.describe("Pro look, guardrail 2 after client-side navigation (R6)", () => {
  test("/free still matches after moving there from /data/prices in-app", async ({
    page,
    baseURL,
  }) => {
    // A click before hydration is a full page load, not client-side
    // navigation, so wait for "networkidle". Abort third-party requests
    // (gtag, fonts) first: a stalled one can hold "networkidle" off past
    // the timeout (tests/e2e/home-links.spec.ts does the same).
    const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
    await page.route(
      (url) => url.origin !== origin,
      (route) => route.abort()
    );
    await page.goto("/data/prices");
    await expect(page.locator(".auth-shell")).toBeVisible({
      timeout: 15_000,
    });
    await page.waitForLoadState("networkidle");
    // A marker that survives only without a reload: proves every step
    // below is client-side, when the Pro sheets stay loaded.
    await page.evaluate(() => {
      (window as unknown as { __us521: number }).__us521 = 1;
    });
    async function expectNoReload(step: string): Promise<void> {
      expect(
        await page.evaluate(
          () => (window as unknown as { __us521?: number }).__us521
        ),
        `${step} (else the leak check proves nothing)`
      ).toBe(1);
    }
    // In-app links only: page.goto always reloads, which would unload the
    // Pro sheets and prove nothing. US-522: the old logo bar hides on Pro
    // pages, so the Pro top bar's brand goes home, FreeNav goes on to /free.
    await page.locator('header.free-nav a.brand[href="/"]').click();
    await expect(page).toHaveURL(/\/$/);
    await expectNoReload("clicking home must not reload");
    await page
      .locator(".free-nav")
      .getByRole("link", { name: "Free data explorer" })
      .click();
    await expect(page).toHaveURL(/\/free$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Free data explorer" })
    ).toBeVisible({ timeout: 15_000 });
    await expectNoReload("clicking to /free must not reload");
    // And going back stays client-side too, then forward to /free again.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expectNoReload("going back must not reload");
    await page.goForward();
    await expect(page).toHaveURL(/\/free$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Free data explorer" })
    ).toBeVisible({ timeout: 15_000 });
    await expectNoReload("going forward must not reload");
    expect(await computed(page, ".ft-free", "backgroundColor")).toBe(
      "rgb(245, 246, 248)"
    );
    expect(await computed(page, ".ft-free", "color")).toBe("rgb(13, 27, 42)");
    expect(await computed(page, ".ft-free h1", "color")).toBe(
      "rgb(13, 27, 42)"
    );
    expect(await computed(page, ".ft-free h1", "fontFamily")).toContain(
      "IBM Plex Sans"
    );
    expect(await computed(page, ".ft-free .snapshot", "backgroundColor")).toBe(
      "rgb(13, 27, 42)"
    );
  });
});

test.describe("Pro look, guardrail 2 shell surfaces (R7)", () => {
  // US-522 (item 2): the old teal top bar and sidebar are gone from
  // signed-in pages — the bar hides, the sidebar isn't rendered — and the
  // Free-style header and grouped menu take their place.
  test("the old bar hides and the new header and menu carry the frame", async ({
    page,
  }) => {
    await page.goto("/data/portfolios");
    await expect(page.locator(".auth-shell")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator(".navigation_bar")).toBeHidden();
    await expect(page.locator(".dashboard-sidebar")).toHaveCount(0);
    expect(await computed(page, "header.free-nav", "backgroundColor")).toBe(
      "rgb(255, 255, 255)"
    );
    expect(
      await computed(
        page,
        'nav[aria-label="Pro sections"] [aria-current="page"]',
        "backgroundColor"
      )
    ).toBe("rgb(232, 238, 252)");
  });
});
