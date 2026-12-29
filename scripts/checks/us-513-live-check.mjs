#!/usr/bin/env node
/**
 * US-513: the scripted live check for metrics 3 and 4. Read-only: it
 * loads /free/treasury-book-yield in headless Chromium, reads the
 * debt-paths table and the Fed's book-yield trace, and asserts the
 * metric bands. It never writes to the ledger: the only calls are the
 * page's own reads, as for any visitor.
 *
 * Usage: node scripts/checks/us-513-live-check.mjs [baseURL]
 *   baseURL defaults to https://www.fintekkers.org.
 *
 * Two layers, so the check survives newer data:
 * - Recompute (always runs): the debt-growth column from the published
 *   September levels below (an independent copy of debtPaths.ts) and the
 *   start month read from the page, and the needed column from the
 *   table's own interest cells, the now headline and the inflation line.
 * - Fixed metric bands (runs when the page still shows the metric
 *   vintage: November 2026 debt, 28 December par yields): $2.43/$2.71/
 *   $2.08/$1.85 trillion within 1%, 6.4/7.5/4.7/3.5% within 0.15 points,
 *   and the Fed's 23 December 2026 week at 2.91% within 0.01.
 *
 * Exit 0 when every applicable check passes, 1 otherwise. Every line it
 * prints goes into the checks artifact.
 */
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "https://www.fintekkers.org";

// An independent copy of the September levels in debtPaths.ts: debt held
// by the public at 30 September, $ billions, 2026 onwards.
const LEVELS = {
  cbo: [
    32095.2, 34004.5, 36092.7, 38102.8, 40279.6, 42528.3, 44922.5, 47644.2,
    50393.9, 53103.2, 56152.4, 59354.7, 62747.7, 66323.4, 70082.9, 74042.1,
    78245.9, 82674.1, 87351.6, 92281.5, 97476.2, 102956.9, 108726.8, 114814.0,
    121215.2, 127969.0, 135104.5, 142589.9, 150478.5, 158789.5, 167530.2,
  ],
  pwbm: [
    32245.4, 34414.6, 36753.4, 39350.2, 42089.2, 44964.1, 48039.3, 51345.5,
    54876.5, 58620.5, 62591.5, 66755.1, 71146.3, 75765.6, 80598.8, 85671.5,
    90944.9, 96457.8, 102223.9, 108232.9, 114486.0, 121004.9, 127809.9,
    134936.2, 142399.5, 150196.8, 158370.6, 166937.9, 175877.7, 185291.1,
    195196.2,
  ],
  house: [
    32245.4, 33935.5, 35822.1, 37506.7, 39222.2, 40815.1, 42396.4, 44125.1,
    45697.0, 47008.9, 48476.3,
  ],
};
const FIRST_YEAR = 2026;

const MONTHS = {
  January: 1,
  February: 2,
  March: 3,
  April: 4,
  May: 5,
  June: 6,
  July: 7,
  August: 8,
  September: 9,
  October: 10,
  November: 11,
  December: 12,
};

const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
  if (!ok) failures.push(name);
};

/** Whole months from "YYYY-MM" a to b. */
const monthsBetween = (a, b) =>
  (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 +
  (Number(b.slice(5, 7)) - Number(a.slice(5, 7)));

/** The face ratio from the month after `start` to 2036-09, compounding
 * each fiscal year's monthly rate: the same formula as the server. */
function faceRatio(levels, start) {
  let ratio = 1;
  let [y, m] = [Number(start.slice(0, 4)), Number(start.slice(5, 7))];
  for (;;) {
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    if (y > 2036 || (y === 2036 && m > 9)) break;
    const fy = m >= 10 ? y + 1 : y;
    const i = fy - FIRST_YEAR;
    ratio *= Math.pow(levels[i] / levels[i - 1], 1 / 12);
  }
  return ratio;
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  // The pinned week carries the 23 December Fed point metric 4 names.
  await page.goto(`${BASE}/free/treasury-book-yield?asOf=2026-12-23`, {
    waitUntil: "networkidle",
    timeout: 120_000,
  });
  const interest = page.getByRole("region", {
    name: "Interest cost on all Treasury bills, notes and bonds",
  });
  const table = interest.getByTestId("debt-paths-table");
  await expectVisible(table);

  // The start month from the now headline ("a year's interest now, November 2026").
  const nowLabel = await interest
    .locator(".headline", { hasText: "a year's interest now" })
    .locator("p")
    .textContent();
  const [, monthName, year] = nowLabel.match(/([A-Z][a-z]+) (\d{4})/) ?? [];
  const start = `${year}-${String(MONTHS[monthName]).padStart(2, "0")}`;
  const T = monthsBetween(start, "2036-09");
  console.log(`start month ${start}, T = ${T} months to 2036-09`);

  const rows = await table.locator("tbody tr").evaluateAll((trs) =>
    trs.map((tr) => ({
      source:
        tr.querySelector("th")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      cells: [...tr.querySelectorAll("td")].map((td) =>
        td.textContent?.replace(/\s+/g, " ").trim()
      ),
    }))
  );
  check("four table rows", rows.length === 4, `${rows.length} rows`);
  const pct = (s) => Number(s.replace("%", ""));
  const trillions = (s) => Number(s.replace(/[$,]| trillion/g, ""));

  // Recompute the debt-growth column from the published levels.
  const growthOf = { "3pct": 3 };
  for (const [key, levels] of Object.entries(LEVELS)) {
    growthOf[key] = (Math.pow(faceRatio(levels, start), 12 / T) - 1) * 100;
  }
  const keys = ["3pct", "cbo", "pwbm", "house"];
  rows.forEach((row, i) => {
    const got = pct(row.cells[0]);
    const want = growthOf[keys[i]];
    check(
      `recomputed debt growth ${keys[i]}`,
      Math.abs(got - want) <= 0.05,
      `table ${got}% vs recomputed ${want.toFixed(2)}%`
    );
  });

  // Recompute the needed column from the table's interest cells, the now
  // headline and the inflation line. The cells are rounded to $0.01tn, so
  // allow the metric's 0.15 points rather than the debt column's 0.05.
  const nowText = await interest
    .locator(".headline", { hasText: "a year's interest now" })
    .locator(".figure")
    .textContent();
  const nowT = trillions(nowText);
  const inflationText = await interest
    .locator(".caption", { hasText: "Expected inflation is" })
    .textContent();
  const inflation = Number(inflationText.match(/([\d.]+)% a year/)?.[1]);
  rows.forEach((row, i) => {
    const got = pct(row.cells[2]);
    const want =
      (Math.pow(trillions(row.cells[1]) / nowT, 12 / T) /
        (1 + inflation / 100) -
        1) *
      100;
    check(
      `recomputed GDP growth needed ${keys[i]}`,
      Math.abs(got - want) <= 0.15,
      `table ${got}% vs recomputed ${want.toFixed(2)}%`
    );
  });

  // The fixed metric bands, when the page still shows the metric vintage.
  const datesText = await interest
    .locator(".caption", { hasText: "Debt face" })
    .textContent();
  const vintage =
    datesText.includes("November 2026") && datesText.includes("Dec 28, 2026");
  console.log(`metric vintage (Nov 2026 debt, Dec 28 curve): ${vintage}`);
  if (vintage) {
    const expInterest = [1.85, 2.43, 2.71, 2.08];
    const expNeeded = [3.5, 6.4, 7.5, 4.7];
    rows.forEach((row, i) => {
      const gotT = trillions(row.cells[1]);
      check(
        `metric 3 interest ${keys[i]}`,
        Math.abs(gotT - expInterest[i]) / expInterest[i] <= 0.01,
        `$${gotT}T vs $${expInterest[i]}T`
      );
      const gotN = pct(row.cells[2]);
      check(
        `metric 3 GDP growth needed ${keys[i]}`,
        Math.abs(gotN - expNeeded[i]) <= 0.15,
        `${gotN}% vs ${expNeeded[i]}%`
      );
    });
  } else {
    console.log(
      "SKIP fixed metric-3 bands: newer data, recompute checks above apply"
    );
  }

  // Metric 4: the Fed's book yield for the week of 23 December 2026.
  const coupon = page.getByRole("region", {
    name: "The Fed's book yield and the Treasury's marketable rate",
  });
  await expectVisible(coupon.getByTestId("coupon-plot"));
  const fed = await coupon.getByTestId("coupon-plot").evaluate((el) => {
    const trace = el.data.find((t) => t.name === "Fed's book yield");
    const i = trace.x.indexOf("2026-12-23");
    return i === -1 ? null : trace.y[i];
  });
  check(
    "metric 4 Fed week of 23 Dec 2026",
    fed !== null && Math.abs(fed - 2.91) <= 0.01,
    fed === null ? "no 2026-12-23 point" : `${fed}% vs 2.91%`
  );
} finally {
  await browser.close();
}

console.log(
  failures.length ? `RESULT FAIL (${failures.join(", ")})` : "RESULT PASS"
);
process.exit(failures.length ? 1 : 0);

async function expectVisible(locator) {
  await locator.waitFor({ state: "visible", timeout: 120_000 });
}
