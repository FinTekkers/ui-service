/**
 * US-460: the events for /data/prices' chart, read after the prices so the
 * page streams them. Never rejects: a failed read resolves to an error the
 * page shows in one line, and the prices and chart still show.
 *
 * - Stocks and ETFs (CORPORATE_ACTION_TYPES): the stored dividends and
 *   splits (SearchCorporateActions, as the security page reads them).
 * - Bonds whose schedule is "computed": one RunCashflowSchedule call, valued
 *   as of the oldest stored price at that price, as stored, so past coupons
 *   are included. An MBS pays monthly and keeps the plain chart: no call.
 * - Anything else, or a bond with no stored price: null, with no call.
 */
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { armFor } from "$lib/productInputs";
import { fromDecimalProto } from "$lib/decimal";
import {
  cashflowScheduleSupport,
  RunCashflowSchedule,
  serviceErrorText,
} from "$lib/valuation";
import { fetchSecurityVersion } from "$lib/security";
import { CORPORATE_ACTION_TYPES } from "$lib/securityExtras";
import { fetchCorporateActions } from "$lib/server/corporate-actions";
import {
  EVENTS_ERROR,
  corporateActionEvents,
  couponEvents,
  type DateRange,
  type PriceEvents,
  type PriceEventsFamily,
} from "$lib/priceEvents";

export interface PriceEventsDeps {
  corporateActions?: (
    securityId: string,
    apiKey: string
  ) => ReturnType<typeof fetchCorporateActions>;
  securityVersion?: typeof fetchSecurityVersion;
  cashflows?: typeof RunCashflowSchedule;
}

export interface PriceEventsInput {
  /** Hyphenated UUID. */
  securityId: string;
  productType: string;
  /** securityData.cards.fixedIncome (the wrapper's isBond()). */
  fixedIncome: boolean;
  /** The oldest stored price: its value exactly as read, and its as-of. */
  oldest: { value: string; asOfMs: number } | null;
  range: DateRange;
  view: "split-adjusted" | "as-traded" | null;
  /** YYYY-MM-DD: TIPS and FRN coupons on or before it, the next after. */
  today: string;
}

/** Which events the security's chart can have; null for none (BTC, an
 * index, cash). */
export function priceEventsFamily(sec: {
  productType: string;
  fixedIncome: boolean;
}): PriceEventsFamily | null {
  if (CORPORATE_ACTION_TYPES.includes(sec.productType)) {
    return "corporate-actions";
  }
  return sec.fixedIncome ? "coupons" : null;
}

function failed(family: PriceEventsFamily, what: string, e: unknown) {
  console.error(`Price events: ${what} failed:`, serviceErrorText(e));
  return { status: "error" as const, message: EVENTS_ERROR[family] };
}

export async function priceEventsFor(
  input: PriceEventsInput,
  apiKey: string | undefined,
  deps: PriceEventsDeps = {}
): Promise<PriceEvents | null> {
  const family = priceEventsFamily(input);
  if (family === "corporate-actions") {
    try {
      const actions = await (deps.corporateActions ?? fetchCorporateActions)(
        input.securityId,
        apiKey ?? ""
      );
      return {
        status: "ok",
        family,
        events: corporateActionEvents(actions, input.view, input.range),
        nextCoupon: null,
      };
    } catch (e) {
      return failed(family, "SearchCorporateActions", e);
    }
  }
  if (family !== "coupons" || !input.oldest) return null;

  let version;
  try {
    version = await (deps.securityVersion ?? fetchSecurityVersion)(
      input.securityId,
      apiKey
    );
  } catch (e) {
    return failed(family, "Security/GetByIds", e);
  }
  if (!version) {
    return failed(family, "Security/GetByIds", new Error("no such security"));
  }
  const proto = version.proto;
  if (cashflowScheduleSupport(proto) !== "computed") return null;
  const arm = armFor(proto);
  if (arm === "mbs") return null;

  try {
    const rows = await (deps.cashflows ?? RunCashflowSchedule)(
      proto,
      input.oldest.value,
      apiKey,
      { asOf: ZonedDateTime.from(new Date(input.oldest.asOfMs)) }
    );
    const face = fromDecimalProto(proto.getBondDetails()?.getFaceValue());
    return {
      status: "ok",
      family,
      ...couponEvents(rows, {
        arm,
        face: face || null,
        range: input.range,
        today: input.today,
      }),
    };
  } catch (e) {
    return failed(family, "RunCashflowSchedule", e);
  }
}
