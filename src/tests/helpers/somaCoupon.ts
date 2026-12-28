/**
 * US-500: the coupon search's rows for vitest suites: TRADE_DATE ×
 * PRODUCT_TYPE × SECURITY positions, as protos or read through
 * somaCouponRowOf. Vitest only: the Playwright mock SOMA broker assembles
 * the same pieces through createRequire.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import {
  FieldMapEntry,
  MeasureMapEntry,
} from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { Any } from "google-protobuf/google/protobuf/any_pb";
import { pack } from "@fintekkers/ledger-models/node/wrappers/models/utils/serialization.util";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { somaCouponRowOf } from "$lib/server/free-soma-coupon";
import type { SomaCouponRow } from "$lib/server/soma-coupon";
import {
  buildSomaCouponPositions,
  type SomaCouponTrade,
  type SomaCouponLedgerModels,
} from "../fixtures/soma-coupon-data";

export const SOMA_COUPON_LM: SomaCouponLedgerModels = {
  PositionProto: position_pkg.PositionProto,
  FieldMapEntry,
  MeasureMapEntry,
  FieldProto: field_pkg.FieldProto,
  MeasureProto: measure_pkg.MeasureProto,
  ProductTypeProto: ProductTypeProto as unknown as Record<string, number>,
  IdentifierProto: identifier_pkg.IdentifierProto,
  IdentifierTypeProto: IdentifierTypeProto as unknown as Record<string, number>,
  SecurityProto: security_pkg.SecurityProto,
  BondDetailsProto: security_pkg.BondDetailsProto,
  LocalDateProto: local_date_pkg.LocalDateProto,
  UUID,
  Any,
  pack,
  encodeDecimal,
  parseDecimalString,
};

/** `trades` as the broker's Positions, in order. */
export function somaCouponPositionsOf(trades: SomaCouponTrade[]): Position[] {
  return buildSomaCouponPositions(trades, SOMA_COUPON_LM).map(
    (proto) => new Position(proto)
  );
}

/** `trades` as the search returns them, read through somaCouponRowOf. */
export function somaCouponRowsOf(trades: SomaCouponTrade[]): SomaCouponRow[] {
  return somaCouponPositionsOf(trades).map(somaCouponRowOf);
}
