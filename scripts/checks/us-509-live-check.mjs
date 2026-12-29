#!/usr/bin/env node
// US-509 (R9): the post-deploy live check. Read-only: it fetches the live
// /free/treasury-book-yield/__data.json and checks every metric-5 figure
// against its band, on the yields of 28 December 2026. Paste its output in
// the PR. Usage: node scripts/checks/us-509-live-check.mjs [baseURL].
const base = (process.argv[2] ?? "https://www.fintekkers.org").replace(
  /\/+$/,
  ""
);

let failures = 0;
function check(label, actual, target, band, unit) {
  const ok =
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    Math.abs(actual - target) <= band;
  if (!ok) failures++;
  console.log(
    `${
      ok ? "PASS" : "FAIL"
    } ${label}: got ${actual}${unit}, want ${target} ± ${band}`
  );
}

function checkRatio(label, actual, target, ratio) {
  const ok =
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    Math.abs(actual - target) / target <= ratio;
  if (!ok) failures++;
  console.log(
    `${ok ? "PASS" : "FAIL"} ${label}: got ${actual}, want ${target} ± ${
      ratio * 100
    }%`
  );
}

/** The first object under `node` with every key in `keys`. */
function findWith(node, keys) {
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findWith(item, keys);
      if (found) return found;
    }
    return null;
  }
  if (node && typeof node === "object") {
    if (keys.every((k) => Object.prototype.hasOwnProperty.call(node, k))) {
      return node;
    }
    for (const value of Object.values(node)) {
      const found = findWith(value, keys);
      if (found) return found;
    }
  }
  return null;
}

const res = await fetch(`${base}/free/treasury-book-yield/__data.json`);
if (!res.ok) {
  console.log(`FAIL fetch: HTTP ${res.status}`);
  process.exit(1);
}
const data = await res.json();
const projection = findWith(data, ["fed", "treasury", "dates"]);
const interest = findWith(data, ["history", "projection", "needed"]);
if (!projection || !interest) {
  console.log("FAIL: the projection or interest payload is missing");
  process.exit(1);
}
console.log(`dates: ${JSON.stringify(projection.dates)}`);
console.log(`interest dates: ${JSON.stringify(interest.dates)}`);

check("Fed terminal", projection.fed.terminalPct, 5.09, 0.05, " points");
check("Fed halfway", projection.fed.halfwayYears, 4.2, 1, " years");
check("Fed within 0.25", projection.fed.within025Years, 18.2, 1, " years");
check("Fed in 10 years", projection.fed.in10YearsPct, 4.36, 0.05, " points");
check(
  "Treasury terminal",
  projection.treasury.terminalPct,
  4.95,
  0.05,
  " points"
);
check("Treasury halfway", projection.treasury.halfwayYears, 2.8, 1, " years");
check(
  "Treasury within 0.25",
  projection.treasury.within025Years,
  12.7,
  1,
  " years"
);
check(
  "Treasury in 10 years",
  projection.treasury.in10YearsPct,
  4.68,
  0.05,
  " points"
);

checkRatio("interest now", interest.nowDollars, 1.074e12, 0.02);
checkRatio(
  "interest in 5 years",
  interest.projection[60].dollars,
  1.557e12,
  0.02
);
checkRatio(
  "interest in 10 years",
  interest.projection[120].dollars,
  1.862e12,
  0.02
);
checkRatio(
  "interest in 30 years",
  interest.projection[360].dollars,
  3.56e12,
  0.02
);

if (!interest.needed || !interest.inflation || !interest.gdp) {
  console.log("FAIL: the growth figures are missing (a FRED series is down)");
  process.exit(1);
}
const needed = new Map(interest.needed.map((p) => [p.years, p.pct]));
console.log(
  `inflation: ${interest.inflation.pct}% on ${interest.inflation.date}`
);
check("real growth needed over 5 years", needed.get(5), 5.4, 0.2, " points");
check("real growth needed over 10 years", needed.get(10), 3.4, 0.2, " points");
check("real growth needed over 30 years", needed.get(30), 1.9, 0.2, " points");
check("real growth last four quarters", interest.gdp.pct, 2.3, 0.2, " points");

process.exit(failures ? 1 : 0);
