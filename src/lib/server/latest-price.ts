/**
 * US-419: a security's latest stored price, through the broker with the
 * caller's key. Shares the latest-row pick with free-tips (latestBy).
 */
import {
  asOfMillis,
  createPriceSearch,
  priceValueOf,
  readAllPrices,
} from "$lib/server/closes";
import type { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { PositionFilterProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_filter_pb.js";

const { FieldProto } = field_pkg;

/** The row with the largest `at`, the first of equals, or undefined. */
export function latestBy<T>(rows: T[], at: (row: T) => number): T | undefined {
  let latest: { row: T; at: number } | undefined;
  for (const row of rows) {
    const t = at(row);
    if (!latest || t > latest.at) latest = { row, at: t };
  }
  return latest?.row;
}

/** A price filter on one SECURITY_ID. US-458: shared with
 * /free/ant-vs-big-tech's intraday read. */
export function securityIdFilter(securityUuid: string): PositionFilterProto {
  const filter = new PositionFilter();
  // Same cast as /data/prices: the wrapper's addObjectFilter declares only
  // Identifier, but the runtime accepts a UUID for SECURITY_ID.
  filter.addObjectFilter(
    FieldProto.SECURITY_ID,
    new UUID(UUID.fromString(securityUuid)) as unknown as Identifier
  );
  return filter.toProto();
}

/**
 * The newest stored price for the security, by as-of: its value exactly as
 * stored (priceValueOf, the bid/ask midpoint when quoted) and its UTC date.
 * Null when no price is stored or the newest row has no value: an older row
 * is never used in its place. Only the newest row is read, so a valueless
 * older row can't fail the lookup. A failed or truncated read rejects.
 */
export async function fetchLatestStoredPrice(
  securityUuid: string,
  apiKey: string | undefined,
  now: Date = new Date()
): Promise<{ value: string; date: string } | null> {
  const prices = await readAllPrices(
    createPriceSearch(apiKey),
    securityIdFilter(securityUuid),
    now
  );
  const latest = latestBy(prices, asOfMillis);
  if (!latest) return null;
  let value: string;
  try {
    value = priceValueOf(latest);
  } catch {
    return null;
  }
  return {
    value,
    date: new Date(asOfMillis(latest)).toISOString().slice(0, 10),
  };
}
