/**
 * US-405: the price a position's values used, read from its PRICE field (a
 * packed PriceProto). Shared by /data/positions (elementsToReturn in
 * $lib/positions) and the /preview/positions-pnl fixtures, so the two show
 * it the same way. gRPC-free, so the preview bundle can import it: the
 * caller passes the price reader, since ledger-models' Price wrapper
 * (marketPriceDecimal) opens a gRPC client and cannot load in a browser.
 */
import price_source_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js";
import price_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { Message as JspbMessage } from "google-protobuf";
import type { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb";
import type { FieldMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb";
import type { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb";
import type { PriceProto as PriceProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb";
import type { DecimalValueProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/decimal_value_pb";
import { fromDecimalProto } from "$lib/decimal";

const { PriceSourceProto } = price_source_pkg;
const { PriceProto } = price_pkg;
const { FieldProto } = field_pkg;

// The Any type names ledger-models packs these messages under.
export const PRICE_TYPE = "fintekkers.models.price.PriceProto";
export const LOCAL_TIMESTAMP_TYPE =
  "fintekkers.models.util.LocalTimestampProto";

/** A LocalTimestampProto's date in its own time zone, as YYYY-MM-DD. */
export function isoDateOf(ts: LocalTimestampProto | undefined): string | null {
  const t = ts?.getTimestamp();
  if (!ts || !t) return null;
  const millis = t.getSeconds() * 1000 + Math.floor(t.getNanos() / 1e6);
  return new Date(millis).toLocaleDateString("sv-SE", {
    timeZone: ts.getTimeZone() || "UTC",
  });
}

/** A packed field's message, or undefined when absent or another type. */
export function unpacked<T extends JspbMessage>(
  entry: FieldMapEntry | undefined,
  deserialize: (bytes: Uint8Array) => T,
  typeName: string
): T | undefined {
  return (
    entry?.getFieldValuePacked()?.unpack(deserialize, typeName) ?? undefined
  );
}

// jspb enums are plain name → number objects, with no reverse mapping.
function nameOf(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** Reads a price's value: marketPriceDecimal on the server (US-413). */
export type PriceReader = (
  price: PriceProtoType
) => DecimalValueProto | undefined;

/** `101.25 · 2026-10-15 · MARKET`, or null when there is no price. */
export function formatPrice(
  price: PriceProtoType | undefined,
  readPrice: PriceReader
): string | null {
  const value = price ? fromDecimalProto(readPrice(price)) : null;
  const date = isoDateOf(price?.getAsOf());
  if (!price || !value || !date) return null;
  return `${value} · ${date} · ${nameOf(
    PriceSourceProto,
    price.getPriceSource()
  )}`;
}

/** A position's PRICE field, unpacked, or undefined when it has none. */
export function priceProtoOf(
  position: PositionProto
): PriceProtoType | undefined {
  return unpacked(
    position.getFieldsList().find((f) => f.getField() === FieldProto.PRICE),
    PriceProto.deserializeBinary,
    PRICE_TYPE
  );
}

/** The price a position used, as formatPrice shows it, or null. */
export function priceOfPosition(
  position: PositionProto,
  readPrice: PriceReader
): string | null {
  return formatPrice(priceProtoOf(position), readPrice);
}
