/**
 * US-488: what a caller with only a date must send, straight from
 * ledger-models' endOfDay (LM-707), and the same three parts read off a sent
 * LocalTimestampProto. Tests compare the zone as well as the instant: the
 * instant 2026-12-25T04:59:59.999Z labelled UTC reads as 25 Dec.
 */
import type { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { endOfDay } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";

export const NEW_YORK = "America/New_York";

export interface Stamp {
  seconds: number;
  nanos: number;
  timeZone: string;
}

/** The end of `date` (YYYY-MM-DD) in New York, labelled New York. */
export function nyEndOfDay(date: string): Stamp {
  const millis = endOfDay(date, NEW_YORK).toMillis();
  const seconds = Math.floor(millis / 1000);
  return {
    seconds,
    nanos: (millis - seconds * 1000) * 1_000_000,
    timeZone: NEW_YORK,
  };
}

/** A sent stamp's seconds, nanos and zone. */
export function stampOf(proto: LocalTimestampProto | undefined): Stamp {
  const timestamp = proto?.getTimestamp();
  return {
    seconds: timestamp?.getSeconds() ?? NaN,
    nanos: timestamp?.getNanos() ?? NaN,
    timeZone: proto?.getTimeZone() ?? "",
  };
}
