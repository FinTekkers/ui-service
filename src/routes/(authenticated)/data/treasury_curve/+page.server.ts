/**
 * /data/treasury_curve — on-the-run UST curve display.
 *
 * #268: switched to the server-side index resolver. The on-the-run pick
 * rule lives in ledger-service's TreasuryCurveResolver (PR #43); the UI
 * fetches constituents via `SecurityService.GetByIds(uuid, lookthrough=true)`
 * and a follow-up GetByIds for full bodies, then decorates with the clean
 * price on the as-of date per constituent (US-413: never an earlier day's).
 *
 * Tenor labels are derived per-row by mapping the security's months-to-
 * maturity to the closest TENOR_BUCKETS entry (the resolver doesn't
 * carry the bucket label on the wire — the pick rule alone defines the
 * mapping).
 */
import {
  findLatestBuildableDate,
  loadTreasuryCurveBundle,
  type ConstituentBundle,
} from "$lib/treasuryCurveData";
import { runCurveParYieldsByTenor } from "$lib/runCurve";

const LATEST_DATE_SCAN_DAYS = 30;

export interface TreasuryCurveRow {
  tenor: string;
  cusip: string;
  description: string;
  issueDate: string;
  maturityDate: string;
  couponRate: number;
  cleanPrice: number | null; // null = no price on the as-of date
  // #305 part B: par yield from RunCurve, joined by tenor. null when
  // RunCurve had insufficient inputs (≪2 priced constituents) or the
  // valuation service errored — chart + column degrade to '—'.
  parYield: number | null;
}

interface PageData {
  curveData: TreasuryCurveRow[];
  selectedDate: string;
  latestBuildableDate: string | null;
  asofWasDefaulted: boolean;
}

function bundleToRows(
  bundle: ConstituentBundle,
  parYieldsByTenor: Map<string, number>
): TreasuryCurveRow[] {
  return bundle.constituents.map((c) => {
    const maturity = c.maturityDate
      ? c.maturityDate.toISOString().slice(0, 10)
      : "";
    const issue = c.issueDate ? c.issueDate.toISOString().slice(0, 10) : "";
    const description = c.productType
      ? `${c.productType} ${c.couponRate}% ${maturity}`
      : `${c.cusip} ${c.couponRate}% ${maturity}`;
    return {
      tenor: c.tenor,
      cusip: c.cusip,
      description,
      issueDate: issue,
      maturityDate: maturity,
      couponRate: c.couponRate,
      cleanPrice: c.cleanPrice,
      parYield: parYieldsByTenor.get(c.tenor) ?? null,
    };
  });
}

/** @type {import('./$types').PageServerLoad} */
export async function load({
  url,
  locals,
}: {
  url: URL;
  locals: App.Locals;
}): Promise<PageData> {
  const apiKey = locals.user?.apiKey;
  const dateParam = url.searchParams.get("date");

  let selectedDate: string;
  let bundle: ConstituentBundle | null = null;
  let asofWasDefaulted: boolean;
  let latestBuildableDateStr: string | null = null;

  if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    selectedDate = dateParam;
    asofWasDefaulted = false;
    try {
      bundle = await loadTreasuryCurveBundle(selectedDate, apiKey);
    } catch (e: any) {
      console.error("Error fetching securities for curve:", e?.message ?? e);
      bundle = {
        asOf: selectedDate,
        constituents: [],
        pricedCount: 0,
        fullyPriced: false,
      };
    }
    try {
      const latest = await findLatestBuildableDate(
        new Date(),
        LATEST_DATE_SCAN_DAYS,
        apiKey
      );
      latestBuildableDateStr = latest.date;
    } catch {
      /* hint is non-critical */
    }
  } else {
    asofWasDefaulted = true;
    try {
      const latest = await findLatestBuildableDate(
        new Date(),
        LATEST_DATE_SCAN_DAYS,
        apiKey
      );
      selectedDate = latest.date ?? new Date().toISOString().slice(0, 10);
      bundle =
        latest.bundle ?? (await loadTreasuryCurveBundle(selectedDate, apiKey));
      latestBuildableDateStr = latest.date;
    } catch (e: any) {
      console.error("Error scanning for latest curve date:", e?.message ?? e);
      selectedDate = new Date().toISOString().slice(0, 10);
      bundle = {
        asOf: selectedDate,
        constituents: [],
        pricedCount: 0,
        fullyPriced: false,
      };
    }
  }

  // #305 part B: fit a par-yield curve via RunCurve from the priced
  // constituents and join back per-tenor so the page can plot real
  // yields instead of bond coupon rates. Failure mode is non-fatal —
  // an empty map degrades the chart Y axis to '—' for every row, but
  // the table + price column still render.
  let parYieldsByTenor = new Map<string, number>();
  try {
    parYieldsByTenor = await runCurveParYieldsByTenor(
      bundle.constituents,
      selectedDate,
      apiKey
    );
  } catch (e: any) {
    console.warn("runCurveParYieldsByTenor threw:", e?.message ?? e);
  }

  return {
    curveData: bundleToRows(bundle, parYieldsByTenor),
    selectedDate,
    latestBuildableDate: latestBuildableDateStr,
    asofWasDefaulted,
  };
}
