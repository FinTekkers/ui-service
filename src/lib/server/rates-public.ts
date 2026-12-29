/**
 * US-500: /free/treasury-book-yield's public series, read server-side
 * only (US-505 renamed the card's page and widened its lines; US-507
 * swapped the coupon line for the book yield; US-509 added the two
 * projection cards' sources): the New York Fed's EFFR target upper
 * bound (`targetRateTo`), the Treasury Fiscal Data average on Total
 * Marketable debt, the two MSPD debt tables, the Treasury's daily par
 * yield curve, and FRED's T10YIE, GDPC1 and M2SL. All are keyless and
 * free.
 * Each is held in this process:
 *
 * - A request waits at most RATES_TIMEOUT_MS for the body (the six
 *   projection sources wait RATES_PROJECTION_TIMEOUT_MS).
 * - A good copy is served with no fetch for RATES_CACHE_MS (24 h).
 * - After that, each request fetches again; when that fails, the last
 *   good copy is served until it is RATES_STALE_MS old, then nothing.
 * - A failure (throw, timeout, non-2xx, a body over RATES_MAX_BYTES,
 *   not JSON/CSV, or no usable row) is never stored, and never thrown:
 *   the card draws its other lines and names the missing source.
 * - Concurrent requests share one in-flight fetch.
 * - Each series fails on its own: one being null never blanks the other.
 */
import type { RatePoint } from "$lib/free/soma";
import type { CurveYields, MonthValue, MspdRow } from "./bookYieldProjection";

export const NYFED_BASE = "https://markets.newyorkfed.org";
export const FISCAL_BASE = "https://api.fiscaldata.treasury.gov";
export const TREASURY_BASE = "https://home.treasury.gov";
export const FRED_BASE = "https://fred.stlouisfed.org";
export const RATES_TIMEOUT_MS = 5000;
/** What the six projection sources wait for a body: the debt list is
 * slow on a cold server while the SOMA search runs. */
export const RATES_PROJECTION_TIMEOUT_MS = 20_000;
export const RATES_CACHE_MS = 24 * 60 * 60_000;
export const RATES_STALE_MS = 72 * 60 * 60_000;
export const RATES_MAX_BYTES = 2_000_000;

export type FetchImpl = (
  url: string,
  init: { signal: AbortSignal }
) => Promise<Response>;

/** The EFFR search, from January 2019 to `today` (ISO). */
export function nyfedEffrUrl(today: string): string {
  const base = (process.env.FREE_RATES_NYFED_URL?.trim() || NYFED_BASE).replace(
    /\/+$/,
    ""
  );
  return `${base}/api/rates/unsecured/effr/search.json?startDate=2019-01-01&endDate=${today}`;
}

/** US-507: the Fiscal Data row the marketable-debt line reads, defined
 * once: the URL filter and the parse filter below must use this same
 * string. */
export const FISCAL_MARKETABLE_DESC = "Total Marketable";

/** `today` (ISO) minus `years` years (ISO): 29 Feb lands on 28 Feb. */
function yearsAgo(today: string, years: number): string {
  const year = Number(today.slice(0, 4)) - years;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return !leap && today.slice(5) === "02-29"
    ? `${year}-02-28`
    : `${year}${today.slice(4)}`;
}

/** The Fiscal Data average-interest-rates series on Total Marketable
 * debt, the last 21 years: the interest card's 20-year history reads
 * it, and the first chart keeps its own cut at 2019 (soma-book-yield.ts
 * filters there), so it is unchanged. About one row a month, under
 * `page[size]=1000`. */
export function fiscalDebtUrl(today: string): string {
  const base = (
    process.env.FREE_RATES_FISCAL_URL?.trim() || FISCAL_BASE
  ).replace(/\/+$/, "");
  return (
    `${base}/services/api/fiscal_service/v2/accounting/od/avg_interest_rates` +
    `?filter=security_desc:eq:${encodeURIComponent(
      FISCAL_MARKETABLE_DESC
    )},record_date:gte:${yearsAgo(today, 21)}` +
    `&fields=record_date,security_type_desc,security_desc,avg_interest_rate_amt` +
    `&sort=record_date&page[size]=1000`
  );
}

/** US-509: Fiscal Data's base, overridable for e2e like the NY Fed's. */
function fiscalBase(): string {
  return (process.env.FREE_RATES_FISCAL_URL?.trim() || FISCAL_BASE).replace(
    /\/+$/,
    ""
  );
}

/** US-509: MSPD table_3 (security by security), filtered to the last 62
 * days so the latest record_date is in the reply, with only the fields
 * the projection reads. */
export function mspdMarketableUrl(today: string): string {
  const since = new Date(Date.parse(today) - 62 * 24 * 60 * 60_000)
    .toISOString()
    .slice(0, 10);
  return (
    `${fiscalBase()}/services/api/fiscal_service/v1/debt/mspd/mspd_table_3_market` +
    `?filter=record_date:gte:${since}` +
    `&fields=record_date,security_class1_desc,security_class2_desc,issue_date,maturity_date,yield_pct,issued_amt,outstanding_amt` +
    `&sort=-record_date&page[size]=3000`
  );
}

/** US-509: MSPD table_1 (Bills, Notes and Bonds face, monthly), the last
 * 21 years so the 20-year history is covered. */
export function mspdFaceUrl(today: string): string {
  const since = yearsAgo(today, 21);
  return (
    `${fiscalBase()}/services/api/fiscal_service/v1/debt/mspd/mspd_table_1` +
    `?filter=security_type_desc:eq:Marketable,security_class_desc:in:(Bills,Notes,Bonds),record_date:gte:${since}` +
    `&fields=record_date,security_type_desc,security_class_desc,total_mil_amt` +
    `&sort=record_date&page[size]=3000`
  );
}

/** US-509: the Treasury par curve CSV's base, overridable for e2e. */
function treasuryBase(): string {
  return (process.env.FREE_RATES_TREASURY_URL?.trim() || TREASURY_BASE).replace(
    /\/+$/,
    ""
  );
}

/** US-509: the daily par yield curve CSV for `year`, newest row first. */
export function parCurveUrl(year: number): string {
  return (
    `${treasuryBase()}/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv` +
    `/${year}/all?type=daily_treasury_yield_curve&field_tdr_date_value=${year}&page&_format=csv`
  );
}

/** US-509: the curve's URLs to try in order: this year, then last. The
 * new year's file answers 404 until its first business day. */
export function parCurveUrls(now: Date): string[] {
  const year = now.getUTCFullYear();
  return [parCurveUrl(year), parCurveUrl(year - 1)];
}

/** US-509: FRED's base, overridable for e2e. */
function fredBase(): string {
  return (process.env.FREE_RATES_FRED_URL?.trim() || FRED_BASE).replace(
    /\/+$/,
    ""
  );
}

/** US-509: a FRED series as CSV (T10YIE, GDPC1 or M2SL). */
export function fredUrl(series: string): string {
  return `${fredBase()}/graph/fredgraph.csv?id=${series}`;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function byDate(a: RatePoint, b: RatePoint): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}

/**
 * The NY Fed search.json body's `targetRateTo` per `effectiveDate`. A row
 * that doesn't parse is dropped; null when no row is usable.
 */
function parseEffr(json: unknown): RatePoint[] | null {
  const rows = (json as { refRates?: unknown } | null)?.refRates;
  if (!Array.isArray(rows)) return null;
  const out: RatePoint[] = [];
  for (const row of rows) {
    const r = row as {
      effectiveDate?: unknown;
      targetRateTo?: unknown;
    } | null;
    if (typeof r?.effectiveDate !== "string") continue;
    if (!ISO_DATE.test(r.effectiveDate)) continue;
    const pct = Number(r.targetRateTo);
    if (!Number.isFinite(pct)) continue;
    out.push({ date: r.effectiveDate, pct });
  }
  out.sort(byDate);
  return out.length ? out : null;
}

/**
 * The Fiscal Data body's `avg_interest_rate_amt` per `record_date`, from
 * the FISCAL_MARKETABLE_DESC rows only: the reply holds other rows too.
 * A row that doesn't parse is dropped; null when no row is usable.
 */
function parseFiscal(json: unknown): RatePoint[] | null {
  const rows = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows)) return null;
  const out: RatePoint[] = [];
  for (const row of rows) {
    const r = row as {
      record_date?: unknown;
      security_desc?: unknown;
      avg_interest_rate_amt?: unknown;
    } | null;
    if (r?.security_desc !== FISCAL_MARKETABLE_DESC) continue;
    if (typeof r.record_date !== "string" || !ISO_DATE.test(r.record_date)) {
      continue;
    }
    const pct = Number(r.avg_interest_rate_amt);
    if (!Number.isFinite(pct)) continue;
    out.push({ date: r.record_date, pct });
  }
  out.sort(byDate);
  return out.length ? out : null;
}

/** US-509: MSPD table_3's latest record date and its rows. */
export interface MspdMarketable {
  recordDate: string;
  rows: MspdRow[];
}

/** US-509: the par curve's newest date (ISO) and yield per sold length. */
export interface ParCurve {
  date: string;
  yields: CurveYields;
}

/**
 * US-509: a Fiscal Data reply cut short by paging is unusable: true when
 * `meta["total-count"]` is above the rows received, so the result is
 * unavailable, never part of the data.
 */
function pageCutShort(json: unknown, rows: unknown[]): boolean {
  const total = (json as { meta?: { [k: string]: unknown } } | null)?.meta?.[
    "total-count"
  ];
  return typeof total === "number" && total > rows.length;
}

/**
 * US-509: MSPD table_3's rows at the latest record_date only (the reply
 * holds two months). Null when the page is cut short or no row parses.
 */
function parseMspdMarketable(json: unknown): MspdMarketable | null {
  const rows = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (pageCutShort(json, rows)) return null;
  let latest = "";
  for (const row of rows) {
    const date = (row as { record_date?: unknown })?.record_date;
    if (typeof date === "string" && ISO_DATE.test(date) && date > latest) {
      latest = date;
    }
  }
  if (!latest) return null;
  const kept = rows.filter(
    (row) => (row as { record_date?: unknown })?.record_date === latest
  ) as MspdRow[];
  return kept.length ? { recordDate: latest, rows: kept } : null;
}

/**
 * US-509: MSPD table_1's Marketable face per month, in dollars: Bills +
 * Notes + Bonds' `total_mil_amt`. A month counts only when all three
 * classes are present with a finite figure. Null when the page is cut
 * short or no month is usable.
 */
function parseMspdFace(json: unknown): MonthValue[] | null {
  const rows = (json as { data?: unknown } | null)?.data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  if (pageCutShort(json, rows)) return null;
  const byMonth = new Map<string, Map<string, number>>();
  for (const row of rows) {
    const r = row as {
      record_date?: unknown;
      security_class_desc?: unknown;
      total_mil_amt?: unknown;
    } | null;
    if (typeof r?.record_date !== "string" || !ISO_DATE.test(r.record_date)) {
      continue;
    }
    if (typeof r.security_class_desc !== "string") continue;
    const mil = Number(r.total_mil_amt);
    if (!Number.isFinite(mil)) continue;
    const month = r.record_date.slice(0, 7);
    if (!byMonth.has(month)) byMonth.set(month, new Map());
    byMonth.get(month)?.set(r.security_class_desc, mil);
  }
  const out: MonthValue[] = [];
  for (const [month, classes] of byMonth) {
    const bills = classes.get("Bills");
    const notes = classes.get("Notes");
    const bonds = classes.get("Bonds");
    if (bills === undefined || notes === undefined || bonds === undefined) {
      continue;
    }
    out.push({ month, face: (bills + notes + bonds) * 1e6 });
  }
  out.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0));
  return out.length ? out : null;
}

/**
 * US-509: a small CSV splitter: commas separate, double quotes quote
 * ("" is one quote), and CR, LF or CRLF end a row. No new package.
 */
export function splitCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let hasCell = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
    hasCell = false;
  };
  const endRow = () => {
    if (hasCell || row.length) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += c;
      }
      continue;
    }
    if (c === '"') {
      quoted = true;
      hasCell = true;
    } else if (c === ",") {
      endCell();
    } else if (c === "\r" || c === "\n") {
      endCell();
      endRow();
      if (c === "\r" && text[i + 1] === "\n") i++;
    } else {
      cell += c;
      hasCell = true;
    }
  }
  // Nothing follows the last newline: no trailing empty row.
  if (cell !== "" || hasCell || row.length > 0) endCell();
  endRow();
  return rows;
}

/** US-509: the par curve's column header per sold length key. */
const PAR_CURVE_COLUMNS: Record<string, string> = {
  "4w": "1 Mo",
  "6w": "1.5 Month",
  "8w": "2 Mo",
  "13w": "3 Mo",
  "17w": "4 Mo",
  "26w": "6 Mo",
  "52w": "1 Yr",
  "2y": "2 Yr",
  "3y": "3 Yr",
  "5y": "5 Yr",
  "7y": "7 Yr",
  "10y": "10 Yr",
  "20y": "20 Yr",
  "30y": "30 Yr",
};

/** "12/28/2026" → "2026-12-28", or null when not a real date. */
function curveDate(value: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso
    ? iso
    : null;
}

/**
 * US-509: the par curve CSV's newest row, columns mapped by header name.
 * An empty cell means no yield for that length, never 0. Null when no
 * row has a date.
 */
function parseParCurve(rows: string[][]): ParCurve | null {
  if (rows.length < 2) return null;
  const header = rows[0].map((h) => h.trim());
  const dateAt = header.indexOf("Date");
  if (dateAt === -1) return null;
  let best: { date: string; row: string[] } | null = null;
  for (const row of rows.slice(1)) {
    const date = curveDate(row[dateAt] ?? "");
    if (!date) continue;
    if (!best || date > best.date) best = { date, row };
  }
  if (!best) return null;
  const yields: CurveYields = {};
  for (const [key, column] of Object.entries(PAR_CURVE_COLUMNS)) {
    const at = header.indexOf(column);
    if (at === -1) continue;
    const cell = (best.row[at] ?? "").trim();
    if (!cell) continue;
    const pct = Number(cell);
    if (Number.isFinite(pct)) yields[key] = pct;
  }
  return { date: best.date, yields };
}

/** US-509: a FRED CSV value: null when blank or ".", never 0. */
function fredNumber(value: string | undefined): number | null {
  const cell = (value ?? "").trim();
  if (!cell || cell === ".") return null;
  const n = Number(cell);
  return Number.isFinite(n) ? n : null;
}

/**
 * US-509: a FRED series' dated values, oldest first, blanks dropped.
 * Null when no row is usable.
 */
function parseFred(rows: string[][]): RatePoint[] | null {
  if (rows.length < 2) return null;
  const header = rows[0].map((h) => h.trim());
  const dateAt = header.indexOf("observation_date");
  if (dateAt === -1 || header.length < 2) return null;
  const valueAt = dateAt === 0 ? 1 : 0;
  const out: RatePoint[] = [];
  for (const row of rows.slice(1)) {
    const date = (row[dateAt] ?? "").trim();
    if (!ISO_DATE.test(date)) continue;
    const pct = fredNumber(row[valueAt]);
    if (pct === null) continue;
    out.push({ date, pct });
  }
  out.sort(byDate);
  return out.length ? out : null;
}

interface PublicSeriesCache<T> {
  load: (fetchImpl?: FetchImpl) => Promise<T | null>;
  reset: () => void;
}

/**
 * One cached public read, JSON (the default) or CSV: a good copy is
 * served for RATES_CACHE_MS, a failed refetch serves the last good copy
 * to RATES_STALE_MS, and concurrent callers share one in-flight fetch.
 * Never rejects. A fetch waits `timeoutMs` (RATES_TIMEOUT_MS unless the
 * series says otherwise). Each URL in `urls` is tried in order; the next one is
 * tried only on an HTTP 404 or an empty body, so the par curve falls
 * back to the year before in early January. A timeout, a 5xx or a body
 * that is too large fails the whole load, and the stale rule applies.
 */
function publicSeriesCache<T>(options: {
  name: string;
  urls: () => string[];
  format?: "json" | "csv";
  timeoutMs?: number;
  parse: (body: unknown) => T | null;
}): PublicSeriesCache<T> {
  const {
    name,
    urls,
    parse,
    format = "json",
    timeoutMs = RATES_TIMEOUT_MS,
  } = options;
  let held: { value: T; at: number } | null = null;
  let inflight: Promise<T | null> | null = null;

  async function fetchBody(fetchImpl: FetchImpl): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const abort = new Promise<never>((_, reject) =>
        controller.signal.addEventListener("abort", () =>
          reject(new Error(`timed out after ${timeoutMs} ms`))
        )
      );
      const read = async () => {
        let lastError = "no usable rows";
        for (const url of urls()) {
          const res = await fetchImpl(url, { signal: controller.signal });
          if (res.status === 404) {
            lastError = "HTTP 404";
            continue;
          }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const length = Number(res.headers.get("content-length"));
          if (length > RATES_MAX_BYTES) throw new Error("body too large");
          const text = await res.text();
          if (text.length > RATES_MAX_BYTES) throw new Error("body too large");
          if (!text.trim()) {
            lastError = "empty file";
            continue;
          }
          const body = format === "csv" ? splitCsv(text) : JSON.parse(text);
          const value = parse(body);
          if (!value) throw new Error("no usable rows");
          return value;
        }
        throw new Error(lastError);
      };
      return await Promise.race([read(), abort]);
    } finally {
      clearTimeout(timer);
    }
  }

  function load(fetchImpl: FetchImpl = fetch): Promise<T | null> {
    if (held && Date.now() - held.at < RATES_CACHE_MS) {
      return Promise.resolve(held.value);
    }
    if (inflight) return inflight;
    inflight = fetchBody(fetchImpl)
      .then((value) => {
        held = { value, at: Date.now() };
        return value;
      })
      .catch((error) => {
        console.log(`${name} not loaded:`, (error as Error)?.message);
        if (held && Date.now() - held.at < RATES_STALE_MS) return held.value;
        return null;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return {
    load,
    reset() {
      held = null;
      inflight = null;
    },
  };
}

const effrCache = publicSeriesCache<RatePoint[]>({
  name: "NY Fed EFFR target",
  urls: () => [nyfedEffrUrl(new Date().toISOString().slice(0, 10))],
  parse: parseEffr,
});

const fiscalCache = publicSeriesCache<RatePoint[]>({
  name: "Fiscal Data Total Marketable",
  urls: () => [fiscalDebtUrl(new Date().toISOString().slice(0, 10))],
  parse: parseFiscal,
});

/** The EFFR target upper bound since 2019, or null. Never rejects. */
export function loadFedFundsTarget(
  fetchImpl: FetchImpl = fetch
): Promise<RatePoint[] | null> {
  return effrCache.load(fetchImpl);
}

/** The Fiscal Data average on Total Marketable debt, or null.
 * Never rejects. */
export function loadMarketableAvg(
  fetchImpl: FetchImpl = fetch
): Promise<RatePoint[] | null> {
  return fiscalCache.load(fetchImpl);
}

// US-509: the two projection cards' sources, through the same cached
// loader. Each returns null on any failure, never rejects.

const mspdMarketableCache = publicSeriesCache<MspdMarketable>({
  name: "Fiscal Data MSPD table_3",
  urls: () => [mspdMarketableUrl(new Date().toISOString().slice(0, 10))],
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: parseMspdMarketable,
});

/** MSPD table_3 at its latest record date, or null. Never rejects. */
export function loadMspdMarketable(
  fetchImpl: FetchImpl = fetch
): Promise<MspdMarketable | null> {
  return mspdMarketableCache.load(fetchImpl);
}

const mspdFaceCache = publicSeriesCache<MonthValue[]>({
  name: "Fiscal Data MSPD table_1",
  urls: () => [mspdFaceUrl(new Date().toISOString().slice(0, 10))],
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: parseMspdFace,
});

/** MSPD table_1's Marketable face per month, or null. Never rejects. */
export function loadMspdFace(
  fetchImpl: FetchImpl = fetch
): Promise<MonthValue[] | null> {
  return mspdFaceCache.load(fetchImpl);
}

const parCurveCache = publicSeriesCache<ParCurve>({
  name: "Treasury par yield curve",
  urls: () => parCurveUrls(new Date()),
  format: "csv",
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: (body) => parseParCurve(body as string[][]),
});

/** The par curve's newest row, falling back to last year's file in early
 * January, or null. Never rejects. */
export function loadParCurve(
  fetchImpl: FetchImpl = fetch
): Promise<ParCurve | null> {
  return parCurveCache.load(fetchImpl);
}

const t10yieCache = publicSeriesCache<RatePoint[]>({
  name: "FRED T10YIE",
  urls: () => [fredUrl("T10YIE")],
  format: "csv",
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: (body) => parseFred(body as string[][]),
});

/** The 10-year breakeven inflation series' dated values, or null. Never
 * rejects. */
export function loadT10yie(
  fetchImpl: FetchImpl = fetch
): Promise<RatePoint[] | null> {
  return t10yieCache.load(fetchImpl);
}

const gdpc1Cache = publicSeriesCache<RatePoint[]>({
  name: "FRED GDPC1",
  urls: () => [fredUrl("GDPC1")],
  format: "csv",
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: (body) => parseFred(body as string[][]),
});

/** Real GDP's dated quarterly values, or null. Never rejects. */
export function loadGdpc1(
  fetchImpl: FetchImpl = fetch
): Promise<RatePoint[] | null> {
  return gdpc1Cache.load(fetchImpl);
}

const m2slCache = publicSeriesCache<RatePoint[]>({
  name: "FRED M2SL",
  urls: () => [fredUrl("M2SL")],
  format: "csv",
  timeoutMs: RATES_PROJECTION_TIMEOUT_MS,
  parse: (body) => parseFred(body as string[][]),
});

/** US-515: the M2 money supply's dated monthly values, in $ billions, or
 * null. Never rejects. */
export function loadM2sl(
  fetchImpl: FetchImpl = fetch
): Promise<RatePoint[] | null> {
  return m2slCache.load(fetchImpl);
}

/** Empties every cache: for tests. */
export function resetRatesCaches(): void {
  effrCache.reset();
  fiscalCache.reset();
  mspdMarketableCache.reset();
  mspdFaceCache.reset();
  parCurveCache.reset();
  t10yieCache.reset();
  gdpc1Cache.reset();
  m2slCache.reset();
}
