/**
 * US-505: /free/soma-coupon's data: the SOMA average coupon from the
 * FinTekkers ledger, for one H.4.1 week. Moved in place from US-500's
 * fifth /free/soma search, and widened from notes only.
 *
 * The caller passes the server-held homepage key (FT_HOMEPAGE_API_KEY),
 * never a visitor's. Lives under src/lib/server/ so SvelteKit refuses any
 * client import of it. One position search for every week at once, through
 * the broker: SOMA's trades by TRADE_DATE, PRODUCT_TYPE and SECURITY, with
 * DIRECTED_QUANTITY only (soma-coupon.ts does the maths; the coupon and
 * maturity come from each row's security). Its two public series
 * (rates-public.ts) feed only this card.
 *
 * The whole-history result is cached in this process, keyed by the latest
 * SOMA trade date (soma-cache.ts), so a page view normally makes no
 * search. The page renders without waiting for it: it is streamed, capped
 * at SOMA_COUPON_TIMEOUT_MS, and a failure makes the card alone
 * unavailable. Nothing here throws, and nothing falls back to a mock.
 */
import type { FieldMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import type { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { fromDecimalProto } from "$lib/decimal";
import { searchPositions } from "$lib/positions";
import { somaCouponSearch, somaRequestOf } from "$lib/server/requests/soma";
import { fetchSomaLatestTrade } from "./free-soma";
import { createWeekCache, type Computed } from "./soma-cache";
import {
  loadFedFundsTarget,
  loadGovDebtAvg,
  type FetchImpl,
} from "./rates-public";
import {
  somaCouponView,
  somaCouponWeeks,
  type SomaCouponRow,
  type SomaCouponWeeks,
} from "./soma-coupon";
import {
  somaCouponUnavailable,
  somaWeek,
  weekLabel,
  type Section,
  type SomaCouponPageData,
  type SomaCouponView,
} from "$lib/free/soma";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

/** How long the page's average coupon waits for its search; the caches'
 * probe waits as long. */
export const SOMA_COUPON_TIMEOUT_MS = 10_000;

function isoDate(proto: LocalDateProto): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${proto.getYear()}-${pad(proto.getMonth())}-${pad(proto.getDay())}`;
}

/** An enum field's name: its string value, else its enum value's name in
 * `names`, else its packed value. */
function enumNameOf(entry: FieldMapEntry, names: object): string {
  if (entry.getStringValue()) return entry.getStringValue();
  if (entry.getEnumValue() > 0) {
    // The generated JS enum has no reverse mapping.
    const value = entry.getEnumValue();
    const name = Object.entries(names).find(([, v]) => v === value);
    return name ? name[0] : String(value);
  }
  return entry.getFieldValuePacked()
    ? Position.unpackField(entry).getValue()
    : "";
}

/** A ledger position from the average coupon's search as a SomaCouponRow.
 * The coupon (in percent, as sent) and maturity come from the row's
 * SECURITY; the CUSIP is its CUSIP identifier. */
export function somaCouponRowOf(position: Position): SomaCouponRow {
  const out: SomaCouponRow = {
    tradeDate: null,
    productType: "",
    cusip: null,
    maturityDate: null,
    couponPct: null,
    directedQuantity: null,
  };
  for (const entry of position.getFields()) {
    if (entry.getField() === FieldProto.PRODUCT_TYPE) {
      out.productType = enumNameOf(entry, ProductTypeProto);
    } else if (
      entry.getField() === FieldProto.TRADE_DATE &&
      entry.getFieldValuePacked()
    ) {
      out.tradeDate = isoDate(Position.unpackField(entry));
    } else if (entry.getField() === FieldProto.SECURITY) {
      try {
        // Duck-typed, as in income.ts holdingOf: the SSR build can bundle
        // the wrapper class twice, so instanceof is not reliable.
        const value: any = position.getField(entry);
        if (value?.proto && typeof value.getID === "function") {
          const bond = value.proto.getBondDetails?.();
          out.couponPct = fromDecimalProto(bond?.getCouponRate?.()) || null;
          const maturity = bond?.getMaturityDate?.();
          out.maturityDate = maturity?.getYear() ? isoDate(maturity) : null;
          const cusip = value.proto
            .getIdentifiersList?.()
            ?.find(
              (id: IdentifierProto) =>
                id.getIdentifierType() === IdentifierTypeProto.CUSIP
            )
            ?.getIdentifierValue();
          out.cusip = cusip || null;
        }
      } catch {
        // An unreadable security leaves its coupon, maturity and CUSIP
        // unknown; the row then marks badFrom.
      }
    }
  }
  for (const entry of position.getMeasures()) {
    if (entry.getMeasure() === MeasureProto.DIRECTED_QUANTITY) {
      out.directedQuantity =
        fromDecimalProto(entry.getMeasureDecimalValue()) || null;
    }
  }
  return out;
}

/** A search raced against SOMA_COUPON_TIMEOUT_MS. searchPositions takes
 * no deadline, so a timed-out search is not cancelled: it runs on to its
 * end, and its late result or error is ignored here. */
async function withTimeout<T>(search: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  search.catch(() => undefined);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer in ${SOMA_COUPON_TIMEOUT_MS} ms`)),
      SOMA_COUPON_TIMEOUT_MS
    );
  });
  try {
    return await Promise.race([search, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** The latest of the rows' trade dates, or null when none has one. */
function latestDate(rows: { tradeDate: string | null }[]): string | null {
  let latest: string | null = null;
  for (const { tradeDate } of rows) {
    if (tradeDate && (latest === null || tradeDate > latest)) {
      latest = tradeDate;
    }
  }
  return latest;
}

/**
 * The average coupon's one search for every trade up to `upTo`, as every
 * week's coupon-paying Treasuries: what the cache holds, with the latest
 * trade date it read. Null, logged, when the search fails, times out or
 * gives no week. Only the computed weeks are kept; the rows are not.
 */
export async function fetchSomaCouponWeeks(
  apiKey: string,
  upTo: string
): Promise<Computed<SomaCouponWeeks> | null> {
  const started = Date.now();
  try {
    const positions = await withTimeout(
      searchPositions(somaRequestOf(somaCouponSearch(upTo)).toProto(), apiKey)
    );
    const rows = positions.map(somaCouponRowOf);
    const latestWeek = latestDate(rows);
    const coupon = somaCouponWeeks(rows, upTo);
    console.log(
      `SOMA average coupon for ${upTo}: ${positions.length} rows, ${
        coupon?.weeks.length ?? 0
      } weeks, in ${Date.now() - started} ms`
    );
    return latestWeek && coupon ? { latestWeek, value: coupon } : null;
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA average coupon for ${upTo} after ${
        Date.now() - started
      } ms`,
      (error as Error)?.message
    );
    return null;
  }
}

/** The whole-history result, per process (see soma-cache.ts). */
export const somaCouponCache = createWeekCache<SomaCouponWeeks>(
  "SOMA average coupon"
);

/** Empties the cache: for tests. */
export function resetSomaCouponCache(): void {
  somaCouponCache.reset();
}

/**
 * The route's load: the H.4.1 week of `requestedAsOf` (?asOf=, snapped to
 * its Wednesday; the latest week when missing, invalid or after `now`),
 * and the average coupon under `streamed`, started at once but not
 * awaited, so a slow or failed search never holds up the page. It reads
 * through the cache for the latest week, then cuts to the page's week.
 * No key: unavailable, and no call is made. Never rejects.
 */
export function loadSomaCouponPage(
  apiKey: string | undefined,
  requestedAsOf: string | null,
  now: Date,
  fetchImpl: FetchImpl = fetch
): SomaCouponPageData {
  const today = now.toISOString().slice(0, 10);
  const asOf = somaWeek(requestedAsOf, today);
  const base = { asOf, asOfLabel: weekLabel(asOf), today };
  const unavailable = {
    ok: false as const,
    message: somaCouponUnavailable(weekLabel(asOf)),
  };
  if (!apiKey) {
    return { ...base, streamed: { coupon: Promise.resolve(unavailable) } };
  }
  // The cache holds every trade up to the latest week; a picked week is
  // cut from that.
  const upTo = somaWeek(null, today);
  const weeks = somaCouponCache.get(
    upTo,
    (week) => fetchSomaCouponWeeks(apiKey, week),
    () => fetchSomaLatestTrade(apiKey, upTo)
  );
  // The two public series feed only this card, started together: they are
  // never awaited on the page path, so a slow NY Fed or Fiscal Data can't
  // hold up the rest of the page.
  const effr = loadFedFundsTarget(fetchImpl);
  const govDebt = loadGovDebtAvg(fetchImpl);
  const coupon: Promise<Section<SomaCouponView>> = Promise.all([
    weeks,
    effr,
    govDebt,
  ])
    .then(([held, effrSeries, govDebtSeries]) => {
      const view =
        held && somaCouponView(held, asOf, effrSeries, govDebtSeries);
      return view ? { ok: true as const, data: view } : unavailable;
    })
    .catch(() => unavailable);
  return { ...base, streamed: { coupon } };
}
