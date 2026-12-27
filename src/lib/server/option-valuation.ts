/**
 * US-472: the Valuation card of an option's /data/securities/<uuid> page.
 * One Security/GetValuation call through the broker (LM-704, served by
 * ledger-service LS-341) with the option's id, the date and the catalog's
 * option measures. ledger-service gathers the prices, curve and dividends;
 * this page never calls RunValuation for an option and never reads a curve,
 * dividends or an underlier price itself.
 *
 * Price dates come from the response's two stored prices, never from
 * option_inputs_used.price_date. Values are shown as returned; an absent
 * one carries the response's reason for it.
 */
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import type { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import type { WarningProto } from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { SecurityValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/security_valuation_request_pb.js";
import type { SecurityValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/security_valuation_response_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import grpc from "@grpc/grpc-js";
import { getServiceConnection } from "$lib/grpc-auth";
import { asOfFromDate } from "$lib/asOf";
import { fromDecimalProto } from "$lib/decimal";
import {
  securityOptionMeasures,
  type CatalogMeasure,
} from "$lib/measureCatalog";
import { asOfMillis, priceValueOf } from "$lib/server/closes";
import { serviceErrorText } from "$lib/valuation";
import type {
  AbsenceReason,
  OptionTile,
  OptionValuation,
  UsedDividend,
  UsedPrice,
} from "$lib/optionValuation";
import { isOption as isOptionSecurity } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";

const { ErrorCode } = error_pkg;

/** The call's deadline: a slow valuation becomes the card's error state. */
export const OPTION_VALUATION_DEADLINE_MS = 20000;

/**
 * True for an option, by ledger-models' option test (option_rules.isOption,
 * the one US-471's positions columns use); false for anything it can't read.
 */
export function isOption(security: SecurityProto): boolean {
  try {
    return isOptionSecurity(security);
  } catch {
    return false;
  }
}

// jspb enums are plain name → number objects, with no reverse mapping.
function errorCodeName(value: number): string {
  for (const [name, v] of Object.entries(ErrorCode)) {
    if (v === value) return name;
  }
  return String(value);
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function isoOf(d: LocalDateProto | undefined): string | null {
  if (!d) return null;
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

/** A stored price's value as stored and its UTC date, as latest-price reads
 * them; null when the response has no such price or it has no value. */
function usedPrice(price: PriceProto | undefined): UsedPrice | null {
  if (!price) return null;
  try {
    return {
      value: priceValueOf(price),
      date: new Date(asOfMillis(price)).toISOString().slice(0, 10),
    };
  } catch {
    return null;
  }
}

function reasonOf(warning: WarningProto): AbsenceReason {
  return {
    code: errorCodeName(warning.getCode()),
    message: warning.getDetail()?.getMessageForUser() ?? "",
  };
}

/**
 * The card's data from one GetValuation response. Pure. A tile's value is
 * the returned decimal string; when it is absent the reason is the warning
 * naming that measure, else the first warning about no one measure, else
 * null. Nothing is computed or defaulted.
 */
export function optionValuationView(
  response: SecurityValuationResponseProto,
  measures: CatalogMeasure[] = securityOptionMeasures()
): OptionValuation {
  const valuation = response.getValuation();
  if (!valuation) {
    return { state: "error", message: "The response carried no valuation." };
  }
  const values = new Map<number, string>();
  for (const entry of valuation.getMeasureResultsList()) {
    const value = fromDecimalProto(entry.getMeasureDecimalValue());
    if (value) values.set(entry.getMeasure(), value);
  }
  const summary = valuation.getSummary();
  const warnings = summary?.getWarningsList() ?? [];
  const unscoped = warnings.filter((w) => !w.getMeasure());

  const tiles: OptionTile[] = measures.map((m) => {
    const value = values.get(m.enum_value) ?? null;
    let reason: AbsenceReason | null = null;
    if (value === null) {
      const warning =
        warnings.find((w) => w.getMeasure() === m.enum_value) ?? unscoped[0];
      if (warning) reason = reasonOf(warning);
    }
    return {
      measure: m.name,
      label: m.display_name,
      units: m.units,
      value,
      reason,
    };
  });

  const dividends: UsedDividend[] = (
    valuation.getOptionInputsUsed()?.getDividendsList() ?? []
  ).map((input) => {
    const dividend = input.getDividend();
    return {
      exDate: isoOf(dividend?.getExDate()),
      payDate: isoOf(dividend?.getPayDate()),
      amount: fromDecimalProto(dividend?.getAmount()) || null,
      projected: input.getProjected(),
    };
  });

  const messages = [...(summary?.getErrorsList() ?? []), ...unscoped]
    .map((e) => e.getDetail()?.getMessageForUser())
    .filter((t): t is string => !!t);

  return {
    state: "ok",
    securityPrice: usedPrice(response.getSecurityPrice()),
    underlierPrice: usedPrice(response.getUnderlierPrice()),
    tiles,
    dividends,
    messages,
  };
}

/** `?asOf=YYYY-MM-DD` as the end of that day in New York; now when absent. */
function asOfTime(asOf: string | undefined): ZonedDateTime {
  return asOf ? asOfFromDate(asOf) : ZonedDateTime.now();
}

/** Security/GetValuation through the broker. Rejects on any failure,
 * including the deadline. */
export function getSecurityValuation(
  securityUuid: string,
  measures: number[],
  apiKey: string | undefined,
  asOf?: string
): Promise<SecurityValuationResponseProto> {
  const request = stampOwn(new SecurityValuationRequestProto())
    .setSecurityId(new UUID(UUID.fromString(securityUuid)).toUUIDProto())
    .setAsofDatetime(asOfTime(asOf).toProto())
    .setMeasuresList(measures);
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return new Promise((resolve, reject) =>
    client.getValuation(
      request,
      new grpc.Metadata(),
      { deadline: Date.now() + OPTION_VALUATION_DEADLINE_MS },
      (err, response) => (err ? reject(err) : resolve(response))
    )
  );
}

/** The card's state. Never rejects: a failed call is the error state. */
export async function optionValuationFor(
  securityUuid: string,
  apiKey: string | undefined,
  asOf?: string
): Promise<OptionValuation> {
  const measures = securityOptionMeasures();
  try {
    const response = await getSecurityValuation(
      securityUuid,
      measures.map((m) => m.enum_value),
      apiKey,
      asOf
    );
    return optionValuationView(response, measures);
  } catch (e) {
    console.error(`Error valuing the option ${securityUuid}:`, e);
    return { state: "error", message: serviceErrorText(e) };
  }
}
