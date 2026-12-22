/**
 * US-419: the Cashflows card's state for /data/securities/<uuid>. Each step
 * returns early, so a later one never runs:
 * 1. Equity, cash or unmapped: not-applicable. No price read, no call.
 * 2. The arm's measure list lacks PRESENT_VALUE_CASHFLOWS: unavailable
 *    (an MBS until VS-250). No price read, no call.
 * 3. No stored price: no-price. No call; never a default price.
 * 4. RunCashflowSchedule at the stored price: rows, or unavailable when it
 *    returns none, or error when it fails.
 */
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import {
  cashflowScheduleSupport,
  RunCashflowSchedule,
  scheduleRowsOf,
  serviceErrorText,
  type CashflowSchedule,
} from "$lib/valuation";
import { fetchLatestStoredPrice } from "$lib/server/latest-price";

export async function cashflowScheduleFor(
  securityUuid: string,
  security: SecurityProto,
  apiKey: string | undefined
): Promise<CashflowSchedule> {
  const support = cashflowScheduleSupport(security);
  if (support === "none") return { state: "not-applicable" };
  if (support === "not-computed") {
    return { state: "unavailable", reason: "not-computed" };
  }

  let price;
  try {
    price = await fetchLatestStoredPrice(securityUuid, apiKey);
  } catch (e) {
    console.error(`Error reading the price of ${securityUuid}:`, e);
    return {
      state: "error",
      message: `Could not read the stored price: ${serviceErrorText(e)}`,
    };
  }
  if (!price) return { state: "no-price" };

  try {
    const rows = await RunCashflowSchedule(security, price.value, apiKey);
    return rows.length === 0
      ? { state: "unavailable", reason: "none-returned", price }
      : { state: "rows", price, rows: scheduleRowsOf(rows) };
  } catch (e) {
    console.error(`Error valuing the cashflows of ${securityUuid}:`, e);
    return { state: "error", message: serviceErrorText(e) };
  }
}
