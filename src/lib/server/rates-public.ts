/**
 * US-500: /free/treasury-book-yield's two public rate series, read server-side
 * only, for the SOMA book yield (US-505 renamed the card's page and
 * widened its lines; US-507 swapped the coupon line for the book yield):
 * the New York Fed's EFFR target upper bound (`targetRateTo`) and the
 * Treasury Fiscal Data average on Total Marketable debt. Both are
 * keyless and free. Each is held in this
 * process:
 *
 * - A request waits at most RATES_TIMEOUT_MS for the body.
 * - A good copy is served with no fetch for RATES_CACHE_MS (24 h).
 * - After that, each request fetches again; when that fails, the last
 *   good copy is served until it is RATES_STALE_MS old, then nothing.
 * - A failure (throw, timeout, non-2xx, a body over RATES_MAX_BYTES,
 *   not JSON, or no usable row) is never stored, and never thrown: the
 *   card draws its other lines and names the missing source.
 * - Concurrent requests share one in-flight fetch.
 * - Each series fails on its own: one being null never blanks the other.
 */
import type { RatePoint } from "$lib/free/soma";

export const NYFED_BASE = "https://markets.newyorkfed.org";
export const FISCAL_BASE = "https://api.fiscaldata.treasury.gov";
export const RATES_TIMEOUT_MS = 5000;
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

/** The Fiscal Data average-interest-rates series on Total Marketable debt. */
export function fiscalDebtUrl(): string {
  const base = (
    process.env.FREE_RATES_FISCAL_URL?.trim() || FISCAL_BASE
  ).replace(/\/+$/, "");
  return (
    `${base}/services/api/fiscal_service/v2/accounting/od/avg_interest_rates` +
    `?filter=security_desc:eq:${encodeURIComponent(
      FISCAL_MARKETABLE_DESC
    )},record_date:gte:2019-01-01` +
    `&fields=record_date,security_type_desc,security_desc,avg_interest_rate_amt` +
    `&sort=record_date&page[size]=1000`
  );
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

interface PublicJsonCache<T> {
  load: (fetchImpl?: FetchImpl) => Promise<T | null>;
  reset: () => void;
}

/**
 * One cached public JSON read: a good copy is served for RATES_CACHE_MS,
 * a failed refetch serves the last good copy to RATES_STALE_MS, and
 * concurrent callers share one in-flight fetch. Never rejects.
 */
function publicJsonCache<T>(options: {
  name: string;
  url: () => string;
  parse: (json: unknown) => T | null;
}): PublicJsonCache<T> {
  const { name, url, parse } = options;
  let held: { value: T; at: number } | null = null;
  let inflight: Promise<T | null> | null = null;

  async function fetchJson(fetchImpl: FetchImpl): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RATES_TIMEOUT_MS);
    try {
      const abort = new Promise<never>((_, reject) =>
        controller.signal.addEventListener("abort", () =>
          reject(new Error(`timed out after ${RATES_TIMEOUT_MS} ms`))
        )
      );
      const read = async () => {
        const res = await fetchImpl(url(), { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const length = Number(res.headers.get("content-length"));
        if (length > RATES_MAX_BYTES) throw new Error("body too large");
        const text = await res.text();
        if (text.length > RATES_MAX_BYTES) throw new Error("body too large");
        return text;
      };
      const text = await Promise.race([read(), abort]);
      const value = parse(JSON.parse(text));
      if (!value) throw new Error("no usable rows");
      return value;
    } finally {
      clearTimeout(timer);
    }
  }

  function load(fetchImpl: FetchImpl = fetch): Promise<T | null> {
    if (held && Date.now() - held.at < RATES_CACHE_MS) {
      return Promise.resolve(held.value);
    }
    if (inflight) return inflight;
    inflight = fetchJson(fetchImpl)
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

const effrCache = publicJsonCache<RatePoint[]>({
  name: "NY Fed EFFR target",
  url: () => nyfedEffrUrl(new Date().toISOString().slice(0, 10)),
  parse: parseEffr,
});

const fiscalCache = publicJsonCache<RatePoint[]>({
  name: "Fiscal Data Total Marketable",
  url: fiscalDebtUrl,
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

/** Empties both caches: for tests. */
export function resetRatesCaches(): void {
  effrCache.reset();
  fiscalCache.reset();
}
