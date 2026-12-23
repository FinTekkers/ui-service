/**
 * US-444: /free/soma-pnl's data: one position search per date, through the
 * broker, for SOMA's Treasuries by product type (requests/somaPnl.ts), read
 * into plain rows for $lib/free/somaPnl to add and subtract.
 *
 * The caller passes the server-held homepage key (FT_HOMEPAGE_API_KEY),
 * never a visitor's. The 17 searches run side by side. A failed search
 * makes its date `ok: false`, and the page hides only the periods that use
 * it; an unset key makes every date `ok: false` with no call made (the
 * broker rejects keyless calls). Nothing here throws, and nothing falls
 * back to a mock.
 *
 * A cold load took the host ledger 90 to 150 s (23 Dec 2026), so the route
 * reads through a week cache (soma-cache.ts: refreshed when a newer SOMA
 * trade lands, a load with a failed date never held) and streams the result.
 *
 * An unset measure is null, never 0: the ledger leaves a measure out (or
 * sends an unset decimal) when it can't work it out, and says why in the
 * position's warnings. A true 0 stays 0.
 */
import type { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { fromDecimalProto } from "$lib/decimal";
import { searchPositions } from "$lib/positions";
import { somaWeek } from "$lib/free/soma";
import {
  SOMA_PNL_MEASURE_NAMES,
  type SomaPnlDateLoad,
  type SomaPnlMeasure,
  type SomaPnlPageData,
  type SomaPnlRow,
} from "$lib/free/somaPnl";
import { fetchSomaLatestTrade } from "./free-soma";
import { somaPnlDates, somaPnlRequest } from "./requests/somaPnl";
import { createWeekCache } from "./soma-cache";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { ErrorCode } = error_pkg;

// jspb enums are plain name → number objects, with no reverse mapping.
function nameOf(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** A ledger position as a SomaPnlRow. */
export function somaPnlRowOf(position: Position): SomaPnlRow {
  const measures = Object.fromEntries(
    SOMA_PNL_MEASURE_NAMES.map((name) => [name, null])
  ) as Record<SomaPnlMeasure, number | null>;
  let productType = "";
  for (const entry of position.getFields()) {
    if (entry.getField() !== FieldProto.PRODUCT_TYPE) continue;
    if (entry.getStringValue()) productType = entry.getStringValue();
    else if (entry.getEnumValue() > 0) {
      productType = nameOf(ProductTypeProto, entry.getEnumValue());
    } else if (entry.getFieldValuePacked()) {
      productType = String(Position.unpackField(entry).getValue());
    }
  }
  for (const entry of position.getMeasures()) {
    const name = nameOf(MeasureProto, entry.getMeasure());
    if (!(SOMA_PNL_MEASURE_NAMES as readonly string[]).includes(name)) continue;
    // "" is an unset decimal: unset, like a measure the ledger left out.
    const text = fromDecimalProto(entry.getMeasureDecimalValue());
    measures[name as SomaPnlMeasure] = text ? Number(text) : null;
  }
  const proto: PositionProto = position.proto;
  const warnings = proto.getWarningsList().map((w) => ({
    code: nameOf(ErrorCode, w.getCode()),
    measure: w.getMeasure() ? nameOf(MeasureProto, w.getMeasure()) : "",
  }));
  return { productType, measures, warnings };
}

/** One date's rows. Throws if the search fails. */
export async function fetchSomaPnlDate(
  apiKey: string,
  asOf: string
): Promise<SomaPnlRow[]> {
  const positions = await searchPositions(
    somaPnlRequest(asOf).toProto(),
    apiKey
  );
  return positions.map(somaPnlRowOf);
}

/** Every date the page needs, as of `now`. Uncached. */
export async function loadFreeSomaPnl(
  apiKey: string | undefined,
  now: Date
): Promise<SomaPnlPageData> {
  return fetchSomaPnlWeek(
    apiKey,
    somaWeek(null, now.toISOString().slice(0, 10))
  );
}

/** The 17 searches for the latest week `latestWeek`. */
async function fetchSomaPnlWeek(
  apiKey: string | undefined,
  latestWeek: string
): Promise<SomaPnlPageData> {
  const asOfs = somaPnlDates(latestWeek);
  if (!apiKey) {
    return { latestWeek, dates: asOfs.map((asOf) => ({ asOf, ok: false })) };
  }
  const settled = await Promise.allSettled(
    asOfs.map((asOf) => fetchSomaPnlDate(apiKey, asOf))
  );
  const dates = settled.map((s, i): SomaPnlDateLoad => {
    const asOf = asOfs[i];
    if (s.status === "fulfilled") return { asOf, ok: true, rows: s.value };
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA P&L for ${asOf}`,
      (s.reason as Error)?.message
    );
    return { asOf, ok: false };
  });
  return { latestWeek, dates };
}

/** The 17 searches' results, per process (see soma-cache.ts): a cold load
 * takes the ledger about 90 s on the host, so a page view normally makes
 * none of them. Held for the latest week until a newer SOMA trade lands. */
export const somaPnlCache = createWeekCache<SomaPnlPageData>("SOMA P&L");

/** The last load the cache refused because a date failed, so that request
 * can still show the dates that loaded. Never served in place of a cached
 * load, and the next request searches again. */
let lastPartial: SomaPnlPageData | null = null;

/** Empties the cache: for tests. */
export function resetSomaPnlCache(): void {
  somaPnlCache.reset();
  lastPartial = null;
}

/** Every date, through the cache. A load with a failed date is not cached.
 * Never rejects. */
export async function cachedSomaPnl(
  apiKey: string | undefined,
  now: Date
): Promise<SomaPnlPageData> {
  const latestWeek = somaWeek(null, now.toISOString().slice(0, 10));
  if (!apiKey) return fetchSomaPnlWeek(undefined, latestWeek);
  const held = await somaPnlCache.get(
    latestWeek,
    async (week) => {
      const data = await fetchSomaPnlWeek(apiKey, week);
      if (data.dates.every((d) => d.ok))
        return { latestWeek: week, value: data };
      lastPartial = data;
      return null;
    },
    () => fetchSomaLatestTrade(apiKey, latestWeek)
  );
  if (held) return held;
  if (lastPartial?.latestWeek === latestWeek) return lastPartial;
  return fetchSomaPnlWeek(undefined, latestWeek);
}

/** The route's load: every date under `streamed`, so the page renders at
 * once and fills in when the searches end. */
export function loadSomaPnlPage(
  apiKey: string | undefined,
  now: Date
): { streamed: { pnl: Promise<SomaPnlPageData> } } {
  return { streamed: { pnl: cachedSomaPnl(apiKey, now) } };
}
