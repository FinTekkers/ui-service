/**
 * US-505 metrics 2 and 4: /free/soma-coupon on recorded data (the mock
 * SOMA broker's seven-type fixture trades plus a local stub for the two
 * public series, through the FREE_RATES_* overrides), signed out.
 *
 * Metric 2: the title, the three SOMA tabs, the three lines, the headline
 * figures, the sources list and the left-out text; the tab and the /free
 * dataset entry open the page; the Business date picker reloads it with
 * ?asOf= for that week. Metric 4: at 1280 px and 375 px the page has no
 * sideways scroll, no two end labels, key entries or headline figures
 * overlap, and the low-point label — with holdings and rates shaped like
 * the real March 2022 (the SOMA low of 1.93%, government debt at 1.61%,
 * the funds target stepping from 0.25% to 0.50%) — sits clear of every
 * line, off the first position tried. Guardrail 4: nothing here reaches
 * the outside sites.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { Address } from "node:net";
import {
  SOMA_COUPON_LINE_NAMES,
  SOMA_COUPON_SCOPE,
  SOMA_COUPON_SOURCES,
} from "../../src/lib/free/soma";
import { startMockSomaBroker } from "./fixtures/mock-soma-broker";
import {
  startMockUiServer,
  type MockUiServer,
} from "./fixtures/mock-ui-server";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The pinned week the content and label tests open: deterministic
 * whatever day the suite runs. */
const PINNED_AS_OF = "2026-12-23";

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
  /** The decoy Notes value for November 2026: the govDebt line's last
   * point must be the Total row, not this. */
  notesNov2026: string;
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

/** The owner's real Total Interest-bearing Debt anchors: [month, %]. */
const TOTAL_ANCHORS: [string, number][] = [
  ["2019-01", 2.57],
  ["2022-01", 1.56],
  ["2022-03", 1.61],
  ["2022-12", 2.36],
  ["2023-12", 3.11],
  ["2024-12", 3.28],
  ["2025-11", 3.35],
  ["2026-11", 3.63],
];

/** The stub's Total value for month `ym`: linear between the anchors,
 * flat past the last one. */
function totalAt(ym: string): number {
  if (ym <= TOTAL_ANCHORS[0][0]) return TOTAL_ANCHORS[0][1];
  for (let i = 1; i < TOTAL_ANCHORS.length; i++) {
    if (ym <= TOTAL_ANCHORS[i][0]) {
      const [prev, v0] = TOTAL_ANCHORS[i - 1];
      const [next, v1] = TOTAL_ANCHORS[i];
      const m0 = Number(prev.slice(0, 4)) * 12 + Number(prev.slice(5));
      const m1 = Number(next.slice(0, 4)) * 12 + Number(next.slice(5));
      const m = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5));
      return v0 + ((v1 - v0) * (m - m0)) / (m1 - m0);
    }
  }
  return TOTAL_ANCHORS[TOTAL_ANCHORS.length - 1][1];
}

/** The two public series as small generated bodies: EFFR on every
 * month-end Wednesday plus the latest week and the pinned week, with the
 * real target steps (0.25% from March 2020 to March 2022, 0.50% after);
 * Fiscal Data month-ends with a Total row shaped like the real series
 * (1.61% in March 2022, 3.63% in November 2026), a decoy Treasury Notes
 * row ramping 3.000% to 3.450%, and a yearly Non-marketable row. */
async function startRatesStub(): Promise<RatesStub> {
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
        security_type_desc: "Interest-bearing Debt",
        security_desc: "Total Interest-bearing Debt",
        avg_interest_rate_amt: totalAt(record_date.slice(0, 7)).toFixed(3),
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
  const notesNov2026 = notesAt(monthEnds.findIndex((d) => d === "2026-11-30"));
  const server: Server = createServer((req, res) => {
    const url = req.url ?? "";
    const body = url.includes("avg_interest_rates")
      ? fiscal
      : url.includes("/effr/")
      ? nyfed
      : null;
    if (!body) {
      res.statusCode = 404;
      res.end("no such stub");
      return;
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(body));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as Address;
  return {
    baseURL: `http://127.0.0.1:${port}`,
    notesNov2026,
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

test.describe("US-505 /free/soma-coupon, mock broker", () => {
  test.describe.configure({ mode: "serial" });
  let ui: MockUiServer | undefined;
  let closeBroker: (() => Promise<void>) | undefined;
  let closeStub: (() => Promise<void>) | undefined;
  let notesNov2026 = "";

  test.beforeAll(async () => {
    // Set timeout for this hook: the UI server takes a while to boot.
    test.setTimeout(120_000);
    const stub = await startRatesStub();
    closeStub = stub.close;
    notesNov2026 = stub.notesNov2026;
    const broker = await startMockSomaBroker();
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

  /** A signed-out page: the mock context's fixture cookie cleared. */
  async function signedOutPage(
    browser: Browser,
    width: number,
    height: number
  ): Promise<{ page: Page; close: () => Promise<void> }> {
    const context = await ui!.context(browser, {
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

  /** The coupon card settled with its chart drawn, at `width` px. */
  async function openCoupon(
    browser: Browser,
    width: number,
    route = `/free/soma-coupon?asOf=${PINNED_AS_OF}`
  ): Promise<{ page: Page; close: () => Promise<void> }> {
    const held = await signedOutPage(browser, width, width < 480 ? 812 : 800);
    await held.page.goto(route);
    const section = held.page.getByRole("region", {
      name: "What the Fed's Treasury debt pays",
    });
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

  /** Every trace's points by date, and the traces' names in order. */
  async function tracesOf(page: Page): Promise<{
    names: string[];
    points: Record<string, Record<string, number>>;
  }> {
    const plot = page
      .getByRole("region", { name: "What the Fed's Treasury debt pays" })
      .getByTestId("coupon-plot");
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
      };
    });
  }

  test("metric 2: signed out, the page shows the title, tabs, three lines, headline, sources and left-out text", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const { page, close } = await openCoupon(browser, 1280);
    try {
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA average coupon",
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
      const coupon = tabs.getByRole("link", { name: "Average coupon" });
      await expect(coupon).toHaveAttribute("href", "/free/soma-coupon");
      await expect(coupon).toHaveAttribute("aria-current", "page");

      // The three lines, in the chart's order.
      const { names, points } = await tracesOf(page);
      expect(names).toEqual([
        SOMA_COUPON_LINE_NAMES.govDebt,
        SOMA_COUPON_LINE_NAMES.effr,
        SOMA_COUPON_LINE_NAMES.fed,
      ]);
      const fed = points[SOMA_COUPON_LINE_NAMES.fed];
      const effr = points[SOMA_COUPON_LINE_NAMES.effr];
      const govDebt = points[SOMA_COUPON_LINE_NAMES.govDebt];
      // The fixture average, hand-shaped: 2.65% in January 2019, the
      // 1.93% low in March 2022, 3.33% at the pinned week.
      expect(fed["2019-01-30"]).toBeCloseTo(2.65, 2);
      expect(fed["2022-03-30"]).toBe(1.93);
      expect(fed[PINNED_AS_OF]).toBeCloseTo(3.33, 2);
      const entries = Object.entries(fed);
      const min = entries.reduce((a, b) => (b[1] < a[1] ? b : a));
      expect(min).toEqual(["2022-03-30", 1.93]);
      // The real March 2022 values on the other two lines.
      expect(effr["2022-02-23"]).toBe(0.25);
      expect(effr["2022-03-30"]).toBe(0.5);
      expect(govDebt["2022-03-31"]).toBe(1.61);
      // The Total row, not the Notes decoy, ending at November 2026.
      const govEntries = Object.entries(govDebt);
      expect(govEntries[govEntries.length - 1]).toEqual(["2026-11-30", 3.63]);
      expect(3.63).not.toBe(Number(notesNov2026));

      const section = page.getByRole("region", {
        name: "What the Fed's Treasury debt pays",
      });
      const figures = section.locator(".headline .figure");
      await expect(figures).toHaveText([
        "3.33%",
        "57",
        "1.93%",
        "$1.06 trillion",
      ]);
      await expect(section).toContainText("lowest month, March 2022");
      await expect(section).toContainText(
        "Bills ($150.0 billion) and floating-rate notes ($25.0 billion) " +
          "are left out of the SOMA line: the SOMA report gives no coupon for them."
      );
      await expect(section).toContainText(SOMA_COUPON_SCOPE);
      await expect(section).toContainText("Where each line comes from:");
      for (const source of SOMA_COUPON_SOURCES) {
        const link = section.getByRole("link", { name: source.line });
        await expect(link).toHaveAttribute("href", source.href);
        expect(source.href).toMatch(/^https:\/\//);
        await expect(section).toContainText(`${source.line}: ${source.text}.`);
      }

      await expect(
        page.getByRole("heading", {
          name: "Pull the SOMA average coupon from the API",
        })
      ).toBeVisible();
    } finally {
      await close();
    }
  });

  test("metric 2 (R8): the Average coupon tab and the /free dataset entry open the page", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await signedOutPage(browser, 1280, 800);
    try {
      await page.goto("/free/soma");
      await expect(
        page.getByRole("navigation", { name: "SOMA pages" })
      ).toBeVisible();
      await page
        .getByRole("navigation", { name: "SOMA pages" })
        .getByRole("link", { name: "Average coupon" })
        .click();
      await page.waitForURL("**/free/soma-coupon", { timeout: 60_000 });
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA average coupon",
        })
      ).toBeVisible();
      await expect(
        page
          .getByRole("navigation", { name: "SOMA pages" })
          .getByRole("link", { name: "Average coupon" })
      ).toHaveAttribute("aria-current", "page");

      await page.goto("/free");
      // The picker opens only once the page has hydrated.
      await page.waitForLoadState("networkidle", { timeout: 60_000 });
      const picker = page.getByRole("button", { name: /Public dataset/ });
      await picker.click();
      await expect(picker).toHaveAttribute("aria-expanded", "true");
      await page
        .getByRole("link", { name: "Federal Reserve SOMA average coupon" })
        .click();
      await page.waitForURL("**/free/soma-coupon", { timeout: 60_000 });
      await expect(
        page.getByRole("heading", {
          name: "Federal Reserve SOMA average coupon",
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
      browser,
      1280,
      "/free/soma-coupon"
    );
    try {
      const section = page.getByRole("region", {
        name: "What the Fed's Treasury debt pays",
      });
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
          async () => (await tracesOf(page)).points[SOMA_COUPON_LINE_NAMES.fed],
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
      const fed = (await tracesOf(page)).points[SOMA_COUPON_LINE_NAMES.fed];
      expect(Object.keys(fed)[Object.keys(fed).length - 1]).toBe(week);
    } finally {
      await close();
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
        "/free/soma-coupon",
      ]) {
        const { page, close } = await signedOutPage(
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
            "Average coupon",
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

    test(`metric 4: at ${width} px nothing scrolls sideways and no label or headline figure overlaps`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const { page, close } = await openCoupon(browser, width);
      try {
        const scroll = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scroll.scrollWidth, "no sideways scroll").toBeLessThanOrEqual(
          scroll.innerWidth
        );

        const section = page.getByRole("region", {
          name: "What the Fed's Treasury debt pays",
        });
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

    test(`metric 4 (R13): at ${width} px the low-point label sits clear of every line with the real March 2022 values, off the crossed first position`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const { page, close } = await openCoupon(browser, width);
      try {
        const { points } = await tracesOf(page);
        const fed = points[SOMA_COUPON_LINE_NAMES.fed];
        const effr = points[SOMA_COUPON_LINE_NAMES.effr];
        const govDebt = points[SOMA_COUPON_LINE_NAMES.govDebt];
        // The real March 2022, as the placement's unit test has it.
        expect(fed["2022-03-30"]).toBe(1.93);
        expect(govDebt["2022-03-31"]).toBe(1.61);
        expect(effr["2022-02-23"]).toBe(0.25);
        expect(effr["2022-03-30"]).toBe(0.5);

        const section = page.getByRole("region", {
          name: "What the Fed's Treasury debt pays",
        });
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
        const verdict = (await plot.evaluate((el: any, lowBox: Box) => {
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
          const inside = (z: ReturnType<typeof zoneOf>, x: number, y: number) =>
            x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1;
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
          const hits = (z: ReturnType<typeof zoneOf>, trace: any): boolean => {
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
            (t) => t.name === "SOMA Treasury debt"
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
        }, box)) as {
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
});
