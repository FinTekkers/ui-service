/**
 * US-507: the Transaction search's rows for vitest suites: trade
 * transactions, as protos or read through somaTradeRowOf. Vitest only:
 * the Playwright mock SOMA broker assembles the same pieces through
 * createRequire.
 */
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import transaction_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import price_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { somaTradeRowOf } from "$lib/server/free-soma-coupon";
import type { SomaTradeRow } from "$lib/server/soma-book-yield";
import {
  buildSomaTradeSecurity,
  buildSomaTradeTransactions,
  type SomaTradeLedgerModels,
  type SomaTradeTransaction,
} from "../fixtures/soma-coupon-data";

export const SOMA_TRADE_LM: SomaTradeLedgerModels = {
  TransactionProto: transaction_pkg.TransactionProto,
  TransactionTypeProto:
    transaction_type_pkg.TransactionTypeProto as unknown as Record<
      string,
      number
    >,
  PriceProto: price_pkg.PriceProto,
  ProductTypeProto: ProductTypeProto as unknown as Record<string, number>,
  IdentifierProto: identifier_pkg.IdentifierProto,
  IdentifierTypeProto: IdentifierTypeProto as unknown as Record<string, number>,
  SecurityProto: security_pkg.SecurityProto,
  BondDetailsProto: security_pkg.BondDetailsProto,
  LocalDateProto: local_date_pkg.LocalDateProto,
  UUID,
  encodeDecimal,
  parseDecimalString,
};

/** `trades` as the broker's TransactionProtos, in order. */
export function somaTradeTransactionsOf(
  trades: SomaTradeTransaction[]
): TransactionProto[] {
  return buildSomaTradeTransactions(trades, SOMA_TRADE_LM);
}

/** `trades` as the search returns them, read through somaTradeRowOf. */
export function somaTradeRowsOf(
  trades: SomaTradeTransaction[],
  securities: Map<string, SecurityProto> = new Map()
): SomaTradeRow[] {
  return somaTradeTransactionsOf(trades).map((tx) =>
    somaTradeRowOf(tx, securities)
  );
}

/** The full security for `trade` with hyphenated `uuid`. */
export function somaTradeSecurityOf(
  trade: SomaTradeTransaction,
  uuid: string
): SecurityProto {
  return buildSomaTradeSecurity(trade, SOMA_TRADE_LM, uuid);
}
