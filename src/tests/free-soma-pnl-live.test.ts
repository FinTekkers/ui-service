/**
 * US-444 metrics 3 and 4: /free/soma-pnl's figures against the Fed's
 * published ones, from the live ledger. Read-only: the loader's 17
 * Position.Search calls through the broker, and nothing else. Skipped
 * unless SOMA_PNL_LIVE=1, with FT_HOMEPAGE_API_KEY, BROKER_HOST and
 * BROKER_PROTO_PATH set as for the fintekkers-ui service. A cold load
 * takes the ledger about 90 s.
 *
 * - Metric 3: year-end market value (without accrued interest) within 2%
 *   of the Fed's fair value every year 2011-2025; the result for the year
 *   within 10% or $10bn of the Fed's, unless a note names the cause.
 * - Metric 4: gains on sales for 2011 and 2012 within 15% of $2.258bn and
 *   $13.255bn.
 * A check whose figures aren't available yet skips, naming the warnings
 * and years: that is the metric's path to Manual at Review & close.
 */
import { beforeAll, describe, expect, test } from "vitest";
import { loadFreeSomaPnl } from "$lib/server/free-soma-pnl";
import {
  comparisonNotes,
  comparisonRows,
  somaPnlDateViews,
  type SomaPnlCompareCell,
  type SomaPnlComparisonRow,
  type SomaPnlPageData,
} from "$lib/free/somaPnl";

const LIVE = process.env.SOMA_PNL_LIVE === "1";
const B = 1e9;

/** Measured causes of a result gap, by year: none yet. A year listed here
 * must also be explained in a note on the page. */
const RESULT_GAP_CAUSES: Record<number, string> = {};

let data: SomaPnlPageData;
let rows: SomaPnlComparisonRow[];

/** The years whose figure isn't available, with the warning names. */
function unavailable(pick: (r: SomaPnlComparisonRow) => SomaPnlCompareCell) {
  return rows.flatMap((r) => {
    const ours = pick(r).ours;
    if (ours && ours.ok) return [];
    const codes = ours
      ? [...new Set(ours.missing.flatMap((m) => m.codes))]
      : ["DID_NOT_LOAD"];
    return [`${r.year}: ${codes.join(", ") || "no warning"}`];
  });
}

describe.skipIf(!LIVE)(
  "/free/soma-pnl against the Fed's figures (live)",
  () => {
    beforeAll(async () => {
      const started = Date.now();
      data = await loadFreeSomaPnl(
        process.env.FT_HOMEPAGE_API_KEY?.trim(),
        new Date()
      );
      console.log(`17 searches in ${Date.now() - started} ms`);
      for (const d of data.dates) {
        console.log(d.asOf, d.ok ? `${d.rows.length} rows` : "failed");
      }
      const views = somaPnlDateViews(data.dates);
      rows = comparisonRows(views);
      for (const r of rows) {
        const show = (c: SomaPnlCompareCell) =>
          [
            c.ours?.ok ? (c.ours.value / B).toFixed(3) : "n/a",
            c.fed === null ? "n/r" : (c.fed / B).toFixed(3),
            c.gap === null ? "-" : (c.gap / B).toFixed(3),
          ].join(" / ");
        console.log(
          r.year,
          "result",
          show(r.result),
          "| market value",
          show(r.marketValue),
          "| sales",
          show(r.sales)
        );
      }
      for (const note of comparisonNotes(rows, views)) console.log(note.text);
    }, 600_000);

    test("every date loaded", () => {
      expect(data.dates.filter((d) => !d.ok).map((d) => d.asOf)).toEqual([]);
    });

    test("market value is within 2% of the Fed's every year (metric 3)", (ctx) => {
      const missing = unavailable((r) => r.marketValue);
      if (missing.length) {
        console.log(`Skipped, not available yet: ${missing.join("; ")}`);
        ctx.skip();
      }
      for (const r of rows) {
        const { ours, fed } = r.marketValue;
        if (!ours?.ok || fed === null) throw new Error(`${r.year}: no figure`);
        expect(
          Math.abs(ours.value - fed) / fed,
          `${r.year} market value`
        ).toBeLessThanOrEqual(0.02);
      }
    });

    test("the result for the year is within 10% or $10bn of the Fed's, or a note names the cause (metric 3)", (ctx) => {
      const missing = unavailable((r) => r.result);
      if (missing.length) {
        console.log(`Skipped, not available yet: ${missing.join("; ")}`);
        ctx.skip();
      }
      for (const r of rows) {
        const { ours, fed } = r.result;
        if (!ours?.ok || fed === null) continue;
        const gap = Math.abs(ours.value - fed);
        const close = gap <= 10 * B || gap <= 0.1 * Math.abs(fed);
        expect(
          close || r.year in RESULT_GAP_CAUSES,
          `${r.year} result: ours ${ours.value / B}bn, the Fed's ${fed / B}bn`
        ).toBe(true);
      }
    });

    test("gains on sales for 2011 and 2012 are within 15% of $2.258bn and $13.255bn (metric 4)", (ctx) => {
      const missing = unavailable((r) => r.sales).filter((m) =>
        /^201[12]:/.test(m)
      );
      if (missing.length) {
        console.log(`Skipped, not available yet: ${missing.join("; ")}`);
        ctx.skip();
      }
      for (const [year, published] of [
        [2011, 2.258 * B],
        [2012, 13.255 * B],
      ]) {
        const ours = rows.find((r) => r.year === year)!.sales.ours;
        if (!ours?.ok) throw new Error(`${year}: no figure`);
        expect(
          Math.abs(ours.value - published) / published,
          `${year} sales: ours ${ours.value / B}bn`
        ).toBeLessThanOrEqual(0.15);
      }
    });
  }
);
