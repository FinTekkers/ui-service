/**
 * Ledger data preconditions for e2e specs (US-225).
 *
 * A test whose assertions need data the host ledger may not hold calls one
 * of these first, before any page.goto, and `test.skip`s with the reason
 * when it returns false. The answer comes from the ledger over the broker,
 * never from the page under test, so an empty grid caused by a UI bug still
 * fails the test. A broker error throws, which fails the test too. Call from
 * a test body or hook: the API key comes from the storageState that
 * scripts/checks/e2e.sh and auth.setup.ts write before the specs run.
 */
import { STORAGE_STATE_PATH } from "./auth";
import {
  BROKER_URL,
  apiKeyFromStorageState,
  ledgerHasTransactions as grpcLedgerHasTransactions,
  ledgerHasSplit as grpcLedgerHasSplit,
  ledgerLookthrough as grpcLedgerLookthrough,
  priceServiceHasCloses,
} from "../../../src/tests/probe-cleanup";
import type {
  LookthroughProbe,
  TransactionPrecondition,
} from "../../../src/tests/probe-cleanup";

export function ledgerHasTransactions(
  options: TransactionPrecondition = {},
  brokerUrl: string = BROKER_URL
): Promise<boolean> {
  return grpcLedgerHasTransactions(
    brokerUrl,
    apiKeyFromStorageState(STORAGE_STATE_PATH),
    options
  );
}

/**
 * US-393: what the ledger does with a look-through request for this
 * portfolio (LS-261): `honoured` is false when it ignores the flag. Throws
 * on a broker error, so an outage fails the test rather than skipping it.
 */
export function ledgerLookthrough(
  portfolioId: string,
  businessDate: string,
  fields: string[],
  measures: string[],
  brokerUrl: string = BROKER_URL
): Promise<LookthroughProbe> {
  return grpcLedgerLookthrough(
    portfolioId,
    businessDate,
    fields,
    measures,
    brokerUrl,
    apiKeyFromStorageState(STORAGE_STATE_PATH)
  );
}

/**
 * Does the price service hold any AAPL close (US-250)? Ask with the key the
 * server under test draws the homepage chart with (FT_HOMEPAGE_API_KEY,
 * which scripts/checks/e2e.sh exports to both), never the session's.
 */
export function priceServiceHasAaplCloses(
  apiKey: string,
  brokerUrl: string = BROKER_URL
): Promise<boolean> {
  return priceServiceHasCloses("AAPL", brokerUrl, apiKey);
}

/**
 * US-419: does the price service hold a stored price for the security with
 * this CUSIP? Asked with the session's key, as the security page reads it.
 * A broker error throws, so an outage fails the test rather than skipping.
 */
export function priceServiceHasCusipPrices(
  cusip: string,
  brokerUrl: string = BROKER_URL
): Promise<boolean> {
  return priceServiceHasCloses(
    cusip,
    brokerUrl,
    apiKeyFromStorageState(STORAGE_STATE_PATH),
    "CUSIP"
  );
}

/**
 * US-418: does the ledger hold `ticker`'s `to`-for-`from` split on
 * `exDate`? Asked through the broker with the run's session key, every
 * page of SearchCorporateActions. Throws on a broker error.
 */
export function ledgerHasSplit(
  ticker: string,
  exDate: string,
  ratio: { from: number; to: number },
  brokerUrl: string = BROKER_URL
): Promise<boolean> {
  return grpcLedgerHasSplit(
    ticker,
    exDate,
    ratio,
    brokerUrl,
    apiKeyFromStorageState(STORAGE_STATE_PATH)
  );
}
