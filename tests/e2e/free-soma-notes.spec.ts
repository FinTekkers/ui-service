/**
 * US-500 metric 5: /free/soma's What the Fed's notes pay on recorded data
 * (the mock SOMA broker's fixture trades plus a local stub for the two
 * public series, through the FREE_RATES_* overrides): the stub's funds
 * target has the real steps and the Fed averages are shaped like the
 * real ones; at 1280 px and 375 px the page has no sideways scroll, no
 * two line-end labels or headline figures overlap, the low-point label
 * sits below the Fed's line, clear of every line, and the date axis ends
 * at the last point. Guardrail 3: nothing here reaches the outside
 * sites.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { createServer, type Server } from "node:http";
import type { Address } from "node:net";
import { startMockSomaBroker } from "./fixtures/mock-soma-broker";
import { startMockUiServer, type MockUiServer } from "./fixtures/mock-ui-server";

const DAY_MS = 24 * 60 * 60 * 1000;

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

/** The two public series as small generated bodies: EFFR on every
 * month-end Wednesday plus the page's week, with the real target steps
 * (0.25% from March 2020 to March 2022), and Fiscal Data month-ends
 * ramping 3.000% to 3.450%. */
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
  const fiscal = {
    data: monthEnds.map((record_date, i) => ({
      record_date,
      security_type_desc: "Marketable",
      security_desc: "Treasury Notes",
      avg_interest_rate_amt: (
        3 +
        (0.45 * i) / Math.max(1, monthEnds.length - 1)
      ).toFixed(3),
    })),
  };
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
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", resolve)
  );
  const { port } = server.address() as Address;
  return {
    baseURL: `http://127.0.0.1:${port}`,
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

test.describe("US-500 /free/soma What the Fed's notes pay, mock broker", () => {
  test.describe.configure({ mode: "serial" });
  let ui: MockUiServer | undefined;
  let closeBroker: (() => Promise<void>) | undefined;
  let closeStub: (() => Promise<void>) | undefined;

  test.beforeAll(async () => {
    const stub = await startRatesStub();
    closeStub = stub.close;
    const broker = await startMockSomaBroker();
    closeBroker = broker.close;
    process.env.FT_HOMEPAGE_API_KEY = "e2e-fixture-key";
    ui = await startMockUiServer(broker.address, {
      FREE_RATES_NYFED_URL: stub.baseURL,
      FREE_RATES_FISCAL_URL: stub.baseURL,
    });
  }, 120_000);

  test.afterAll(async () => {
    await ui?.close();
    await closeBroker?.();
    await closeStub?.();
    delete process.env.FT_HOMEPAGE_API_KEY;
  });

  /** The notes card settled with its chart drawn, at `width` px. */
  async function openNotes(browser: Browser, width: number): Promise<Page> {
    const context = await ui!.context(browser, { viewport: width < 480 ? { width, height: 812 } : { width, height: 800 } });
    const page = await context.newPage();
    await page.goto("/free/soma");
    const section = page.getByRole("region", {
      name: "What the Fed's notes pay",
    });
    await expect(section.getByTestId("notes-plot")).toBeVisible({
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
    return page;
  }

  test("the recorded funds target has the real steps and the Fed averages are shaped like the real ones", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const page = await openNotes(browser, 1280);
    try {
      const section = page.getByRole("region", {
        name: "What the Fed's notes pay",
      });
      const plot = section.getByTestId("notes-plot");
      const traces = (await plot.evaluate((el: any) => {
        const at = (name: string) => {
          const trace = (el.data as any[]).find((t) => t.name === name);
          const points: Record<string, number> = {};
          (trace.x as string[]).forEach((x, i) => {
            points[x] = (trace.y as number[])[i];
          });
          return points;
        };
        return {
          fed: at("The Fed's notes"),
          effr: at("Fed funds target, upper bound"),
        };
      })) as { fed: Record<string, number>; effr: Record<string, number> };
      // The real target steps, sampled at the chart's month-ends: the
      // July sample still reads 1.75%, the day before the 2.50% hike.
      expect(traces.effr["2022-03-30"]).toBe(0.5);
      expect(traces.effr["2022-04-27"]).toBe(0.5);
      expect(traces.effr["2022-05-25"]).toBe(1);
      expect(traces.effr["2022-06-29"]).toBe(1.75);
      expect(traces.effr["2022-07-27"]).toBe(1.75);
      expect(traces.effr["2022-08-31"]).toBe(2.5);
      expect(traces.effr["2022-09-28"]).toBe(3.25);
      for (const [date, pct] of Object.entries(traces.effr)) {
        if (date >= "2020-04-01" && date <= "2022-02-28") {
          expect(pct, `funds target at ${date}`).toBe(0.25);
        }
      }
      // Shaped like the real averages: 2.15% in January 2019, the
      // 1.43% low in March 2022, 2.83% at the latest week.
      expect(traces.fed["2019-01-30"]).toBeCloseTo(2.15, 2);
      expect(traces.fed["2022-03-30"]).toBeCloseTo(1.43, 2);
      const entries = Object.entries(traces.fed);
      const min = entries.reduce((a, b) => (b[1] < a[1] ? b : a));
      expect(min[0]).toBe("2022-03-30");
      expect(entries[entries.length - 1][1]).toBeCloseTo(2.83, 2);
      const texts = (await plot.evaluate(
        (el: any) =>
          (el.layout?.annotations ?? []).map((a: any) => String(a.text))
      )) as string[];
      expect(texts).toContain("Lowest 1.43%<br>Mar 30, 2022");
    } finally {
      await page.close();
    }
  });

  for (const width of [1280, 375, 360]) {
    test(`at ${width} px nothing scrolls sideways and no label or headline figure overlaps`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const page = await openNotes(browser, width);
      try {
        const scroll = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(
          scroll.scrollWidth,
          "no sideways scroll"
        ).toBeLessThanOrEqual(scroll.innerWidth);

        const section = page.getByRole("region", {
          name: "What the Fed's notes pay",
        });
        const plot = section.getByTestId("notes-plot");
        // The labels by their visible text, from the drawn figure.
        const texts = (await plot.evaluate(
          (el: any) =>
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
        // Both headline figures.
        const figures = section.locator(".headline .figure");
        await expect(figures).toHaveCount(2);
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
        await page.close();
      }
    });

    test(`at ${width} px the low-point label sits below the Fed's line, clear of every line, and the axis ends at the last point`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const page = await openNotes(browser, width);
      try {
        const section = page.getByRole("region", {
          name: "What the Fed's notes pay",
        });
        const plot = section.getByTestId("notes-plot");
        // Plotly renders the label's <br> as two lines.
        const label = plot.locator("text", { hasText: "Lowest 1.43%" });
        await expect(label).toHaveCount(1);
        const box = await label.first().boundingBox();
        if (!box) throw new Error("no box for the low-point label");
        const sectionBox = await section.boundingBox();
        if (!sectionBox) throw new Error("no box for the notes card");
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
        // through its corners), against the label's whole box; the
        // label's top as a data value against the Fed's line; and the
        // date axis range against the last point.
        const verdict = (await plot.evaluate((el: any, lowBox: Box) => {
          const full = el._fullLayout;
          const rect = el.getBoundingClientRect();
          const plotLeft = rect.left + full._size.l;
          const plotTop = rect.top + full._size.t;
          const X = (ms: number) => plotLeft + full.xaxis.c2p(ms);
          const Y = (v: number) => plotTop + full.yaxis.c2p(v);
          const zone = {
            x0: lowBox.x - 1,
            x1: lowBox.x + lowBox.width + 1,
            y0: lowBox.y - 1,
            y1: lowBox.y + lowBox.height + 1,
          };
          const inside = (x: number, y: number) =>
            x >= zone.x0 &&
            x <= zone.x1 &&
            y >= zone.y0 &&
            y <= zone.y1;
          const cross = (
            a: number[],
            b: number[],
            c: number[],
            d: number[]
          ) => {
            const o = (p: number[], q: number[], r: number[]) =>
              (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
            return (
              o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0
            );
          };
          const corners = [
            [zone.x0, zone.y0],
            [zone.x1, zone.y0],
            [zone.x1, zone.y1],
            [zone.x0, zone.y1],
          ];
          const struck: string[] = [];
          const names: string[] = [];
          let fedMin = Infinity;
          for (const trace of el.data as any[]) {
            names.push(trace.name);
            const xs: string[] = trace.x;
            const ys: number[] = trace.y;
            const pts = xs.map((x, i) => [X(Date.parse(x)), Y(ys[i])]);
            let hit = false;
            for (let i = 0; i + 1 < pts.length && !hit; i++) {
              const segs =
                trace.line?.shape === "hv"
                  ? [
                      [pts[i], [pts[i + 1][0], pts[i][1]]],
                      [[pts[i + 1][0], pts[i][1]], pts[i + 1]],
                    ]
                  : [[pts[i], pts[i + 1]]];
              for (const [a, b] of segs) {
                if (inside(a[0], a[1]) || inside(b[0], b[1])) hit = true;
                for (let k = 0; k < 4 && !hit; k++) {
                  if (cross(a, b, corners[k], corners[(k + 1) % 4])) {
                    hit = true;
                  }
                }
              }
            }
            if (hit) struck.push(trace.name);
            if (trace.name === "The Fed's notes") {
              const left = full.xaxis.p2c(zone.x0 - plotLeft);
              const right = full.xaxis.p2c(zone.x1 - plotLeft);
              ys.forEach((y, i) => {
                const ms = Date.parse(xs[i]);
                if (ms >= left && ms <= right) {
                  fedMin = Math.min(fedMin, y);
                }
              });
            }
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
          return {
            names,
            struck,
            topValue: full.yaxis.p2c(lowBox.y - plotTop),
            fedMin,
            rangeEndMs: typeof end === "string" ? Date.parse(end) : end,
            firstMs: Math.min(...allMs),
            lastMs: Math.max(...allMs),
            ticks,
          };
        }, box)) as {
          names: string[];
          struck: string[];
          topValue: number;
          fedMin: number;
          rangeEndMs: number;
          firstMs: number;
          lastMs: number;
          ticks: Box[];
        };
        expect(verdict.names).toHaveLength(3);
        expect(verdict.struck).toEqual([]);
        expect(verdict.fedMin).toBeLessThan(Infinity);
        expect(
          verdict.topValue,
          "low label top below the Fed's line"
        ).toBeLessThan(verdict.fedMin);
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
        await page.close();
      }
    });
  }
});
