/**
 * US-507 metrics 2, 3 and 4: /free/treasury-book-yield on recorded data (the
 * mock SOMA broker's fixture trades through Transaction/Search plus a
 * local stub for the two public series, through the FREE_RATES_*
 * overrides), signed out. The file keeps US-500's name because the
 * checks also run main's list on a branch.
 *
 * Metric 2: the title, the three SOMA tabs, the three lines, the
 * headline figures, the gap sentence, the covered share, the sources
 * list and the left-out text; no coupon wording for the Fed's line and
 * no floating-rate-notes claim anywhere but the samples; the tab and
 * the /free dataset entry open the page; the Business date picker
 * reloads it with ?asOf= for that week. Metric 3: a failed feed breaks
 * only the card, at 200. Metric 4: at 1280 px and 375 px the page has
 * no sideways scroll, no two end labels, key entries, headline figures
 * or gap sentences overlap, and the low-point label — with holdings
 * and rates shaped like the real March 2022 (the SOMA low of 1.93%,
 * marketable debt at 1.61%, the funds target stepping from 0.25% to
 * 0.50%) — sits clear of every line, off the first position tried.
 * Guardrail 4: nothing here reaches the outside sites.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { Address } from "node:net";
import {
  SOMA_BOOK_YIELD_LINE_NAMES,
  SOMA_BOOK_YIELD_SOURCES,
} from "../../src/lib/free/soma";
import {
  startMockSomaBroker,
  type MockSomaBroker,
} from "./fixtures/mock-soma-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The pinned week the content and label tests open: deterministic
 * whatever day the suite runs. */
const PINNED_AS_OF = "2026-12-23";

/** The card's region name. */
const REGION = "The Fed's book yield and the Treasury's marketable rate";

/** The last Wednesday of month `m` (0-based) of year `y`, ISO. */
function lastWednesday(y: number, m: number): string {
  const last = Date.UTC(y, m + 1, 0);
  const back = (new Date(last).getUTCDay() - 3 + 7) % 7;
  return new Date(last - back * DAY_MS).toISOString().slice(0, 10);
}

/** The latest Wednesday on or before `now`, ISO. */
function latestWednesday(now: Date): string {
  const back = (now.getUTCDay() - 3 + 7) % 7;
  const day = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - back)
  );
  return day.toISOString().slice(0, 10);
}

interface RatesStub {
  baseURL: string;
  /** The decoy values for November 2026: the marketable line's last
   * point must be the Total Marketable row, not these. */
  notesNov2026: string;
  totalNov2026: string;
  close: () => Promise<void>;
}

/** The funds target's upper bound by effective date: the real steps,
 * ending at 4.25%. */
const TARGET_STEPS: [string, number][] = [
  ["2019-01-01", 2.5],
  ["2019-08-01", 2.25],
  ["2019-09-19", 2.0],
  ["2019-10-31", 1.75],
  ["2020-03-03", 1.25],
  ["2020-03-16", 0.25],
  ["2022-03-16", 0.5],
  ["2022-05-05", 1.0],
  ["2022-06-16", 1.75],
  ["2022-07-28", 2.5],
  ["2022-09-22", 3.25],
  ["2022-11-03", 4.0],
  ["2022-12-15", 4.5],
  ["2023-02-02", 4.75],
  ["2023-03-23", 5.0],
  ["2023-05-04", 5.25],
  ["2024-09-18", 5.0],
  ["2024-11-07", 4.75],
  ["2024-12-18", 4.5],
  ["2025-09-18", 4.25],
];

function targetTo(effectiveDate: string): number {
  let to = 2.5;
  for (const [from, value] of TARGET_STEPS) {
    if (effectiveDate >= from) to = value;
  }
  return to;
}

/** The Total Marketable anchors: [month, %]. */
const MARKETABLE_ANCHORS: [string, number][] = [
  ["2019-01", 2.57],
  ["2022-01", 1.56],
  ["2022-03", 1.61],
  ["2022-12", 2.36],
  ["2023-12", 3.11],
  ["2024-12", 3.28],
  ["2025-11", 3.35],
  ["2026-11", 3.63],
];

/** The Total Interest-bearing Debt decoy anchors: different at every
 * month the tests assert, so the tests can tell which row was read. */
const DECOY_TOTAL_ANCHORS: [string, number][] = [
  ["2019-01", 2.61],
  ["2022-01", 1.6],
  ["2022-03", 1.66],
  ["2022-12", 2.41],
  ["2023-12", 3.16],
  ["2024-12", 3.33],
  ["2025-11", 3.4],
  ["2026-11", 3.59],
];

/** The stub's value for month `ym`: linear between `anchors`, flat past
 * the last one. */
function anchoredAt(anchors: [string, number][], ym: string): number {
  if (ym <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i++) {
    if (ym <= anchors[i][0]) {
      const [prev, v0] = anchors[i - 1];
      const [next, v1] = anchors[i];
      const m0 = Number(prev.slice(0, 4)) * 12 + Number(prev.slice(5));
      const m1 = Number(next.slice(0, 4)) * 12 + Number(next.slice(5));
      const m = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5));
      return v0 + ((v1 - v0) * (m - m0)) / (m1 - m0);
    }
  }
  return anchors[anchors.length - 1][1];
}

/** The two public series as small generated bodies: EFFR on every
 * month-end Wednesday plus the latest week and the pinned week, with the
 * real target steps (0.25% from March 2020 to March 2022, 0.50% after);
 * Fiscal Data month-ends with a Total Marketable row shaped like the
 * real series (1.61% in March 2022, 3.63% in November 2026), a decoy
 * Total Interest-bearing Debt row, a decoy Treasury Notes row ramping
 * 3.000% to 3.450%, and a yearly Non-marketable row. With `failFiscal`
 * or `failNyfed` that series answers 500. */
async function startRatesStub({
  failFiscal = false,
  failNyfed = false,
} = {}): Promise<RatesStub> {
  const now = new Date();
  const wednesdays: string[] = [];
  const monthEnds: string[] = [];
  const cursor = new Date(Date.UTC(2019, 0, 1));
  while (cursor <= now) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    wednesdays.push(lastWednesday(y, m));
    monthEnds.push(new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10));
    cursor.setUTCMonth(m + 1);
  }
  const dates = [...new Set([...wednesdays, latestWednesday(now)])].sort();
  if (!dates.includes(PINNED_AS_OF)) dates.push(PINNED_AS_OF);
  dates.sort();
  const nyfed = {
    refRates: dates.map((effectiveDate) => {
      const targetRateTo = targetTo(effectiveDate);
      return {
        effectiveDate,
        type: "EFFR",
        targetRateFrom: +(targetRateTo - 0.25).toFixed(2),
        targetRateTo,
      };
    }),
  };
  const last = Math.max(1, monthEnds.length - 1);
  const notesAt = (i: number) => (3 + (0.45 * i) / last).toFixed(3);
  const fiscal = {
    data: monthEnds.flatMap((record_date, i) => [
      {
        record_date,
        security_type_desc: "Marketable",
        security_desc: "Total Marketable",
        avg_interest_rate_amt: anchoredAt(
          MARKETABLE_ANCHORS,
          record_date.slice(0, 7)
        ).toFixed(3),
      },
      {
        record_date,
        security_type_desc: "Interest-bearing Debt",
        security_desc: "Total Interest-bearing Debt",
        avg_interest_rate_amt: anchoredAt(
          DECOY_TOTAL_ANCHORS,
          record_date.slice(0, 7)
        ).toFixed(3),
      },
      {
        record_date,
        security_type_desc: "Marketable",
        security_desc: "Treasury Notes",
        avg_interest_rate_amt: notesAt(i),
      },
      ...(i % 12 === 0
        ? [
            {
              record_date,
              security_type_desc: "Non-marketable",
              security_desc: "Total Non-marketable",
              avg_interest_rate_amt: "3.100",
            },
          ]
        : []),
    ]),
  };
  const nov2026 = monthEnds.findIndex((d) => d === "2026-11-30");
  const notesNov2026 = notesAt(nov2026);
  const totalNov2026 = anchoredAt(DECOY_TOTAL_ANCHORS, "2026-11").toFixed(3);
  const server: Server = createServer((req, res) => {
    const url = req.url ?? "";
    if (url.includes("avg_interest_rates")) {
      if (failFiscal) {
        res.statusCode = 500;
        res.end("mock fiscal failure");
        return;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(fiscal));
      return;
    }
    if (url.includes("/effr/")) {
      if (failNyfed) {
        res.statusCode = 500;
        res.end("mock NY Fed failure");
        return;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(nyfed));
      return;
    }
    res.statusCode = 404;
    res.end("no such stub");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as Address;
  return {
    baseURL: `http://127.0.0.1:${port}`,
    notesNov2026,
    totalNov2026,
    close: () =>
      new Promise((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** True when the boxes share more than a 1 px edge. */
function overlaps(a: Box, b: Box): boolean {
  return (
    a.x + 1 < b.x + b.width &&
    b.x + 1 < a.x + a.width &&
    a.y + 1 < b.y + b.height &&
    b.y + 1 < a.y + a.height
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A localhost port with nothing listening: a broker address that fails. */
async function closedPort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolve) =>
    probe.listen(0, "127.0.0.1", () => resolve())
  );
  const { port } = probe.address() as Address;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

test.describe("US-507 /free/treasury-book-yield, mock broker", () => {
  test.describe.configure({ mode: "serial" });
  let ui: MockUiServer | undefined;
  let broker: MockSomaBroker | undefined;
  let closeBroker: (() => Promise<void>) | undefined;
  let closeStub: (() => Promise<void>) | undefined;
  let notesNov2026 = "";
  let totalNov2026 = "";

  test.beforeAll(async () => {
    // Set timeout for this hook: the UI server takes a while to boot.
    test.setTimeout(120_000);
    const stub = await startRatesStub();
    closeStub = stub.close;
    notesNov2026 = stub.notesNov2026;
    totalNov2026 = stub.totalNov2026;
    broker = await startMockSomaBroker();
    closeBroker = broker.close;
    process.env.FT_HOMEPAGE_API_KEY = "e2e-fixture-key";
    ui = await startMockUiServer(broker.address, {
      FREE_RATES_NYFED_URL: stub.baseURL,
      FREE_RATES_FISCAL_URL: stub.baseURL,
    });
  });

  test.afterAll(async () => {
    await ui?.close();
    await closeBroker?.();
    await closeStub?.();
    delete process.env.FT_HOMEPAGE_API_KEY;
  });

  /** A signed-out page on `server`: the mock context's fixture cookie cleared. */
  async function signedOutPage(
    server: MockUiServer,
    browser: Browser,
    width: number,
    height: number
  ): Promise<{ page: Page; close: () => Promise<void> }> {
    const context = await server.context(browser, {
      viewport: { width, height },
    });
    await context.clearCookies();
    const page = await context.newPage();
    return {
      page,
      close: async () => {
        await page.close();
        await context.close();
      },
    };
  }

  /** The book-yield card settled with its chart drawn, at `width` px. */
  async function openCoupon(
    server: MockUiServer,
    browser: Browser,
    width: number,
    route = `/free/treasury-book-yield?asOf=${PINNED_AS_OF}`
  ): Promise<{ page: Page; close: () => Promise<void> }> {
    const held = await signedOutPage(
      server,
      browser,
      width,
      width < 480 ? 812 : 800
    );
    await held.page.goto(route);
    const section = held.page.getByRole("region", { name: REGION });
    await expect(section.getByTestId("coupon-plot")).toBeVisible({
      timeout: 60_000,
    });
    // The drawn chart: Plotly's plot node under the card.
    await expect(section.locator(".js-plotly-plot")).toBeVisible({
      timeout: 60_000,
    });
    if (width < 480) {
      // The key renders only once the narrow spec has drawn.
      await expect(section.locator(".legend li").first()).toBeVisible({
        timeout: 30_000,
      });
    }
    return held;
  }

  /** Every trace's points by date, the traces' names in order, and their
   * hover text. */
  async function tracesOf(page: Page): Promise<{
    names: string[];
    points: Record<string, Record<string, number>>;
    hover: string[];
  }> {
    const plot = page
      .getByRole("region", { name: REGION })
      .locator(".js-plotly-plot");
    return plot.evaluate((el: any) => {
      const points: Record<string, Record<string, number>> = {};
      for (const trace of el.data as any[]) {
        const byDate: Record<string, number> = {};
        (trace.x as string[]).forEach((x, i) => {
          byDate[x] = (trace.y as number[])[i];
        });
        points[trace.name] = byDate;
      }
      return {
        names: (el.data as any[]).map((t) => t.name as string),
        points,
        hover: (el.data as any[]).map((t) => String(t.hovertemplate)),
      };
    });
  }

  /** A UI server with a failing feed: no broker, a 500 Fiscal series, or
   * a 500 NY Fed series. */
  async function startFailingStack(options: {
    brokerDown?: boolean;
    failFiscal?: boolean;
    failNyfed?: boolean;
  }): Promise<{ ui: MockUiServer; close: () => Promise<void> }> {
    const stub = await startRatesStub({
      failFiscal: options.failFiscal ?? false,
      failNyfed: options.failNyfed ?? false,
    });
    let closeMockBroker: (() => Promise<void>) | undefined;
    let brokerAddress: string;
    if (options.brokerDown) {
      brokerAddress = `127.0.0.1:${await closedPort()}`;
    } else {
      const mock = await startMockSomaBroker();
      closeMockBroker = mock.close;
      brokerAddress = mock.address;
    }
    process.env.FT_HOMEPAGE_API_KEY = "e2e-fixture-key";
    const failing = await startMockUiServer(brokerAddress, {
      FREE_RATES_NYFED_URL: stub.baseURL,
      FREE_RATES_FISCAL_URL: stub.baseURL,
    });
    return {
      ui: failing,
      close: async () => {
        await failing.close();
        await closeMockBroker?.();
        await stub.close();
      },
    };
  }

  test("metric 2: signed out, the page shows the title, tabs, three lines, headlines, gap, covered share, sources and left-out text", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { page, close } = await openCoupon(ui!, browser, 1280);
    try {
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA book yield",
        })
      ).toBeVisible();
      await expect(page.getByLabel("Business date")).toHaveValue(PINNED_AS_OF);

      const tabs = page.getByRole("navigation", { name: "SOMA pages" });
      await expect(
        tabs.getByRole("link", { name: "Holdings" })
      ).toHaveAttribute("href", "/free/soma");
      await expect(
        tabs.getByRole("link", { name: "Profit and loss" })
      ).toHaveAttribute("href", "/free/soma-pnl");
      const bookYield = tabs.getByRole("link", { name: "Book yield" });
      await expect(bookYield).toHaveAttribute(
        "href",
        "/free/treasury-book-yield"
      );
      await expect(bookYield).toHaveAttribute("aria-current", "page");

      // The page searched transactions for its line.
      expect(broker!.transactionCalls()).toBeGreaterThan(0);

      // The three lines, in the chart's order.
      const { names, points } = await tracesOf(page);
      expect(names).toEqual([
        SOMA_BOOK_YIELD_LINE_NAMES.marketable,
        SOMA_BOOK_YIELD_LINE_NAMES.effr,
        SOMA_BOOK_YIELD_LINE_NAMES.fed,
      ]);
      const fed = points[SOMA_BOOK_YIELD_LINE_NAMES.fed];
      const effr = points[SOMA_BOOK_YIELD_LINE_NAMES.effr];
      const marketable = points[SOMA_BOOK_YIELD_LINE_NAMES.marketable];
      // The fixture book yield, hand-shaped: 2.65% in January 2019, the
      // 1.93% low in March 2022, 3.34% at the pinned week.
      expect(fed["2019-01-30"]).toBeCloseTo(2.65, 2);
      expect(fed["2022-03-30"]).toBe(1.93);
      expect(fed[PINNED_AS_OF]).toBeCloseTo(3.34, 2);
      const entries = Object.entries(fed);
      const min = entries.reduce((a, b) => (b[1] < a[1] ? b : a));
      expect(min).toEqual(["2022-03-30", 1.93]);
      // The real March 2022 values on the other two lines.
      expect(effr["2022-02-23"]).toBe(0.25);
      expect(effr["2022-03-30"]).toBe(0.5);
      expect(marketable["2022-03-31"]).toBe(1.61);
      // The Total Marketable row, not the decoys, ending at November 2026.
      const marketableEntries = Object.entries(marketable);
      expect(marketableEntries[marketableEntries.length - 1]).toEqual([
        "2026-11-30",
        3.63,
      ]);
      expect(3.63).not.toBe(Number(notesNov2026));
      expect(3.63).not.toBe(Number(totalNov2026));

      const section = page.getByRole("region", { name: REGION });
      const figures = section.locator(".headline .figure");
      await expect(figures).toHaveText([
        "3.34%",
        "3.63%",
        "1.93%",
        "$1.12 trillion",
      ]);
      await expect(section).toContainText("lowest month, March 2022");
      await expect(section).toContainText(
        "Treasury marketable debt, November 2026"
      );
      await expect(section).toContainText(
        "The Fed's book yield of 3.34% is 0.29 points below the Treasury's 3.63% for November 2026."
      );
      await expect(section).toContainText("95.5% of face covered");
      await expect(section).toContainText(
        "Book yields cover 95.5% of the face counted: purchases stored at a price of 100 have no known price and are left out."
      );
      await expect(section).toContainText(
        "TIPS ($150.0 billion), floating-rate notes ($25.0 billion) " +
          "and mortgage securities are left out of both lines."
      );
      await expect(section).toContainText("Where each line comes from:");
      for (const source of SOMA_BOOK_YIELD_SOURCES) {
        const link = section.getByRole("link", { name: source.line });
        await expect(link).toHaveAttribute("href", source.href);
        expect(source.href).toMatch(/^https:\/\//);
        await expect(section).toContainText(`${source.line}: ${source.text}.`);
      }

      await expect(
        page.getByRole("heading", {
          name: "Pull the SOMA book yield from the API",
        })
      ).toBeVisible();
    } finally {
      await close();
    }
  });

  test("metric 2: no coupon wording for the Fed's line and no floating-rate-notes claim, anywhere but the samples", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { page, close } = await openCoupon(ui!, browser, 1280);
    try {
      // The visible body text outside the code section.
      const bodyText = await page.locator("body").evaluate((body) => {
        const clone = body.cloneNode(true) as HTMLElement;
        clone.querySelectorAll(".code-section").forEach((el) => el.remove());
        return (clone.textContent ?? "").replace(/\s+/g, " ");
      });
      expect(bodyText).not.toMatch(/coupon/i);
      expect(bodyText).not.toMatch(/includes floating-rate notes/i);
      // The scope sentence names what both lines leave out.
      expect(bodyText).toContain("TIPS");
      expect(bodyText).toContain("floating-rate notes");
      expect(bodyText).toContain("mortgage securities");
      expect(bodyText).toContain("left out of both lines");

      // The region, tab and chart names carry no coupon wording either.
      const section = page.getByRole("region", { name: REGION });
      await expect(section).toHaveAccessibleName(REGION);
      const tabs = page.getByRole("navigation", { name: "SOMA pages" });
      await expect(tabs.getByRole("link", { name: "Book yield" })).toHaveText(
        "Book yield"
      );
      await expect(section.getByTestId("coupon-plot")).toHaveAccessibleName(
        "The Fed's book yield and the Treasury's marketable rate, January 2019 to Dec 23, 2026: " +
          "Fed's book yield from 2.65% to 3.34%, lowest 1.93% on Mar 30, 2022; " +
          "Fed funds target, upper bound ends 4.25%; Treasury marketable debt ends 3.63%"
      );
      const { names, hover } = await tracesOf(page);
      expect(names.join(" ")).not.toMatch(/coupon/i);
      expect(hover.join(" ")).not.toMatch(/coupon/i);

      // Negative control: the samples still print each security's coupon,
      // which is the one allowed coupon wording on the page.
      await expect(page.locator(".code-section")).toContainText("coupon");
    } finally {
      await close();
    }
  });

  test("metric 2 (R8): the Book yield tab and the /free dataset entry open the page", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await signedOutPage(ui!, browser, 1280, 800);
    try {
      await page.goto("/free/soma");
      await expect(
        page.getByRole("navigation", { name: "SOMA pages" })
      ).toBeVisible();
      await page
        .getByRole("navigation", { name: "SOMA pages" })
        .getByRole("link", { name: "Book yield" })
        .click();
      await page.waitForURL("**/free/treasury-book-yield", { timeout: 60_000 });
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA book yield",
        })
      ).toBeVisible();
      await expect(
        page
          .getByRole("navigation", { name: "SOMA pages" })
          .getByRole("link", { name: "Book yield" })
      ).toHaveAttribute("aria-current", "page");

      await page.goto("/free");
      // The picker opens only once the page has hydrated.
      await page.waitForLoadState("networkidle", { timeout: 60_000 });
      const picker = page.getByRole("button", { name: /Public dataset/ });
      await picker.click();
      await expect(picker).toHaveAttribute("aria-expanded", "true");
      await page
        .getByRole("link", { name: "Federal Reserve SOMA book yield" })
        .click();
      await page.waitForURL("**/free/treasury-book-yield", { timeout: 60_000 });
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA book yield",
        })
      ).toBeVisible();
    } finally {
      await close();
    }
  });

  test("metric 2 (R7): picking a date reloads the page with ?asOf= for that week, and it survives a reload", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await openCoupon(
      ui!,
      browser,
      1280,
      "/free/treasury-book-yield"
    );
    try {
      const section = page.getByRole("region", { name: REGION });
      const picker = page.getByLabel("Business date");
      const firstWeek = await picker.inputValue();
      // The fourth headline figure: the face counted.
      const faceOf = () =>
        section.locator(".headline .figure").nth(3).textContent();
      const firstFace = await faceOf();

      // A fixed earlier week: the December 2026 trade settles between
      // it and the latest week whenever the suite runs, so the face moves.
      const week = "2026-11-11";
      expect(week).not.toBe(firstWeek);
      await picker.fill(week);
      await expect(page).toHaveURL(new RegExp(`\\?asOf=${week}$`), {
        timeout: 30_000,
      });
      await expect(picker).toHaveValue(week);
      // The week's data, not the old week's: the SOMA line ends at the
      // picked week and the headline face moves with it.
      await expect
        .poll(
          async () =>
            (
              await tracesOf(page)
            ).points[SOMA_BOOK_YIELD_LINE_NAMES.fed],
          { timeout: 60_000 }
        )
        .toHaveProperty(week);
      expect(await faceOf()).not.toBe(firstFace);

      await page.reload();
      await expect(page).toHaveURL(new RegExp(`\\?asOf=${week}$`));
      await expect(page.getByLabel("Business date")).toHaveValue(week);
      await expect(section.getByTestId("coupon-plot")).toBeVisible({
        timeout: 60_000,
      });
      const fed = (await tracesOf(page)).points[SOMA_BOOK_YIELD_LINE_NAMES.fed];
      expect(Object.keys(fed)[Object.keys(fed).length - 1]).toBe(week);
    } finally {
      await close();
    }
  });

  test("metric 3: when the trades fail the page returns 200 with its title and text; only the card shows the error", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ brokerDown: true });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        const response = await held.page.goto(
          `/free/treasury-book-yield?asOf=${PINNED_AS_OF}`
        );
        expect(response?.status()).toBe(200);
        await expect(
          held.page.getByRole("heading", {
            name: "Federal Reserve SOMA book yield",
          })
        ).toBeVisible();
        await expect(held.page.getByLabel("Business date")).toHaveValue(
          PINNED_AS_OF
        );
        const tabs = held.page.getByRole("navigation", { name: "SOMA pages" });
        await expect(
          tabs.getByRole("link", { name: "Book yield" })
        ).toHaveAttribute("aria-current", "page");
        const section = held.page.getByRole("region", { name: REGION });
        await expect(section).toContainText(
          "Unavailable for Dec 23, 2026: the Fed's book yield could not be loaded.",
          { timeout: 60_000 }
        );
        await expect(section).toContainText("Where each line comes from:");
        await expect(section.getByTestId("coupon-plot")).toHaveCount(0);
        // Only the card shows the error.
        await expect(held.page.getByText("could not be loaded")).toHaveCount(1);
        // The data endpoint is 200 too.
        const data = await held.page.request.get(
          `${stack.ui.baseURL}/free/treasury-book-yield/__data.json?asOf=${PINNED_AS_OF}`
        );
        expect(data.status()).toBe(200);
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("metric 3: /free/soma-coupon keeps ?asOf= in a 301 to the new address", async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const { page, close } = await signedOutPage(ui!, browser, 1280, 800);
    try {
      const res = await page.request.get(
        `${ui!.baseURL}/free/soma-coupon?asOf=2026-12-23`,
        { maxRedirects: 0 }
      );
      expect(res.status()).toBe(301);
      expect(res.headers()["location"]).toBe(
        "/free/treasury-book-yield?asOf=2026-12-23"
      );
    } finally {
      await close();
    }
  });

  test("metric 3: when the Fiscal series fails the Fed line still draws and only the card names the missing source", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ failFiscal: true });
    try {
      const { page, close } = await openCoupon(stack.ui, browser, 1280);
      try {
        await expect(
          page.getByRole("heading", {
            name: "Federal Reserve SOMA book yield",
          })
        ).toBeVisible();
        const { names, points } = await tracesOf(page);
        expect(names).toEqual([
          SOMA_BOOK_YIELD_LINE_NAMES.effr,
          SOMA_BOOK_YIELD_LINE_NAMES.fed,
        ]);
        expect(
          Object.keys(points[SOMA_BOOK_YIELD_LINE_NAMES.fed]).length
        ).toBeGreaterThan(0);
        const section = page.getByRole("region", { name: REGION });
        await expect(section).toContainText(
          "Treasury marketable debt not shown: the Treasury's Fiscal Data series could not be read."
        );
        await expect(page.getByText("not shown")).toHaveCount(1);
        // No government headline and no gap sentence without its month.
        await expect(section.locator(".headline .figure")).toHaveCount(3);
      } finally {
        await close();
      }
    } finally {
      await stack.close();
    }
  });

  test("metric 3: when the NY Fed series fails the Fed line still draws and only the card names the missing source", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ failNyfed: true });
    try {
      const { page, close } = await openCoupon(stack.ui, browser, 1280);
      try {
        await expect(
          page.getByRole("heading", {
            name: "Federal Reserve SOMA book yield",
          })
        ).toBeVisible();
        const { names, points } = await tracesOf(page);
        expect(names).toEqual([
          SOMA_BOOK_YIELD_LINE_NAMES.marketable,
          SOMA_BOOK_YIELD_LINE_NAMES.fed,
        ]);
        expect(
          Object.keys(points[SOMA_BOOK_YIELD_LINE_NAMES.fed]).length
        ).toBeGreaterThan(0);
        const section = page.getByRole("region", { name: REGION });
        await expect(section).toContainText(
          "Fed funds target not shown: the New York Fed's rates API could not be read."
        );
        await expect(page.getByText("not shown")).toHaveCount(1);
      } finally {
        await close();
      }
    } finally {
      await stack.close();
    }
  });

  for (const width of [1280, 375]) {
    test(`metric 4 (R12): at ${width} px the three SOMA pages have no sideways scroll and no overlapping tab labels`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      for (const route of [
        "/free/soma",
        "/free/soma-pnl",
        "/free/treasury-book-yield",
      ]) {
        const { page, close } = await signedOutPage(
          ui!,
          browser,
          width,
          width < 480 ? 812 : 800
        );
        try {
          await page.goto(route);
          const tabs = page.getByRole("navigation", { name: "SOMA pages" });
          await expect(tabs).toBeVisible({ timeout: 60_000 });
          const scroll = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          }));
          expect(
            scroll.scrollWidth,
            `${route}: no sideways scroll`
          ).toBeLessThanOrEqual(scroll.innerWidth);

          const boxes: { text: string; box: Box }[] = [];
          for (const tab of await tabs.getByRole("link").all()) {
            const box = await tab.boundingBox();
            if (!box) throw new Error(`no box for a tab on ${route}`);
            boxes.push({ text: (await tab.textContent()) ?? "tab", box });
          }
          expect(boxes.map((b) => b.text)).toEqual([
            "Holdings",
            "Profit and loss",
            "Book yield",
          ]);
          for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
              expect(
                overlaps(boxes[i].box, boxes[j].box),
                `${route}: ${boxes[i].text} overlaps ${boxes[j].text}`
              ).toBe(false);
            }
          }
        } finally {
          await close();
        }
      }
    });

    test(`metric 4: at ${width} px nothing scrolls sideways and no label, headline figure or gap sentence overlaps`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const { page, close } = await openCoupon(ui!, browser, width);
      try {
        const scroll = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scroll.scrollWidth, "no sideways scroll").toBeLessThanOrEqual(
          scroll.innerWidth
        );

        const section = page.getByRole("region", { name: REGION });
        const plot = section.getByTestId("coupon-plot");
        // The labels by their visible text, from the drawn figure.
        const texts = (await plot.evaluate((el: any) =>
          (el.layout?.annotations ?? []).map((a: any) => String(a.text))
        )) as string[];
        expect(texts.length).toBeGreaterThanOrEqual(4);
        const boxes: { text: string; box: Box }[] = [];
        for (const text of texts.filter((t) => !t.startsWith("Lowest"))) {
          const label = plot.locator("text", {
            hasText: new RegExp(`^${escapeRegExp(text)}$`),
          });
          await expect(label).toHaveCount(1, `end label ${text}`);
          const box = await label.first().boundingBox();
          if (!box) throw new Error(`no box for ${text}`);
          boxes.push({ text, box });
        }
        // The narrow key's entries, where rendered.
        for (const entry of await section.locator(".legend li").all()) {
          const box = await entry.boundingBox();
          if (!box) throw new Error("no box for a key entry");
          boxes.push({ text: (await entry.textContent()) ?? "key", box });
        }
        // The four headline figures.
        const figures = section.locator(".headline .figure");
        await expect(figures).toHaveCount(4);
        for (const figure of await figures.all()) {
          const box = await figure.boundingBox();
          if (!box) throw new Error("no box for a headline figure");
          boxes.push({ text: (await figure.textContent()) ?? "figure", box });
        }
        // The gap sentence, under the headlines.
        const gap = section.locator(".gap");
        await expect(gap).toBeVisible();
        const gapBox = await gap.boundingBox();
        if (!gapBox) throw new Error("no box for the gap sentence");
        boxes.push({ text: "gap", box: gapBox });
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            expect(
              overlaps(boxes[i].box, boxes[j].box),
              `${boxes[i].text} overlaps ${boxes[j].text}`
            ).toBe(false);
          }
        }
      } finally {
        await close();
      }
    });

    test(`metric 4 (R13): at ${width} px the low-point label sits clear of every line with the March 2022 values, off the crossed first position`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const { page, close } = await openCoupon(ui!, browser, width);
      try {
        const { points } = await tracesOf(page);
        const fed = points[SOMA_BOOK_YIELD_LINE_NAMES.fed];
        const effr = points[SOMA_BOOK_YIELD_LINE_NAMES.effr];
        const marketable = points[SOMA_BOOK_YIELD_LINE_NAMES.marketable];
        // The March 2022 book-yield values, as the placement's unit test
        // has them.
        expect(fed["2022-03-30"]).toBe(1.93);
        expect(marketable["2022-03-31"]).toBe(1.61);
        expect(effr["2022-02-23"]).toBe(0.25);
        expect(effr["2022-03-30"]).toBe(0.5);

        const section = page.getByRole("region", { name: REGION });
        const plot = section.getByTestId("coupon-plot");
        // Plotly renders the label's <br> as two lines.
        const label = plot.locator("text", { hasText: "Lowest 1.93%" });
        await expect(label).toHaveCount(1);
        const box = await label.first().boundingBox();
        if (!box) throw new Error("no box for the low-point label");
        const sectionBox = await section.boundingBox();
        if (!sectionBox) throw new Error("no box for the coupon card");
        // Inside the card.
        expect(box.x).toBeGreaterThanOrEqual(sectionBox.x - 1);
        expect(box.y).toBeGreaterThanOrEqual(sectionBox.y - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(
          sectionBox.x + sectionBox.width + 1
        );
        expect(box.y + box.height).toBeLessThanOrEqual(
          sectionBox.y + sectionBox.height + 1
        );
        // Every trace as drawn segments in page pixels (the hv step
        // through its corners), against the label's whole box and against
        // the first position tried (above-right of the low point); and
        // the date axis range against the last point.
        const verdict = (await plot.evaluate(
          (el: any, arg: { box: Box; fedName: string }) => {
            const lowBox = arg.box;
            const full = el._fullLayout;
            const rect = el.getBoundingClientRect();
            const plotLeft = rect.left + full._size.l;
            const plotTop = rect.top + full._size.t;
            const X = (ms: number) => plotLeft + full.xaxis.c2p(ms);
            const Y = (v: number) => plotTop + full.yaxis.c2p(v);
            const zoneOf = (zone: Box) => ({
              x0: zone.x - 1,
              x1: zone.x + zone.width + 1,
              y0: zone.y - 1,
              y1: zone.y + zone.height + 1,
            });
            const zone = zoneOf(lowBox);
            const inside = (
              z: ReturnType<typeof zoneOf>,
              x: number,
              y: number
            ) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;
            const cross = (
              a: number[],
              b: number[],
              c: number[],
              d: number[]
            ) => {
              const o = (p: number[], q: number[], r: number[]) =>
                (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
              return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
            };
            const hits = (
              z: ReturnType<typeof zoneOf>,
              trace: any
            ): boolean => {
              const corners = [
                [z.x0, z.y0],
                [z.x1, z.y0],
                [z.x1, z.y1],
                [z.x0, z.y1],
              ];
              const xs: string[] = trace.x;
              const ys: number[] = trace.y;
              const pts = xs.map((x, i) => [X(Date.parse(x)), Y(ys[i])]);
              for (let i = 0; i + 1 < pts.length; i++) {
                const segs =
                  trace.line?.shape === "hv"
                    ? [
                        [pts[i], [pts[i + 1][0], pts[i][1]]],
                        [[pts[i + 1][0], pts[i][1]], pts[i + 1]],
                      ]
                    : [[pts[i], pts[i + 1]]];
                for (const [a, b] of segs) {
                  if (inside(z, a[0], a[1]) || inside(z, b[0], b[1])) {
                    return true;
                  }
                  for (let k = 0; k < 4; k++) {
                    if (cross(a, b, corners[k], corners[(k + 1) % 4])) {
                      return true;
                    }
                  }
                }
              }
              return false;
            };
            const struck: string[] = [];
            const names: string[] = [];
            for (const trace of el.data as any[]) {
              names.push(trace.name);
              if (hits(zone, trace)) struck.push(trace.name);
            }
            // The first position the placement tries: above-right of the
            // low point (ax 12, ay -14), the rendered label's size.
            const fedTrace = (el.data as any[]).find(
              (t) => t.name === arg.fedName
            );
            const low = (fedTrace.y as number[])
              .map((y, i) => ({ y, x: (fedTrace.x as string[])[i] }))
              .reduce((a, b) => (b.y < a.y ? b : a));
            const first = zoneOf({
              x: X(Date.parse(low.x)) + 12,
              y: Y(low.y) - 14 - lowBox.height,
              width: lowBox.width,
              height: lowBox.height,
            });
            const firstStruck: string[] = [];
            for (const trace of el.data as any[]) {
              if (hits(first, trace)) firstStruck.push(trace.name);
            }
            const allMs = (el.data as any[]).flatMap((trace: any) =>
              (trace.x as string[]).map((x) => Date.parse(x))
            );
            const end = full.xaxis.range[1];
            const ticks = [
              ...el.querySelectorAll(
                ".yaxislayer-above text, .xaxislayer-above text"
              ),
            ].map((t: any) => {
              const r = t.getBoundingClientRect();
              return { x: r.x, y: r.y, width: r.width, height: r.height };
            });
            const placed = (el.layout?.annotations ?? []).find((a: any) =>
              String(a.text).startsWith("Lowest")
            );
            return {
              names,
              struck,
              firstStruck,
              placedAx: placed?.ax,
              placedAy: placed?.ay,
              rangeEndMs: typeof end === "string" ? Date.parse(end) : end,
              firstMs: Math.min(...allMs),
              lastMs: Math.max(...allMs),
              ticks,
            };
          },
          { box, fedName: SOMA_BOOK_YIELD_LINE_NAMES.fed }
        )) as {
          names: string[];
          struck: string[];
          firstStruck: string[];
          placedAx: number;
          placedAy: number;
          rangeEndMs: number;
          firstMs: number;
          lastMs: number;
          ticks: Box[];
        };
        expect(verdict.names).toHaveLength(3);
        expect(verdict.struck).toEqual([]);
        // The placement's check mattered: the first position tried is
        // crossed, and the label sits elsewhere.
        expect(verdict.firstStruck.length).toBeGreaterThan(0);
        expect([verdict.placedAx, verdict.placedAy]).not.toEqual([12, -14]);
        for (const tick of verdict.ticks) {
          expect(
            overlaps(box, tick),
            "low label clear of the axis labels"
          ).toBe(false);
        }
        // The date axis ends at the last point, not years past it.
        expect(verdict.rangeEndMs - verdict.lastMs).toBeLessThan(
          0.15 * (verdict.lastMs - verdict.firstMs)
        );
      } finally {
        await close();
      }
    });
  }

  test("metric 4: at 375 px the trades-failed card shows its message with no sideways scroll", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ brokerDown: true });
    try {
      const held = await signedOutPage(stack.ui, browser, 375, 812);
      try {
        const response = await held.page.goto(
          `/free/treasury-book-yield?asOf=${PINNED_AS_OF}`
        );
        expect(response?.status()).toBe(200);
        const section = held.page.getByRole("region", { name: REGION });
        await expect(section).toContainText(
          "Unavailable for Dec 23, 2026: the Fed's book yield could not be loaded.",
          { timeout: 60_000 }
        );
        const scroll = await held.page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scroll.scrollWidth, "no sideways scroll").toBeLessThanOrEqual(
          scroll.innerWidth
        );
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });
});
