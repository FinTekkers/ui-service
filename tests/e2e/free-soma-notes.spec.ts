/**
 * US-500 metric 5: /free/soma's What the Fed's notes pay on recorded data
 * (the mock SOMA broker's fixture trades plus a local stub for the two
 * public series, through the FREE_RATES_* overrides): at 1280 px and
 * 375 px the page has no sideways scroll, no two line-end labels or
 * headline figures overlap, and the low-point label sits below all three
 * traces. Guardrail 3: nothing here reaches the outside sites.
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

/** The two public series as small generated bodies: EFFR on every
 * month-end Wednesday plus the page's week, ramping 2.50% to 4.25%, and
 * Fiscal Data month-ends ramping 3.000% to 3.450%. */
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
    refRates: dates.map((effectiveDate, i) => ({
      effectiveDate,
      type: "EFFR",
      targetRateFrom: +(
        2.25 +
        (1.75 * i) / Math.max(1, dates.length - 1)
      ).toFixed(2),
      targetRateTo: +(2.5 + (1.75 * i) / Math.max(1, dates.length - 1)).toFixed(
        2
      ),
    })),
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
    const page = await browser.newPage({
      viewport: width === 375 ? { width: 375, height: 812 } : { width, height: 800 },
    });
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
    if (width === 375) {
      // The key renders only once the narrow spec has drawn.
      await expect(section.locator(".legend li").first()).toBeVisible({
        timeout: 30_000,
      });
    }
    return page;
  }

  for (const width of [1280, 375]) {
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

    test(`at ${width} px the low-point label sits below all three traces`, async ({
      browser,
    }) => {
      test.setTimeout(90_000);
      const page = await openNotes(browser, width);
      try {
        const section = page.getByRole("region", {
          name: "What the Fed's notes pay",
        });
        const plot = section.getByTestId("notes-plot");
        const texts = (await plot.evaluate(
          (el: any) =>
            (el.layout?.annotations ?? []).map((a: any) => String(a.text))
        )) as string[];
        const low = texts.find((t) => t.startsWith("Lowest"));
        if (!low) throw new Error("no low-point label in the figure");
        const label = plot.locator("text", {
          hasText: new RegExp(`^${escapeRegExp(low)}$`),
        });
        await expect(label).toHaveCount(1);
        const box = await label.first().boundingBox();
        if (!box) throw new Error("no box for the low-point label");
        // The label's top as a data value, against each trace's
        // lowest value across the label's x-span (plus one point each
        // side, so a segment crossing the span's edge counts).
        const verdict = (await plot.evaluate((el: any, lowBox: Box) => {
          const full = el._fullLayout;
          const rect = el.getBoundingClientRect();
          const topValue = full.yaxis.p2c(
            lowBox.y - rect.top - full._size.t
          ) as number;
          const left = full.xaxis.p2c(
            lowBox.x - rect.left - full._size.l
          ) as number;
          const right = full.xaxis.p2c(
            lowBox.x + lowBox.width - rect.left - full._size.l
          ) as number;
          const mins = (el.data as any[]).map((trace) => {
            const xs: string[] = trace.x;
            const ys: number[] = trace.y;
            let lo = xs.length;
            let hi = -1;
            xs.forEach((x, i) => {
              const ms = Date.parse(x);
              if (ms >= left && ms <= right) {
                lo = Math.min(lo, i);
                hi = Math.max(hi, i);
              }
            });
            if (hi < 0) return { name: trace.name, min: Infinity, n: 0 };
            lo = Math.max(0, lo - 1);
            hi = Math.min(xs.length - 1, hi + 1);
            let min = Infinity;
            for (let i = lo; i <= hi; i++) min = Math.min(min, ys[i]);
            return { name: trace.name, min, n: hi - lo + 1 };
          });
          return { topValue, mins };
        }, box)) as {
          topValue: number;
          mins: { name: string; min: number; n: number }[];
        };
        expect(verdict.mins).toHaveLength(3);
        for (const m of verdict.mins) {
          expect(m.n, `${m.name} crosses the low label`).toBeGreaterThan(0);
          expect(
            verdict.topValue,
            `low label top below ${m.name}`
          ).toBeLessThan(m.min);
        }
      } finally {
        await page.close();
      }
    });
  }
});
