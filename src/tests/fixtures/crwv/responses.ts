/**
 * US-424: the CRWV fixtures that /free/corporate-bond/crwv-2030's loader and
 * its code samples are run on: the seeded security (with a fixed UUID, so
 * the requests that carry it are stable), the ISIN search's response, and a
 * fake valuation-service.
 *
 * The fake answers each request with values unique to its measures, face
 * and clean price, and answers equal requests with the same response
 * object. So two runs that make the same calls receive the same objects,
 * and a result read from the wrong call (the 100-face run for DV01, one
 * sweep price for another) never matches.
 */
import { QuerySecurityResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js";
import type { ValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_request_pb.js";
import { ValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js";
import { CashflowProto } from "@fintekkers/ledger-models/node/fintekkers/models/valuation/cashflow_pb.js";
import { MeasureMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { crwvSecurityProto } from "../../../../scripts/lib/seed-crwv-2030";

const { MeasureProto } = measure_pkg;

export const CRWV_UUID = "6f1c2d3e-4a5b-4c6d-8e7f-90a1b2c3d4e5";

/** The seeded CRWV security, as the ledger returns it. */
export function crwvSecurity(): SecurityProto {
  return crwvSecurityProto(new UUID(UUID.fromString(CRWV_UUID)));
}

/** Security.Search's one response for the CRWV ISIN. */
export function searchResponse(): QuerySecurityResponseProto {
  return new QuerySecurityResponseProto().setSecurityResponseList([
    crwvSecurity(),
  ]);
}

/** A request's clean price, face (DIRECTED_QUANTITY) and measures. */
export function requestKey(request: ValuationRequestProto): string {
  const price = fromDecimalProto(
    request.getProductInput()?.getBond()?.getCleanPrice()
  );
  const face = fromDecimalProto(
    request
      .getPositionInput()
      ?.getMeasuresList()
      .find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY)
      ?.getMeasureDecimalValue()
  );
  return `${request.getMeasuresList().join(",")}@${price}x${face}`;
}

/** A finite decimal unique to the measure, price and face. */
function fakeValue(measure: number, price: string, face: string): string {
  return `${measure}.${price.replace(".", "")}0${face.length}424`;
}

function date(year: number, month: number, day: number): LocalDateProto {
  return new LocalDateProto().setYear(year).setMonth(month).setDay(day);
}

const answers = new Map<string, ValuationResponseProto>();

/** The fake valuation-service's response to `request`: the same object for
 * the same price, face and measures. */
export function valuationResponse(
  request: ValuationRequestProto
): ValuationResponseProto {
  const key = requestKey(request);
  const known = answers.get(key);
  if (known) return known;
  const [, price, face] = /@(.*)x(.*)$/.exec(key) ?? [];
  const response = new ValuationResponseProto().setSettlementDate(
    date(2026, 12, 1)
  );
  for (const measure of request.getMeasuresList()) {
    response.addMeasureResults(
      new MeasureMapEntry()
        .setMeasure(measure)
        .setMeasureDecimalValue(toDecimalProto(fakeValue(measure, price, face)))
    );
  }
  if (
    request.getMeasuresList().includes(MeasureProto.PRESENT_VALUE_CASHFLOWS)
  ) {
    response.addCashflows(
      new CashflowProto()
        .setCashflowDate(date(2030, 6, 1))
        .setFvAmount(toDecimalProto("1000"))
        .setPvAmount(toDecimalProto(fakeValue(0, price, face)))
    );
  }
  answers.set(key, response);
  return response;
}
