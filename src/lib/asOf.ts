/**
 * US-488: the as-of a caller sends when it has only a date. It is the last
 * millisecond of that date in New York, labelled America/New_York, so a
 * close stamped late in the day still falls inside it and valuation-service
 * (VS-271) reads the date in the request's zone as the picked date.
 *
 * The maths is ledger-models' `endOfDay` (LM-707, first in 1.1.157); this
 * module only fixes the zone. Callers that want the current time keep
 * `ZonedDateTime.now()`.
 */
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  endOfDay,
  fromInstant,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";

/** The zone a business date is read in. */
export const BUSINESS_ZONE = "America/New_York";

/** The end of `isoDate` (YYYY-MM-DD) in New York, as a zoned as-of. Throws
 * ledger-models' ModelValidationError on a malformed date. */
export function asOfFromDate(isoDate: string): ZonedDateTime {
  return new ZonedDateTime(
    fromInstant(endOfDay(isoDate, BUSINESS_ZONE), BUSINESS_ZONE)
  );
}
