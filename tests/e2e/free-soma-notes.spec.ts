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
import type { AddressInfo } from "node:net";
import {
  NEW_MONEY_TABLE_MONTHS,
  SOMA_BOOK_YIELD_LINE_NAMES,
  SOMA_BOOK_YIELD_SOURCES,
  SOMA_INTEREST_ASSUMPTIONS,
  SOMA_INTEREST_REGION,
  SOMA_NEW_MONEY_SUB,
  SOMA_NEW_MONEY_TITLE,
  SOMA_PROJECTION_ASSUMPTIONS,
  SOMA_PROJECTION_REGION,
  TREASURY_INTEREST_NOTES,
  TREASURY_INTEREST_NO_GDP,
  TREASURY_INTEREST_NO_INFLATION,
  TREASURY_INTEREST_NO_M2,
  newMoneyAssumptions,
  weekLabel,
} from "../../src/lib/free/soma";
import {
  SOMA_GDP_KEY,
  SOMA_GDP_SUB,
  SOMA_GDP_TITLE,
  SOMA_INTEREST_LINE_NAMES,
  SOMA_INTEREST_MAIN_KEY,
  SOMA_INTEREST_MAIN_SUB,
  SOMA_INTEREST_MAIN_TITLE,
  SOMA_PROJECTION_GROUP_NAMES,
  SOMA_PROJECTION_KEY,
  SOMA_PROJECTION_LINE_NAMES,
} from "../../src/lib/free/charts";
import {
  gdpFourQuarterGrowth,
  gdpGrowthNeeded,
  interestHistory,
  interestProjection,
  mspdSecurities,
  newMoneyNeeded,
  projectYield,
  type YieldLine,
} from "../../src/lib/server/bookYieldProjection";
import { purchaseYield } from "../../src/lib/server/soma-book-yield";
import { DEBT_PATHS, monthlyGrowthPath } from "../../src/lib/server/debtPaths";
import { SOMA_BOOK_YIELD_E2E_TRADES } from "../../src/tests/fixtures/soma-coupon-data";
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
  /** US-509: hits per stub path, for the no-outside-calls check. */
  hits: Record<string, number>;
  /** US-509: the last URL read per stub path, for the request checks. */
  urls: Record<string, string>;
  /** US-509: serve every held-back path's pending replies. */
  releaseAll: () => void;
  close: () => Promise<void>;
}

/** US-509: the stub path a rates URL serves, for hits, holds and drops. */
function stubPathOf(url: string): string {
  if (url.includes("avg_interest_rates")) return "avg_interest_rates";
  if (url.includes("/effr/")) return "effr";
  if (url.includes("mspd_table_3_market")) return "mspd_table_3_market";
  if (url.includes("mspd_table_1")) return "mspd_table_1";
  if (url.includes("daily-treasury-rates.csv"))
    return "daily-treasury-rates.csv";
  if (url.includes("fredgraph.csv")) {
    if (url.includes("id=GDPC1")) return "fredgraph.csv?id=GDPC1";
    if (url.includes("id=M2SL")) return "fredgraph.csv?id=M2SL";
    return "fredgraph.csv?id=T10YIE";
  }
  return "unknown";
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

/** The Total Marketable anchors: [month, %]. US-509: back to 2006-11,
 * so the interest card's 20-year history is covered. */
const MARKETABLE_ANCHORS: [string, number][] = [
  ["2006-11", 4.9],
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
  ["2006-11", 4.94],
  ["2019-01", 2.61],
  ["2022-01", 1.6],
  ["2022-03", 1.66],
  ["2022-12", 2.41],
  ["2023-12", 3.16],
  ["2024-12", 3.33],
  ["2025-11", 3.4],
  ["2026-11", 3.59],
];

/** US-509: the stub par curve's yields per sold length, as the stub CSV
 * serves them for 12/28/2026. The CSV is generated from this object, and
 * the expected figures are worked out from it. */
const STUB_CURVE_YIELDS: Record<string, number> = {
  "4w": 4.1,
  "6w": 4.2,
  "8w": 4.25,
  "13w": 4.3,
  "17w": 4.35,
  "26w": 4.4,
  "52w": 4.5,
  "2y": 4.6,
  "3y": 4.62,
  "5y": 4.7,
  "7y": 4.8,
  "10y": 4.9,
  "20y": 5.2,
  "30y": 5.15,
};

const STUB_CURVE_COLUMNS: [string, string][] = [
  ["4w", "1 Mo"],
  ["6w", "1.5 Month"],
  ["8w", "2 Mo"],
  ["13w", "3 Mo"],
  ["17w", "4 Mo"],
  ["26w", "6 Mo"],
  ["52w", "1 Yr"],
  ["2y", "2 Yr"],
  ["3y", "3 Yr"],
  ["5y", "5 Yr"],
  ["7y", "7 Yr"],
  ["10y", "10 Yr"],
  ["20y", "20 Yr"],
  ["30y", "30 Yr"],
];

/** US-509: the stub curve CSV: the curve above for 12/28/2026, and an
 * older row a point lower, so the tests can tell the newest won. */
function stubCurveCsv(): string {
  const header = ["Date", ...STUB_CURVE_COLUMNS.map(([, c]) => `"${c}"`)];
  const row = (date: string, shift: number) =>
    [
      date,
      ...STUB_CURVE_COLUMNS.map(([key]) =>
        (STUB_CURVE_YIELDS[key] + shift).toFixed(2)
      ),
    ].join(",");
  return [
    header.join(","),
    row("12/28/2026", 0),
    row("12/24/2026", -0.01),
  ].join("\n");
}

/** US-509: the stub MSPD table_3 rows: a 10y note, a reopened 5y note (two
 * rows, the face on the first), a 13-week bill, October rows for the
 * latest-wins rule, and rows the projection leaves out. */
const STUB_T3_ROWS: Record<string, string>[] = [
  {
    record_date: "2026-11-30",
    security_class1_desc: "Notes",
    security_class2_desc: "91282CAA1",
    issue_date: "2020-01-15",
    maturity_date: "2030-01-15",
    yield_pct: "2.0",
    issued_amt: "100000",
    outstanding_amt: "500000",
  },
  {
    record_date: "2026-11-30",
    security_class1_desc: "Notes",
    security_class2_desc: "91282CAB2",
    issue_date: "2024-02-15",
    maturity_date: "2029-02-15",
    yield_pct: "3.0",
    issued_amt: "100000",
    outstanding_amt: "300000",
  },
  {
    record_date: "2026-11-30",
    security_class1_desc: "Notes",
    security_class2_desc: "91282CAB2",
    issue_date: "2024-05-15",
    maturity_date: "2029-02-15",
    yield_pct: "4.0",
    issued_amt: "200000",
    outstanding_amt: "null",
  },
  {
    record_date: "2026-11-30",
    security_class1_desc: "Bills Maturity Value",
    security_class2_desc: "912797AA0",
    issue_date: "2026-09-03",
    maturity_date: "2026-12-03",
    yield_pct: "4.0",
    issued_amt: "50000",
    outstanding_amt: "150000",
  },
  {
    record_date: "2026-10-31",
    security_class1_desc: "Notes",
    security_class2_desc: "91282CAA1",
    issue_date: "2020-01-15",
    maturity_date: "2030-01-15",
    yield_pct: "2.0",
    issued_amt: "100000",
    outstanding_amt: "490000",
  },
  {
    record_date: "2026-11-30",
    security_class1_desc: "Inflation-Protected Securities",
    security_class2_desc: "91282CJL2",
    issue_date: "2020-01-15",
    maturity_date: "2030-01-15",
    yield_pct: "0.5",
    issued_amt: "100000",
    outstanding_amt: "200000",
  },
  {
    record_date: "2026-11-30",
    security_class1_desc: "Notes",
    security_class2_desc: "Total Treasury Notes",
    issue_date: "2020-01-15",
    maturity_date: "2030-01-15",
    yield_pct: "2.0",
    issued_amt: "100000",
    outstanding_amt: "999999",
  },
];

/** US-509: the stub MSPD table_1 face, November 2006 to November 2026:
 * $4.4T growing exponentially to the live $29,620,962.5457M, split
 * 25/56/19 across Bills, Notes and Bonds. */
function stubFaceMonths(): {
  month: string;
  bills: number;
  notes: number;
  bonds: number;
}[] {
  const out: { month: string; bills: number; notes: number; bonds: number }[] =
    [];
  for (let m = 0; m <= 240; m++) {
    const total = 4_400_000 * Math.pow(29_620_962.5457 / 4_400_000, m / 240);
    const y = 2006 + Math.floor((10 + m) / 12);
    const mm = String(((10 + m) % 12) + 1).padStart(2, "0");
    const bills = Math.round(total * 0.25 * 1e4) / 1e4;
    const notes = Math.round(total * 0.56 * 1e4) / 1e4;
    out.push({
      month: `${y}-${mm}`,
      bills,
      notes,
      bonds: Math.round((total - bills - notes) * 1e4) / 1e4,
    });
  }
  return out;
}

/** US-509: the stub's Total Marketable rate for `month`, as served. */
function stubMarketableRate(month: string): number {
  return Number(anchoredAt(MARKETABLE_ANCHORS, month).toFixed(3));
}

/** US-509: the stub FRED T10YIE CSV: newest non-blank 2.17 on 12/28. */
const STUB_T10YIE_CSV = [
  "observation_date,T10YIE",
  "2026-12-26,.",
  "2026-12-27,",
  "2026-12-28,2.17",
].join("\n");

/** US-509: the stub real-GDP quarters, oldest first. */
const STUB_GDPC1: [string, number][] = [
  ["2025-07-01", 24112.966],
  ["2025-10-01", 24125.479],
  ["2026-01-01", 24274.383],
  ["2026-04-01", 24408.011],
  ["2026-07-01", 24663.36],
];

function stubGdpc1Csv(): string {
  return [
    "observation_date,GDPC1",
    ...STUB_GDPC1.map(([date, value]) => `${date},${value}`),
  ].join("\n");
}

/** US-515: the stub M2 CSV: $23,623.4bn in November 2026, up from
 * $22,253.2bn a year before. */
const STUB_M2SL_CSV = [
  "observation_date,M2SL",
  "2025-11-01,22253.2",
  "2026-11-01,23623.4",
].join("\n");

/** US-515: the stub M2 in dollars, as the % assertions divide by it. */
const STUB_M2_DOLLARS = 23623.4e9;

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
 * or `failNyfed` that series answers 500. US-509: the Fiscal month-ends
 * run back to November 2006, and the stub also serves the two MSPD
 * tables, the par curve (for /2026/ and last year: every other year
 * answers 404, so runs in 2027 and 2028 take the year-before fallback)
 * and the two FRED series. `drop` holds stub paths answering 500;
 * `hold` holds stub paths whose replies wait for `releaseAll`. */
async function startRatesStub({
  failFiscal = false,
  failNyfed = false,
  drop = [],
  hold = [],
}: {
  failFiscal?: boolean;
  failNyfed?: boolean;
  drop?: string[];
  hold?: string[];
} = {}): Promise<RatesStub> {
  const now = new Date();
  const wednesdays: string[] = [];
  const cursor = new Date(Date.UTC(2019, 0, 1));
  while (cursor <= now) {
    const y = cursor.getUTCFullYear();
    const m = cursor.getUTCMonth();
    wednesdays.push(lastWednesday(y, m));
    cursor.setUTCMonth(m + 1);
  }
  const monthEnds: string[] = [];
  const fiscalCursor = new Date(Date.UTC(2006, 10, 1));
  while (fiscalCursor <= now) {
    const y = fiscalCursor.getUTCFullYear();
    const m = fiscalCursor.getUTCMonth();
    monthEnds.push(new Date(Date.UTC(y, m + 1, 0)).toISOString().slice(0, 10));
    fiscalCursor.setUTCMonth(m + 1);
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
  const curveCsv = stubCurveCsv();
  const faceMonths = stubFaceMonths();
  const t1Rows = faceMonths.flatMap(({ month, bills, notes, bonds }) => {
    const record_date = new Date(
      Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
    )
      .toISOString()
      .slice(0, 10);
    return (
      [
        ["Bills", bills],
        ["Notes", notes],
        ["Bonds", bonds],
      ] as [string, number][]
    ).map(([security_class_desc, mil]) => ({
      record_date,
      security_type_desc: "Marketable",
      security_class_desc,
      total_mil_amt: String(mil),
    }));
  });
  const gdpc1Csv = stubGdpc1Csv();
  const hits: Record<string, number> = {};
  const urls: Record<string, string> = {};
  const held = new Set(hold);
  let waiting: (() => void)[] = [];
  const server: Server = createServer((req, res) => {
    const url = req.url ?? "";
    const path = stubPathOf(url);
    hits[path] = (hits[path] ?? 0) + 1;
    urls[path] = url;
    const serve = () => {
      if (drop.includes(path)) {
        res.statusCode = 500;
        res.end(`mock ${path} failure`);
        return;
      }
      if (path === "avg_interest_rates") {
        if (failFiscal) {
          res.statusCode = 500;
          res.end("mock fiscal failure");
          return;
        }
        // Honour the date filter, like Fiscal Data: rows before
        // record_date:gte are not served, so a 2019 window could never
        // fill the 20-year history. The MSPD tables keep their fixed
        // 2026 rows unfiltered: a run-date filter would wipe them in
        // later years.
        const gte = /record_date:gte:(\d{4}-\d{2}-\d{2})/.exec(url)?.[1];
        const rows = gte
          ? fiscal.data.filter((r) => r.record_date >= gte)
          : fiscal.data;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: rows }));
        return;
      }
      if (path === "effr") {
        if (failNyfed) {
          res.statusCode = 500;
          res.end("mock NY Fed failure");
          return;
        }
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(nyfed));
        return;
      }
      if (path === "mspd_table_3_market") {
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            data: STUB_T3_ROWS,
            meta: {
              count: STUB_T3_ROWS.length,
              "total-count": STUB_T3_ROWS.length,
            },
          })
        );
        return;
      }
      if (path === "mspd_table_1") {
        res.setHeader("content-type", "application/json");
        res.end(
          JSON.stringify({
            data: t1Rows,
            meta: { count: t1Rows.length, "total-count": t1Rows.length },
          })
        );
        return;
      }
      if (path === "daily-treasury-rates.csv") {
        // 2026 and last year: runs in 2027 fall back to 2026, runs in
        // 2028 to last year. The content's dates stay 2026, which is
        // what the tests assert.
        const lastYear = `/${now.getUTCFullYear() - 1}/`;
        if (!url.includes("/2026/") && !url.includes(lastYear)) {
          res.statusCode = 404;
          res.end("no curve for that year");
          return;
        }
        res.setHeader("content-type", "text/csv");
        res.end(curveCsv);
        return;
      }
      if (path === "fredgraph.csv?id=T10YIE") {
        res.setHeader("content-type", "text/csv");
        res.end(STUB_T10YIE_CSV);
        return;
      }
      if (path === "fredgraph.csv?id=GDPC1") {
        res.setHeader("content-type", "text/csv");
        res.end(gdpc1Csv);
        return;
      }
      if (path === "fredgraph.csv?id=M2SL") {
        res.setHeader("content-type", "text/csv");
        res.end(STUB_M2SL_CSV);
        return;
      }
      res.statusCode = 404;
      res.end("no such stub");
    };
    if (held.has(path)) {
      waiting.push(serve);
      return;
    }
    serve();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseURL: `http://127.0.0.1:${port}`,
    notesNov2026,
    totalNov2026,
    hits,
    urls,
    releaseAll: () => {
      held.clear();
      const pending = waiting;
      waiting = [];
      for (const serve of pending) serve();
    },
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
  const { port } = probe.address() as AddressInfo;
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
  let stubHits: Record<string, number> = {};
  let stubUrls: Record<string, string> = {};

  test.beforeAll(async () => {
    // Set timeout for this hook: the UI server takes a while to boot.
    test.setTimeout(120_000);
    const stub = await startRatesStub();
    closeStub = stub.close;
    notesNov2026 = stub.notesNov2026;
    totalNov2026 = stub.totalNov2026;
    stubHits = stub.hits;
    stubUrls = stub.urls;
    broker = await startMockSomaBroker();
    closeBroker = broker.close;
    process.env.FT_HOMEPAGE_API_KEY = "e2e-fixture-key";
    ui = await startMockUiServer(broker.address, {
      FREE_RATES_NYFED_URL: stub.baseURL,
      FREE_RATES_FISCAL_URL: stub.baseURL,
      FREE_RATES_TREASURY_URL: stub.baseURL,
      FREE_RATES_FRED_URL: stub.baseURL,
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

  /** A UI server with a failing feed: no broker, a 500 Fiscal series, a
   * 500 NY Fed series, dropped stub paths, or held-back stub paths. */
  async function startFailingStack(options: {
    brokerDown?: boolean;
    failFiscal?: boolean;
    failNyfed?: boolean;
    drop?: string[];
    hold?: string[];
  }): Promise<{
    ui: MockUiServer;
    stub: RatesStub;
    close: () => Promise<void>;
  }> {
    const stub = await startRatesStub({
      failFiscal: options.failFiscal ?? false,
      failNyfed: options.failNyfed ?? false,
      drop: options.drop ?? [],
      hold: options.hold ?? [],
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
      FREE_RATES_TREASURY_URL: stub.baseURL,
      FREE_RATES_FRED_URL: stub.baseURL,
    });
    return {
      ui: failing,
      stub,
      close: async () => {
        await failing.close();
        await closeMockBroker?.();
        await stub.close();
      },
    };
  }

  /** US-509: the stub Treasury line, worked out in the spec from the
   * same stub rows the server reads. */
  function expectedTreasuryLine(): YieldLine {
    const rows = STUB_T3_ROWS.filter((r) => r.record_date === "2026-11-30");
    const holdings = mspdSecurities(rows);
    if (!holdings) throw new Error("stub table_3 unusable");
    const line = projectYield(holdings, "2026-11-30", STUB_CURVE_YIELDS);
    if (!line) throw new Error("stub treasury line null");
    return line;
  }

  /** US-509: the stub Fed holdings at `fedWeek`, from the fixture trades
   * the mock broker serves: priced lots still held, like the server's
   * latestHoldings (the fixture has one lot per CUSIP and no sales),
   * sorted by CUSIP as the server sorts them, so the sums add in the
   * same order. */
  function expectedFedHoldings(fedWeek: string) {
    const scoped = new Set(["TBILL", "TREASURY_NOTE", "TREASURY_BOND"]);
    const out: {
      cusip: string;
      face: number;
      yieldPct: number;
      issueDate: string;
      maturityDate: string;
    }[] = [];
    for (const t of SOMA_BOOK_YIELD_E2E_TRADES) {
      if (!scoped.has(t.productType)) continue;
      if (!t.tradeDate || t.tradeDate > fedWeek) continue;
      if (!t.maturityDate || t.maturityDate <= fedWeek) continue;
      if (!t.cusip || !t.issueDate || t.quantity === null) continue;
      const yieldPct = purchaseYield({
        tradeDate: t.tradeDate,
        transactionType: t.transactionType,
        productType: t.productType,
        cusip: t.cusip,
        maturityDate: t.maturityDate,
        issueDate: t.issueDate,
        couponPct: t.couponPct,
        price: t.price,
        quantity: t.quantity,
      });
      if (yieldPct === null) continue;
      out.push({
        cusip: t.cusip,
        face: Math.abs(Number(t.quantity)),
        yieldPct,
        issueDate: t.issueDate,
        maturityDate: t.maturityDate,
      });
    }
    out.sort((a, b) => (a.cusip < b.cusip ? -1 : a.cusip > b.cusip ? 1 : 0));
    return out;
  }

  /** US-509: the stub Fed line at `fedWeek`. */
  function expectedFedLine(fedWeek: string): YieldLine {
    const line = projectYield(
      expectedFedHoldings(fedWeek),
      fedWeek,
      STUB_CURVE_YIELDS
    );
    if (!line) throw new Error("stub fed line null");
    return line;
  }

  /** The last day of `month` ("YYYY-MM"), ISO. */
  function monthEndOf(month: string): string {
    return new Date(
      Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)
    )
      .toISOString()
      .slice(0, 10);
  }

  /** US-509: the stub interest figures, from the stub face, the stub
   * rates and the Treasury line. */
  function expectedInterest(treasuryLine: YieldLine) {
    const months = stubFaceMonths();
    const face = months.map(({ month, bills, notes, bonds }) => ({
      month,
      face: (bills + notes + bonds) * 1e6,
    }));
    const rates = months.map(({ month }) => ({
      date: monthEndOf(month),
      pct: stubMarketableRate(month),
    }));
    const history = interestHistory(face, rates);
    const now = history[history.length - 1];
    const faceNow = face.find((f) => f.month === now.month)?.face as number;
    const projection = interestProjection(now, treasuryLine, faceNow);
    const needed = gdpGrowthNeeded(projection, 2.17);
    const gdp = gdpFourQuarterGrowth(
      STUB_GDPC1.map(([date, pct]) => ({ date, pct }))
    );
    return { history, now, faceNow, projection, needed, gdp };
  }

  /** US-513: the stub interest for each published debt path, worked out
   * in the spec from the same stub rows the server reads: the September
   * 2036 row the table must show. */
  function expectedPaths(treasuryLine: YieldLine) {
    const { now, faceNow } = expectedInterest(treasuryLine);
    const rows = STUB_T3_ROWS.filter((r) => r.record_date === "2026-11-30");
    const holdings = mspdSecurities(rows);
    if (!holdings) throw new Error("stub table_3 unusable");
    const atSep2036 = (
      projection: { month: string; dollars: number; face?: number }[]
    ) => {
      const t = projection.findIndex((p) => p.month === "2036-09");
      const face = projection[t].face as number;
      const dollars = projection[t].dollars;
      return {
        debtGrowthPct: (Math.pow(face / faceNow, 12 / t) - 1) * 100,
        dollars,
        neededPct: (Math.pow(dollars / now.dollars, 12 / t) / 1.0217 - 1) * 100,
      };
    };
    const threePct = expectedInterest(treasuryLine).projection;
    return {
      threePct: atSep2036(threePct),
      sourced: DEBT_PATHS.map((path) => {
        const growth = monthlyGrowthPath(path, "2026-11");
        if (!growth) throw new Error(`no growth for ${path.key}`);
        const line = projectYield(
          holdings,
          "2026-11-30",
          STUB_CURVE_YIELDS,
          growth
        );
        if (!line) throw new Error(`no line for ${path.key}`);
        const projection = interestProjection(now, line, faceNow, growth);
        return {
          path,
          projection,
          needed: gdpGrowthNeeded(projection, 2.17),
          at: atSep2036(projection),
        };
      }),
    };
  }

  /** US-509: a headline figure by its visible label. */
  function figureByLabel(
    section: ReturnType<Page["getByRole"]>,
    label: string | RegExp
  ) {
    return section.locator(".headline", { hasText: label }).locator(".figure");
  }

  /** US-511: a milestone label naming its yield, as the card shows it. */
  function halfwayLabel(timeWho: string, line: YieldLine): string {
    const start = line.points[0].pct;
    return (
      `for ${timeWho} to reach ` +
      `${((start + line.terminalPct) / 2).toFixed(2)}%, ` +
      `halfway from ${start.toFixed(2)}% today`
    );
  }

  /** US-511: the within-0.25 label for a line, as the card shows it. */
  function withinLabel(timeWho: string, line: YieldLine): string {
    const start = line.points[0].pct;
    if (Math.abs(line.terminalPct - start) <= 0.25) {
      return `for ${timeWho} to get within 0.25 points`;
    }
    const target =
      line.terminalPct > start
        ? line.terminalPct - 0.25
        : line.terminalPct + 0.25;
    return (
      `for ${timeWho} to reach ${target.toFixed(2)}%, ` +
      `within 0.25 points of the end`
    );
  }

  /** US-509: a drawn plot's traces by testid: names, points and dashes. */
  async function plotOf(
    page: Page,
    testid: string
  ): Promise<
    { name: string; x: (string | number)[]; y: number[]; dash: string | null }[]
  > {
    return page.getByTestId(testid).evaluate((el: any) =>
      (el.data as any[]).map((t) => ({
        name: t.name as string,
        x: t.x as (string | number)[],
        y: t.y as number[],
        dash: (t.line?.dash as string | undefined) ?? null,
      }))
    );
  }

  /** US-509: the page with both new cards' charts drawn, at `width` px.
   * US-515: `plots` narrows the wait for the drop tests, whose missing
   * source leaves a chart out. */
  async function openNewCards(
    server: MockUiServer,
    browser: Browser,
    width: number,
    route = `/free/treasury-book-yield?asOf=${PINNED_AS_OF}`,
    plots: string[] = [
      "projection-plot",
      "interest-plot",
      "gdp-plot",
      "new-money-plot",
    ]
  ): Promise<{ page: Page; close: () => Promise<void> }> {
    const held = await signedOutPage(
      server,
      browser,
      width,
      width < 480 ? 812 : 800
    );
    await held.page.goto(route);
    for (const testid of plots) {
      await expect(held.page.getByTestId(testid)).toHaveClass(
        /js-plotly-plot/,
        { timeout: 60_000 }
      );
    }
    return held;
  }

  /** US-509: an ISO date shifted by whole calendar months. */
  function addMonths(iso: string, months: number): string {
    const [y, m, d] = iso.split("-").map(Number);
    const total = m - 1 + months;
    const year = y + Math.floor(total / 12);
    const month = ((total % 12) + 12) % 12;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${year}-${pad(month + 1)}-${pad(Math.min(d, last))}`;
  }

  /** US-509: dollars a year as the interest card shows them. */
  function trillionsText(dollars: number): string {
    return `$${(dollars / 1e12).toFixed(2)} trillion`;
  }

  /** US-509: years as the yield card shows them. */
  function yearsText(years: number | null): string {
    return years === null ? "more than 30 years" : `${years.toFixed(1)} years`;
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
        // US-509: both Fed cards show the error, and only they do; the
        // interest card needs no search, so it still draws.
        const projection = held.page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        await expect(projection).toContainText(
          "Unavailable: where both yields end up could not be loaded."
        );
        await expect(held.page.getByText("could not be loaded")).toHaveCount(2);
        const interest = held.page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(interest.getByTestId("interest-plot")).toBeVisible({
          timeout: 60_000,
        });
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
          await expect(label).toHaveCount(1);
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

  test("US-509 metric 2: the yield card shows both 30-year lines, both terminal levels, the six figures, the assumptions and the dates", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await openNewCards(ui!, browser, 1280);
    try {
      const traces = await plotOf(page, "projection-plot");
      expect(traces.map((t) => t.name)).toEqual([
        SOMA_PROJECTION_LINE_NAMES.treasury,
        SOMA_PROJECTION_LINE_NAMES.treasuryLevel,
        SOMA_PROJECTION_LINE_NAMES.fed,
        SOMA_PROJECTION_LINE_NAMES.fedLevel,
      ]);
      const treasury = traces[0];
      const fed = traces[2];
      expect(treasury.x).toHaveLength(361);
      expect(treasury.x[0]).toBe("2026-11-30");
      expect(treasury.x[360]).toBe("2056-11-30");
      expect(fed.x).toHaveLength(361);
      const fedWeek = fed.x[0] as string;
      expect(fed.x[360]).toBe(addMonths(fedWeek, 360));
      expect(traces[1].dash).toBe("dot");
      expect(traces[3].dash).toBe("dot");

      // Worked out in the spec from the same stub rows, curve and
      // fixture trades the server read: exact, whatever day it runs.
      const expectedTreasury = expectedTreasuryLine();
      const expectedFed = expectedFedLine(fedWeek);
      expect(traces[1].y).toEqual([
        expectedTreasury.terminalPct,
        expectedTreasury.terminalPct,
      ]);
      expect(traces[3].y).toEqual([
        expectedFed.terminalPct,
        expectedFed.terminalPct,
      ]);
      // By hand: (500000 x 4.90 + 300000 x 4.70 + 150000 x 4.30) / 950000.
      expect(expectedTreasury.terminalPct).toBeCloseTo(4.7421, 4);

      const section = page.getByRole("region", {
        name: SOMA_PROJECTION_REGION,
      });
      await expect(
        figureByLabel(
          section,
          "terminal book yield, the Fed's bills, notes and bonds"
        )
      ).toHaveText(`${expectedFed.terminalPct.toFixed(2)}%`);
      await expect(
        figureByLabel(section, halfwayLabel("the Fed", expectedFed))
      ).toHaveText(yearsText(expectedFed.halfwayYears));
      await expect(
        figureByLabel(section, withinLabel("the Fed", expectedFed))
      ).toHaveText(yearsText(expectedFed.within025Years));
      await expect(
        figureByLabel(
          section,
          "terminal book yield, all Treasury marketable debt"
        )
      ).toHaveText("4.74%");
      await expect(
        figureByLabel(
          section,
          "terminal book yield, all Treasury marketable debt"
        )
      ).toHaveText(`${expectedTreasury.terminalPct.toFixed(2)}%`);
      await expect(
        figureByLabel(section, halfwayLabel("Treasury debt", expectedTreasury))
      ).toHaveText(yearsText(expectedTreasury.halfwayYears));
      await expect(
        figureByLabel(section, withinLabel("Treasury debt", expectedTreasury))
      ).toHaveText(yearsText(expectedTreasury.within025Years));
      // US-511 (R1): one list named by its own heading, holding its texts.
      const assumptions = section.getByRole("list", { name: "Assumptions" });
      await expect(assumptions).toHaveCount(1);
      for (const assumption of SOMA_PROJECTION_ASSUMPTIONS) {
        await expect(assumptions).toContainText(assumption);
      }
      await expect(section).toContainText(`week of ${weekLabel(fedWeek)}`);
      await expect(section).toContainText("Nov 30, 2026");
      await expect(section).toContainText("Dec 28, 2026");
      // The design's figure groups and chart key.
      await expect(
        section.getByRole("heading", {
          name: SOMA_PROJECTION_GROUP_NAMES.fed,
        })
      ).toBeVisible();
      await expect(
        section.getByRole("heading", {
          name: SOMA_PROJECTION_GROUP_NAMES.treasury,
        })
      ).toBeVisible();
      const key = section.getByTestId("projection-key");
      for (const entry of SOMA_PROJECTION_KEY) {
        await expect(key).toContainText(entry.name);
      }

      // Guardrail 3 (R11): every new source was read from the stub.
      for (const path of [
        "mspd_table_3_market",
        "mspd_table_1",
        "daily-treasury-rates.csv",
        "fredgraph.csv?id=T10YIE",
        "fredgraph.csv?id=GDPC1",
        "fredgraph.csv?id=M2SL",
      ]) {
        expect(stubHits[path] ?? 0, `${path} hit`).toBeGreaterThan(0);
      }
    } finally {
      await close();
    }
  });

  test("US-509 metric 2: the interest card shows 20 solid years meeting 30 dashed ones, the small chart, the figures, the notes and the dates", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await openNewCards(ui!, browser, 1280);
    try {
      const traces = await plotOf(page, "interest-plot");
      expect(traces.map((t) => t.name)).toEqual([
        SOMA_INTEREST_LINE_NAMES.history,
        SOMA_INTEREST_LINE_NAMES.projected,
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ]);
      const history = traces[0];
      const projected = traces[1];
      expect(history.dash).toBeNull();
      expect(projected.dash).toBe("dash");
      expect(history.x).toHaveLength(240);
      expect(history.x[history.x.length - 1]).toBe("2026-11");
      expect(projected.x).toHaveLength(361);
      expect(projected.x[0]).toBe(history.x[history.x.length - 1]);
      expect(projected.y[0]).toBe(history.y[history.y.length - 1]);
      // US-513: each sourced line stops at its source's last month.
      expect(traces[2].x[traces[2].x.length - 1]).toBe("2056-09");
      expect(traces[3].x[traces[3].x.length - 1]).toBe("2056-09");
      expect(traces[4].x[traces[4].x.length - 1]).toBe("2036-09");
      expect(traces[2].x).toHaveLength(359);
      expect(traces[3].x).toHaveLength(359);
      expect(traces[4].x).toHaveLength(119);

      const gdp = await plotOf(page, "gdp-plot");
      expect(gdp.map((t) => t.name)).toEqual([
        SOMA_INTEREST_LINE_NAMES.needed,
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
        SOMA_INTEREST_LINE_NAMES.gdp,
      ]);
      expect(gdp[0].x).toHaveLength(30);
      expect(gdp[1].x).toHaveLength(29);
      expect(gdp[2].x).toHaveLength(29);
      expect(gdp[3].x).toHaveLength(9);
      expect(gdp[4].dash).toBe("dot");

      const expected = expectedInterest(expectedTreasuryLine());
      expect(expected.history).toHaveLength(240);
      const section = page.getByRole("region", { name: SOMA_INTEREST_REGION });
      await expect(figureByLabel(section, "a year's interest now")).toHaveText(
        "$1.08 trillion"
      );
      await expect(figureByLabel(section, "a year's interest now")).toHaveText(
        trillionsText(expected.now.dollars)
      );
      await expect(
        figureByLabel(section, "a year's interest in 10 years")
      ).toHaveText(trillionsText(expected.projection[120].dollars));
      for (const years of [5, 10, 30]) {
        const pct = expected.needed.find((p) => p.years === years)
          ?.pct as number;
        await expect(
          figureByLabel(
            section,
            `real GDP growth needed a year over the next ${years} years`
          )
        ).toHaveText(`${pct.toFixed(1)}%`);
      }
      await expect(
        figureByLabel(section, "real GDP growth over the last four quarters")
      ).toHaveText("2.3%");
      await expect(section).toContainText(TREASURY_INTEREST_NOTES.budget);
      await expect(section).toContainText(TREASURY_INTEREST_NOTES.rate);
      await expect(section).toContainText(TREASURY_INTEREST_NOTES.leftOut);
      await expect(section).toContainText(
        "Expected inflation is 2.17% a year (FRED T10YIE, Dec 28, 2026); " +
          "it is taken off because interest is in ordinary dollars."
      );
      // US-511 (R1): one list named by its own heading, holding its texts.
      const assumptions = section.getByRole("list", { name: "Assumptions" });
      await expect(assumptions).toHaveCount(1);
      for (const assumption of SOMA_INTEREST_ASSUMPTIONS) {
        await expect(assumptions).toContainText(assumption);
      }
      // US-515: the four new-money lines, with the stub's figures.
      const stubGdp = gdpFourQuarterGrowth(
        STUB_GDPC1.map(([date, pct]) => ({ date, pct }))
      );
      for (const assumption of newMoneyAssumptions(
        stubGdp?.pct as number,
        2.17
      )) {
        await expect(assumptions).toContainText(assumption);
      }
      // The design's chart headings and keys.
      for (const text of [
        SOMA_INTEREST_MAIN_TITLE,
        SOMA_INTEREST_MAIN_SUB,
        SOMA_GDP_TITLE,
        SOMA_GDP_SUB,
      ]) {
        await expect(section).toContainText(text);
      }
      const mainKey = section.getByTestId("interest-key");
      for (const entry of SOMA_INTEREST_MAIN_KEY) {
        await expect(mainKey).toContainText(entry.name);
      }
      const gdpKey = section.getByTestId("gdp-key");
      for (const entry of SOMA_GDP_KEY) {
        await expect(gdpKey).toContainText(entry.name);
      }
      // US-513: both keys name the three published paths too.
      for (const name of [
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ]) {
        await expect(mainKey).toContainText(name);
        await expect(gdpKey).toContainText(name);
      }
      // The average-rate request reaches back 21 years, and the stub
      // honours its date filter, so the 240 points above prove it.
      expect(stubUrls["avg_interest_rates"]).toContain(
        `record_date:gte:${new Date().getUTCFullYear() - 21}-`
      );
      await expect(section).toContainText("November 2026");
      await expect(section).toContainText("Q3 2026");
    } finally {
      await close();
    }
  });

  test("US-513 metric 5: the table compares the four debt paths at September 2036, with working source links", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await openNewCards(ui!, browser, 1280);
    try {
      const section = page.getByRole("region", { name: SOMA_INTEREST_REGION });
      const table = section.getByTestId("debt-paths-table");
      await expect(table).toBeVisible({ timeout: 60_000 });
      await expect(table.locator("tbody tr")).toHaveCount(4);

      // Each September 2036 cell equals the value worked out in the spec
      // from the same stub rows the server read.
      const expected = expectedPaths(expectedTreasuryLine());
      const names = ["3% a year", "CBO", "Penn Wharton", "House plan"];
      const rows = [expected.threePct, ...expected.sourced.map((s) => s.at)];
      for (let i = 0; i < 4; i++) {
        const row = table.locator("tbody tr").nth(i);
        await expect(row).toContainText(names[i]);
        const cells = row.locator("td");
        await expect(cells.nth(0)).toHaveText(
          `${rows[i].debtGrowthPct.toFixed(1)}%`
        );
        // US-515: the dollar text node is unchanged; the % of M2 sits in
        // its own small line underneath.
        const dollarText = await cells
          .nth(1)
          .evaluate((el) => el.firstChild?.textContent?.trim() ?? "");
        expect(dollarText).toBe(trillionsText(rows[i].dollars));
        await expect(cells.nth(1)).toContainText(
          `${((rows[i].dollars / STUB_M2_DOLLARS) * 100).toFixed(1)}% of M2`
        );
        await expect(cells.nth(2)).toHaveText(
          `${rows[i].neededPct.toFixed(1)}%`
        );
      }

      // Each source is found the way a user finds it: a link with its
      // publication month, opening in a new tab.
      const months = ["Feb 2026", "Dec 2026", "Jul 2026"];
      for (let i = 0; i < 3; i++) {
        const link = table.getByRole("link", {
          name: new RegExp(names[i + 1]),
        });
        await expect(link).toHaveAttribute(
          "href",
          expected.sourced[i].path.url
        );
        await expect(link).toHaveAttribute("target", "_blank");
        expect(expected.sourced[i].path.url).toMatch(/^https:\/\//);
        await expect(table.locator("tbody tr").nth(i + 1)).toContainText(
          months[i]
        );
      }
    } finally {
      await close();
    }
  });

  test("US-515 metric 2: the new-money chart, key, table, 2036 cell and M2 caption", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const { page, close } = await openNewCards(ui!, browser, 1280);
    try {
      const section = page.getByRole("region", { name: SOMA_INTEREST_REGION });
      await expect(
        section.getByRole("heading", { name: SOMA_NEW_MONEY_TITLE })
      ).toBeVisible();
      await expect(section).toContainText(SOMA_NEW_MONEY_SUB);
      // US-517: the lead above the table and the right axis say the
      // amounts are for one year; the left axis keeps its wording.
      await expect(section.getByTestId("new-money-table-lead")).toHaveText(
        "One year's new money at each date, in dollars and as a share of today's M2."
      );
      const axisTitles = await page
        .getByTestId("new-money-plot")
        .evaluate((el: any) => ({
          y: el._fullLayout.yaxis.title.text as string,
          y2: el._fullLayout.yaxis2.title.text as string,
        }));
      expect(axisTitles.y).toBe("$ trillions a year");
      expect(axisTitles.y2).toBe("% of today's M2, a year");

      // The chart's four lines, each stopping where its path stops.
      const traces = await plotOf(page, "new-money-plot");
      expect(traces.map((t) => t.name)).toEqual([
        "Debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
        "",
      ]);
      expect(traces.map((t) => t.dash)).toEqual([
        null,
        "dashdot",
        "longdash",
        "longdashdot",
        null,
      ]);
      expect(traces[0].x).toHaveLength(361);
      expect(traces[1].x).toHaveLength(359);
      expect(traces[2].x).toHaveLength(359);
      expect(traces[3].x).toHaveLength(119);
      expect(traces[0].x[traces[0].x.length - 1]).toBe("2056-11");
      expect(traces[1].x[traces[1].x.length - 1]).toBe("2056-09");
      expect(traces[3].x[traces[3].x.length - 1]).toBe("2036-09");

      // Two points equal the values worked out in the spec from the
      // same stub rows the server read.
      const treasury = expectedTreasuryLine();
      const expected = expectedInterest(treasury);
      const gdpPct = expected.gdp?.pct as number;
      const money3 = newMoneyNeeded(expected.projection, gdpPct, 2.17);
      for (const t of [58, 118]) {
        expect(traces[0].y[t]).toBeCloseTo(money3[t].dollars / 1e12, 9);
      }
      const paths = expectedPaths(treasury);
      const moneyCbo = newMoneyNeeded(
        paths.sourced[0].projection,
        gdpPct,
        2.17
      );
      for (const t of [58, 118]) {
        expect(traces[1].y[t]).toBeCloseTo(moneyCbo[t].dollars / 1e12, 9);
      }
      // The right axis draws: the y2 ticks share the y layer.
      // Both axes draw with their spelled-out labels: dollars left, %
      // of M2 right.
      const ticks = await page.getByTestId("new-money-plot").evaluate((el) => ({
        y: [...el.querySelectorAll(".yaxislayer-above .ytick text")].map(
          (t) => t.textContent
        ),
        y2: [...el.querySelectorAll(".y2tick text")].map((t) => t.textContent),
      }));
      expect(ticks.y.length).toBeGreaterThan(0);
      expect(ticks.y2.length).toBeGreaterThan(0);
      expect(ticks.y[0]).toBe("$0T");
      expect(ticks.y2[0]).toBe("0%");

      // The key names the same lines in the same order as the GDP key.
      const names = [
        "Debt up 3% a year",
        "CBO, Feb 2026",
        "Penn Wharton, Dec 2026",
        "House plan, Jul 2026",
      ];
      const moneyKey = await section
        .getByTestId("new-money-key")
        .locator("li")
        .allTextContents();
      expect(moneyKey.map((t) => t.trim())).toEqual(names);
      const gdpKeyEntries = await section
        .getByTestId("gdp-key")
        .locator("li")
        .allTextContents();
      expect(gdpKeyEntries.slice(0, 4).map((t) => t.trim())).toEqual(names);

      // The table: the five Septembers, 3% first, dollars with % under.
      expect(NEW_MONEY_TABLE_MONTHS).toEqual([
        "2027-09",
        "2031-09",
        "2036-09",
        "2046-09",
        "2056-09",
      ]);
      const table = section.getByTestId("new-money-table");
      const headers = await table.locator("thead th").allTextContents();
      expect(headers.map((t) => t.trim())).toEqual([
        "Source",
        "Sep 2027",
        "Sep 2031",
        "Sep 2036",
        "Sep 2046",
        "Sep 2056",
      ]);
      await expect(table.locator("tbody tr")).toHaveCount(4);
      await expect(table.locator("tbody tr").nth(0)).toContainText("3% a year");
      const cboCell = table.locator("tbody tr").nth(1).locator("td").nth(2);
      await expect(cboCell).toContainText(trillionsText(moneyCbo[118].dollars));
      await expect(cboCell).toContainText(
        `${((moneyCbo[118].dollars / STUB_M2_DOLLARS) * 100).toFixed(1)}% of M2`
      );
      // Past the House plan's end the cells are dashes.
      const houseRow = table.locator("tbody tr").nth(3);
      await expect(houseRow.locator("td").nth(3)).toHaveText("–");
      await expect(houseRow.locator("td").nth(4)).toHaveText("–");

      // The 2036 "A year's interest" cell keeps its dollars with a % line.
      const debts = section.getByTestId("debt-paths-table");
      const interest = debts.locator("tbody tr").nth(1).locator("td").nth(1);
      await expect(interest).toContainText(
        trillionsText(paths.sourced[0].at.dollars)
      );
      await expect(interest).toContainText("% of M2");

      // The M2 caption shows the stub's value.
      await expect(section).toContainText(
        "M2 was $23.62 trillion in November 2026, up 6.2% over the last 12 months."
      );
    } finally {
      await close();
    }
  });

  test("US-509 metric 2 (R4): two Business dates show the same exact figures", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const labels: (string | RegExp)[] = [
      "terminal book yield, the Fed's bills",
      /for the Fed to reach [\d.]+%, halfway from/,
      /for the Fed to reach [\d.]+%, within 0\.25 points of the end/,
      "terminal book yield, all Treasury",
      /for Treasury debt to reach [\d.]+%, halfway from/,
      /for Treasury debt to reach [\d.]+%, within 0\.25 points of the end/,
    ];
    const interestLabels = [
      "a year's interest now",
      "a year's interest in 10 years",
      "over the next 5 years",
      "over the next 10 years",
      "over the next 30 years",
      "over the last four quarters",
    ];
    const seen: string[][] = [];
    for (const asOf of ["2026-12-23", "2026-11-11"]) {
      const { page, close } = await openNewCards(
        ui!,
        browser,
        1280,
        `/free/treasury-book-yield?asOf=${asOf}`
      );
      try {
        const projection = page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        const interest = page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        const figures: string[] = [];
        for (const label of labels) {
          figures.push(
            (
              (await figureByLabel(projection, label).textContent()) ?? ""
            ).trim()
          );
        }
        for (const label of interestLabels) {
          figures.push(
            ((await figureByLabel(interest, label).textContent()) ?? "").trim()
          );
        }
        // Real figures, not placeholders: each carries a number.
        for (const figure of figures) {
          expect(figure).toMatch(/\d/);
        }
        seen.push(figures);
      } finally {
        await close();
      }
    }
    expect(seen[1]).toEqual(seen[0]);
    // And the exact expected ones, from the Fed line's own start week.
    const { page, close } = await openNewCards(ui!, browser, 1280);
    try {
      const fedWeek = (await plotOf(page, "projection-plot"))[2].x[0] as string;
      const fed = expectedFedLine(fedWeek);
      const treasury = expectedTreasuryLine();
      const interest = expectedInterest(treasury);
      expect(seen[0]).toEqual([
        `${fed.terminalPct.toFixed(2)}%`,
        yearsText(fed.halfwayYears),
        yearsText(fed.within025Years),
        `${treasury.terminalPct.toFixed(2)}%`,
        yearsText(treasury.halfwayYears),
        yearsText(treasury.within025Years),
        trillionsText(interest.now.dollars),
        trillionsText(interest.projection[120].dollars),
        `${interest.needed.find((p) => p.years === 5)?.pct.toFixed(1)}%`,
        `${interest.needed.find((p) => p.years === 10)?.pct.toFixed(1)}%`,
        `${interest.needed.find((p) => p.years === 30)?.pct.toFixed(1)}%`,
        `${interest.gdp?.pct.toFixed(1)}%`,
      ]);
    } finally {
      await close();
    }
  });

  test("US-509 metric 3 (R5): while table_1 is held back the interest card loads and the other cards draw", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ hold: ["mspd_table_1"] });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        // The held source keeps the streamed response open, so the page
        // is read from its first chunk, not from the load event.
        await held.page.goto(`/free/treasury-book-yield?asOf=${PINNED_AS_OF}`, {
          waitUntil: "commit",
        });
        const interest = held.page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(interest).toContainText("Loading the interest cost…");
        stack.stub.releaseAll();
        const projection = held.page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        const section = held.page.getByRole("region", { name: REGION });
        await expect(section.getByTestId("coupon-plot")).toBeVisible({
          timeout: 60_000,
        });
        await expect(
          figureByLabel(projection, "terminal book yield, all Treasury")
        ).toBeVisible({ timeout: 60_000 });
        await expect(
          figureByLabel(interest, "a year's interest now")
        ).toHaveText("$1.08 trillion", { timeout: 60_000 });
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-509 metric 3 (R5): while the curve is held back both new cards load and the first chart draws", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({
      hold: ["daily-treasury-rates.csv"],
    });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        await held.page.goto(`/free/treasury-book-yield?asOf=${PINNED_AS_OF}`, {
          waitUntil: "commit",
        });
        const projection = held.page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        const interest = held.page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(projection).toContainText(
          "Loading where both yields end up…"
        );
        await expect(interest).toContainText("Loading the interest cost…");
        stack.stub.releaseAll();
        const section = held.page.getByRole("region", { name: REGION });
        await expect(section.getByTestId("coupon-plot")).toBeVisible({
          timeout: 60_000,
        });
        await expect(
          figureByLabel(projection, "terminal book yield, all Treasury")
        ).toHaveText("4.74%", { timeout: 60_000 });
        await expect(
          figureByLabel(interest, "a year's interest now")
        ).toHaveText("$1.08 trillion", { timeout: 60_000 });
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-509 metric 3 (R6): without the curve both new cards show a message and no figure, and the first chart draws", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({
      drop: ["daily-treasury-rates.csv"],
    });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        await held.page.goto(`/free/treasury-book-yield?asOf=${PINNED_AS_OF}`);
        const projection = held.page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        const interest = held.page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(projection).toContainText(
          "Unavailable: where both yields end up could not be loaded.",
          { timeout: 60_000 }
        );
        await expect(interest).toContainText(
          "Unavailable: the interest cost could not be loaded."
        );
        for (const card of [projection, interest]) {
          expect(await card.textContent()).not.toMatch(/\d%/);
          expect(await card.textContent()).not.toMatch(/\$\d/);
        }
        const section = held.page.getByRole("region", { name: REGION });
        await expect(section.getByTestId("coupon-plot")).toBeVisible({
          timeout: 60_000,
        });
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-509 metric 3 (R6): without table_1 only the interest card shows its message", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ drop: ["mspd_table_1"] });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        const page = held.page;
        await page.goto(`/free/treasury-book-yield?asOf=${PINNED_AS_OF}`);
        const interest = page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(page.getByTestId("interest-plot")).toHaveCount(0);
        await expect(interest).toContainText(
          "Unavailable: the interest cost could not be loaded."
        );
        expect(await interest.textContent()).not.toMatch(/\d%/);
        const projection = page.getByRole("region", {
          name: SOMA_PROJECTION_REGION,
        });
        await expect(
          figureByLabel(projection, "terminal book yield, all Treasury")
        ).toHaveText("4.74%");
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-509 metric 3 (R6): without GDPC1 the interest card draws, leaving out only the level, its figure, and saying so", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({ drop: ["fredgraph.csv?id=GDPC1"] });
    try {
      const { page, close } = await openNewCards(
        stack.ui,
        browser,
        1280,
        `/free/treasury-book-yield?asOf=${PINNED_AS_OF}`,
        ["projection-plot", "interest-plot", "gdp-plot"]
      );
      try {
        const interest = page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(
          figureByLabel(interest, "a year's interest now")
        ).toHaveText("$1.08 trillion");
        const gdp = await plotOf(page, "gdp-plot");
        expect(gdp.map((t) => t.name)).toEqual([
          SOMA_INTEREST_LINE_NAMES.needed,
          "CBO, Feb 2026",
          "Penn Wharton, Dec 2026",
          "House plan, Jul 2026",
        ]);
        await expect(
          interest.locator(".headline", {
            hasText: "real GDP growth over the last four quarters",
          })
        ).toHaveCount(0);
        await expect(interest).toContainText(TREASURY_INTEREST_NO_GDP);
        // US-515: the new-money chart and table are left out too, and
        // the assumptions list is the base list alone.
        await expect(page.getByTestId("new-money-plot")).toHaveCount(0);
        await expect(page.getByTestId("new-money-table")).toHaveCount(0);
        await expect(
          interest.getByRole("heading", { name: SOMA_NEW_MONEY_TITLE })
        ).toHaveCount(0);
        await expect(
          interest.getByRole("list", { name: "Assumptions" }).locator("li")
        ).toHaveCount(SOMA_INTEREST_ASSUMPTIONS.length);
      } finally {
        await close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-509 metric 3 (R6): without T10YIE the interest chart still shows but the growth chart and its figures are left out", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({
      drop: ["fredgraph.csv?id=T10YIE"],
    });
    try {
      const held = await signedOutPage(stack.ui, browser, 1280, 800);
      try {
        await held.page.goto(`/free/treasury-book-yield?asOf=${PINNED_AS_OF}`);
        const interest = held.page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(held.page.getByTestId("interest-plot")).toHaveClass(
          /js-plotly-plot/,
          { timeout: 60_000 }
        );
        await expect(held.page.getByTestId("gdp-plot")).toHaveCount(0);
        await expect(
          figureByLabel(interest, "a year's interest now")
        ).toHaveText("$1.08 trillion");
        await expect(
          interest.locator(".headline", { hasText: "growth needed a year" })
        ).toHaveCount(0);
        await expect(
          figureByLabel(interest, "real GDP growth over the last four quarters")
        ).toHaveText("2.3%");
        await expect(interest).toContainText(TREASURY_INTEREST_NO_INFLATION);
        // US-515: the new-money chart and table are left out too, and
        // the assumptions list is the base list alone.
        await expect(held.page.getByTestId("new-money-plot")).toHaveCount(0);
        await expect(held.page.getByTestId("new-money-table")).toHaveCount(0);
        await expect(
          interest.getByRole("heading", { name: SOMA_NEW_MONEY_TITLE })
        ).toHaveCount(0);
        await expect(
          interest.getByRole("list", { name: "Assumptions" }).locator("li")
        ).toHaveCount(SOMA_INTEREST_ASSUMPTIONS.length);
      } finally {
        await held.close();
      }
    } finally {
      await stack.close();
    }
  });

  test("US-515 metric 3: without M2SL the new-money dollars still show, with no share of M2", async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const stack = await startFailingStack({
      drop: ["fredgraph.csv?id=M2SL"],
    });
    try {
      const { page, close } = await openNewCards(stack.ui, browser, 1280);
      try {
        const interest = page.getByRole("region", {
          name: SOMA_INTEREST_REGION,
        });
        await expect(page.getByTestId("new-money-plot")).toHaveClass(
          /js-plotly-plot/
        );
        const table = page.getByTestId("new-money-table");
        await expect(table).toBeVisible();
        await expect(table.locator("tbody tr")).toHaveCount(4);
        await expect(table).toContainText("trillion");
        await expect(table).not.toContainText("% of M2");
        // US-517: without M2 the table line drops the M2 part.
        await expect(page.getByTestId("new-money-table-lead")).toHaveText(
          "One year's new money at each date, in dollars."
        );
        const debts = page.getByTestId("debt-paths-table");
        await expect(debts).not.toContainText("% of M2");
        await expect(interest).not.toContainText("M2 was $");
        await expect(interest).toContainText(TREASURY_INTEREST_NO_M2);
        // The plot has no y2 axis: only y ticks draw.
        const traces = await plotOf(page, "new-money-plot");
        expect(traces.map((t) => t.name)).toEqual([
          "Debt up 3% a year",
          "CBO, Feb 2026",
          "Penn Wharton, Dec 2026",
          "House plan, Jul 2026",
        ]);
        const ticks = await page
          .getByTestId("new-money-plot")
          .evaluate((el) => ({
            y: el.querySelectorAll(".ytick").length,
            y2: el.querySelectorAll(".y2tick").length,
          }));
        expect(ticks.y).toBeGreaterThan(0);
        expect(ticks.y2).toBe(0);
      } finally {
        await close();
      }
    } finally {
      await stack.close();
    }
  });

  for (const width of [1280, 375]) {
    test(`US-509 metric 4 (R7): at ${width} px both new cards draw with no sideways scroll, no overlapping figures, fitting ticks, and the small chart under the main one`, async ({
      browser,
    }) => {
      test.setTimeout(120_000);
      const { page, close } = await openNewCards(ui!, browser, width);
      try {
        // US-513: the table is drawn before the scroll check runs.
        await expect(page.getByTestId("debt-paths-table")).toBeVisible({
          timeout: 60_000,
        });
        // US-515: so is the new-money table.
        await expect(page.getByTestId("new-money-table")).toBeVisible({
          timeout: 60_000,
        });
        const scroll = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        expect(scroll.scrollWidth, "no sideways scroll").toBeLessThanOrEqual(
          scroll.innerWidth
        );

        // US-511 (R3): each card's assumptions list is bulleted, headed
        // directly above by its own h3, with no sideways scroll (above).
        for (const name of [SOMA_PROJECTION_REGION, SOMA_INTEREST_REGION]) {
          const section = page.getByRole("region", { name });
          const list = section.getByRole("list", { name: "Assumptions" });
          await expect(list, `${name} has one Assumptions list`).toHaveCount(1);
          const first = list.locator("li").first();
          await expect(first, `${name} bullets show`).toHaveCSS(
            "list-style-type",
            "disc"
          );
          await expect(first, `${name} items are list items`).toHaveCSS(
            "display",
            "list-item"
          );
          const placement = (await list.evaluate((el) => {
            const prev = el.previousElementSibling;
            const top = el.getBoundingClientRect().top;
            const bottom = prev?.getBoundingClientRect().bottom;
            return {
              prevTag: prev?.tagName ?? null,
              prevText: (prev?.textContent ?? "").trim(),
              gap: bottom === undefined ? null : top - bottom,
            };
          })) as {
            prevTag: string | null;
            prevText: string;
            gap: number | null;
          };
          expect(placement.prevTag, `${name} heading above the list`).toBe(
            "H3"
          );
          expect(placement.prevText).toBe("Assumptions");
          expect(placement.gap, `${name} heading gap`).not.toBeNull();
          expect(placement.gap as number).toBeGreaterThanOrEqual(0);
          expect(placement.gap as number).toBeLessThan(16);
        }

        const boxes: { text: string; box: Box }[] = [];
        for (const name of [SOMA_PROJECTION_REGION, SOMA_INTEREST_REGION]) {
          const section = page.getByRole("region", { name });
          for (const headline of await section.locator(".headline").all()) {
            const box = await headline.boundingBox();
            if (!box) throw new Error(`no box for a headline in ${name}`);
            boxes.push({
              text: ((await headline.textContent()) ?? name).slice(0, 40),
              box,
            });
          }
        }
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            expect(
              overlaps(boxes[i].box, boxes[j].box),
              `${boxes[i].text} overlaps ${boxes[j].text}`
            ).toBe(false);
          }
        }

        for (const testid of [
          "projection-plot",
          "interest-plot",
          "gdp-plot",
          "new-money-plot",
        ]) {
          const verdict = (await page
            .getByTestId(testid)
            .evaluate((el: any) => {
              const plot = el.getBoundingClientRect();
              const ticks = [
                ...el.querySelectorAll(
                  ".yaxislayer-above text, .xaxislayer-above text"
                ),
              ].map((t: any) => {
                const r = t.getBoundingClientRect();
                return { x: r.x, y: r.y, width: r.width, height: r.height };
              });
              return {
                plot: {
                  x: plot.x,
                  y: plot.y,
                  width: plot.width,
                  height: plot.height,
                },
                ticks,
              };
            })) as { plot: Box; ticks: Box[] };
          expect(verdict.ticks.length, `${testid} has ticks`).toBeGreaterThan(
            0
          );
          for (const tick of verdict.ticks) {
            expect(
              tick.x,
              `${testid}: tick inside the chart`
            ).toBeGreaterThanOrEqual(verdict.plot.x - 1);
            expect(tick.x + tick.width).toBeLessThanOrEqual(
              verdict.plot.x + verdict.plot.width + 1
            );
          }
        }

        if (width < 480) {
          const main = await page.getByTestId("interest-plot").boundingBox();
          const small = await page.getByTestId("gdp-plot").boundingBox();
          if (!main || !small) throw new Error("no box for an interest chart");
          expect(
            small.y,
            "the small chart sits under the main one"
          ).toBeGreaterThanOrEqual(main.y + main.height - 1);
          // US-515: the new-money chart sits under the small one, and
          // its table scrolls inside its own box.
          const money = await page.getByTestId("new-money-plot").boundingBox();
          if (!money) throw new Error("no box for the new-money chart");
          expect(
            money.y,
            "the new-money chart sits under the small one"
          ).toBeGreaterThanOrEqual(small.y + small.height - 1);
          const overflow = await page
            .getByTestId("new-money-table")
            .evaluate(
              (el) =>
                getComputedStyle(el.parentElement as HTMLElement).overflowX
            );
          expect(overflow).toBe("auto");
          // US-515: the new-money cells never wrap: the box scrolls instead.
          const wrapping = await page
            .getByTestId("new-money-table")
            .evaluate((el) =>
              [...el.querySelectorAll("th, td")].map(
                (cell) => getComputedStyle(cell).whiteSpace
              )
            );
          expect(wrapping.length).toBeGreaterThan(0);
          expect(new Set(wrapping)).toEqual(new Set(["nowrap"]));
          // US-515: no new-money cell is wider inside than its column:
          // with nowrap, overflowing text would run into its neighbour.
          const cells = await page
            .getByTestId("new-money-table")
            .evaluate((el) =>
              [...el.querySelectorAll("th, td")].map((cell) => ({
                text: (cell.textContent ?? "").slice(0, 40),
                scrollWidth: cell.scrollWidth,
                clientWidth: cell.clientWidth,
              }))
            );
          expect(cells.length).toBeGreaterThan(0);
          for (const cell of cells) {
            expect(
              cell.scrollWidth,
              `"${cell.text}" fits inside its column`
            ).toBeLessThanOrEqual(cell.clientWidth);
          }
        }

        // US-517: the hover box fits inside the chart near 2035 and
        // near 2055, at both widths: the x comes from the plot's own
        // axis, not a hard-coded fraction. Re-measured on each try, as
        // in US-337: Plotly throttles hover, so the label can follow
        // the move.
        const moneyPlot = page.getByTestId("new-money-plot");
        await moneyPlot.scrollIntoViewIfNeeded();
        // Mid-year dates: at 375 px a month is about a pixel, so a
        // January target could snap to the December before it.
        for (const [iso, year] of [
          ["2035-06-01", "2035"],
          ["2055-06-01", "2055"],
        ] as const) {
          await expect(async () => {
            const at = await moneyPlot.evaluate((el: any, date: string) => {
              const plot = el.getBoundingClientRect();
              const xa = el._fullLayout.xaxis;
              const ya = el._fullLayout.yaxis;
              return {
                plot: {
                  x: plot.x,
                  y: plot.y,
                  width: plot.width,
                  height: plot.height,
                },
                x: plot.x + xa._offset + xa.d2p(date),
                y: plot.y + ya._offset + ya._length * 0.5,
              };
            }, iso);
            await page.mouse.move(at.x, at.y);
            const label = moneyPlot.locator(".hoverlayer .legend");
            const box = await label.boundingBox();
            if (!box) throw new Error(`no hover box near ${year} on the chart`);
            expect(
              box.x,
              `hover box near ${year} starts at or right of the plot's left edge`
            ).toBeGreaterThanOrEqual(at.plot.x - 1);
            expect(
              box.x + box.width,
              `hover box near ${year} ends at or left of the plot's right edge`
            ).toBeLessThanOrEqual(at.plot.x + at.plot.width + 1);
            // The box shows the year hovered and the yearly wording.
            const text = (await label.textContent()) ?? "";
            expect(text, `hover box near ${year} shows that year`).toContain(
              year
            );
            expect(
              text,
              `hover box near ${year} names a dollar line`
            ).toContain("CBO: $");
            expect(text, `hover box near ${year} says a year`).toContain(
              "T/yr, "
            );
            expect(text, `hover box near ${year} shares M2`).toMatch(/% M2/);
            expect(
              text,
              `hover box near ${year} has none of the old wording`
            ).not.toContain("% of M2");
          }).toPass({ timeout: 20_000 });
        }
        await page.mouse.move(0, 0);

        // US-517: the longer right axis title still fits inside the chart.
        const y2fit = await moneyPlot.evaluate((el: any) => {
          const plot = el.getBoundingClientRect();
          const title = el.querySelector(".g-y2title text");
          const box = title?.getBoundingClientRect();
          return {
            plot: { x: plot.x, width: plot.width },
            title: box ? { x: box.x, width: box.width } : null,
          };
        });
        expect(y2fit.title, "the right axis title draws").not.toBeNull();
        const y2box = y2fit.title as { x: number; width: number };
        expect(
          y2box.x,
          "right axis title starts inside the chart"
        ).toBeGreaterThanOrEqual(y2fit.plot.x - 1);
        expect(
          y2box.x + y2box.width,
          "right axis title ends inside the chart"
        ).toBeLessThanOrEqual(y2fit.plot.x + y2fit.plot.width + 1);

        // US-517: the table line is visible, inside the viewport and
        // above the table. The scroll check above covers sideways scroll.
        const lead = page.getByTestId("new-money-table-lead");
        await expect(lead).toBeVisible();
        const leadBox = await lead.boundingBox();
        const tableBox = await page
          .getByTestId("new-money-table")
          .boundingBox();
        if (!leadBox) throw new Error("no box for the new-money table lead");
        if (!tableBox) throw new Error("no box for the new-money table");
        const viewportWidth = await page.evaluate(() => window.innerWidth);
        expect(
          leadBox.x + leadBox.width,
          "table lead ends inside the viewport"
        ).toBeLessThanOrEqual(viewportWidth);
        expect(
          leadBox.y + leadBox.height,
          "table lead sits above the table"
        ).toBeLessThanOrEqual(tableBox.y + 1);
      } finally {
        await close();
      }
    });
  }
});
