/**
 * US-394: /treasuries2's mortgage-backed tie-out: SOMA's mortgage-backed
 * holdings for one H.4.1 week against H.4.1's MBS line for that week, both
 * read through the broker.
 *
 * SOMA: one position search for the week (free-soma.ts's somaRequest),
 * grouped by PRODUCT_TYPE, with DIRECTED_QUANTITY; the MORTGAGE_BACKED rows'
 * par is summed. Agency MBS and CMBS are one product type in the ledger, and
 * H.4.1's line covers both (owner ruling, 20 Dec), so they are one line.
 *
 * H.4.1: the FED_H41_MBS_OUTRIGHT series market-data-inputs loads
 * (macro/fed_h41.py, FRED WSHOMCB): one price per Wednesday, in dollars,
 * stamped 00:00 UTC on the week. Read with the price `Search`, as cpi.ts
 * reads CPI-U.
 *
 * The difference is the two lines as shown, rounded to the cent of $1B, so
 * it always adds up. Nothing is priced here. A line that fails or is
 * missing is never filled in: the card says why, with no difference.
 */
import Decimal from "decimal.js";
import { DateRangeProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/date_range_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { searchSeriesPrices } from "$lib/fixings";
import { searchPositions } from "$lib/positions";
import { FetchSecurityProtoByIdentifier } from "$lib/security";
import { somaWeek, weekLabel } from "$lib/free/soma";
import { MBS_TIEOUT_TOLERANCE_B, type MbsTieOutView } from "$lib/somaMbs";
import { somaRequest, somaRowOf, type SomaRow } from "./free-soma";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

/** The H.4.1 MBS line's SERIES_ID identifier. */
export const H41_MBS_SERIES_ID = "FED_H41_MBS_OUTRIGHT";

/** The week's search: one row per product type. */
export const MBS_TIEOUT_FIELDS = [FieldProto.PRODUCT_TYPE];
export const MBS_TIEOUT_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/** The ledger product types in H.4.1's MBS line. */
const MORTGAGE_TYPES = new Set(["MORTGAGE_BACKED"]);

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * SOMA's mortgage-backed par for the week, in dollars, from its rows. Null
 * when no row is mortgage-backed or one has no quantity: absent is not zero.
 */
export function somaMortgageBackedPar(rows: SomaRow[]): Decimal | null {
  let par = new Decimal(0);
  let found = 0;
  for (const row of rows) {
    if (!MORTGAGE_TYPES.has(row.productType)) continue;
    if (!row.directedQuantity) return null;
    par = par.plus(row.directedQuantity);
    found++;
  }
  return found > 0 ? par : null;
}

/** Dollars → whole cents of $1B. */
const centsOfBillion = (d: Decimal) => d.dividedBy(1e7).round().toNumber();

/** Cents of $1B → "2,039.83". */
function billions(cents: number): string {
  return (Math.abs(cents) / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** Cents of $1B → "+0.03" or "−7.58" (U+2212); zero is "0.00". */
function signedBillions(cents: number): string {
  if (cents === 0) return billions(0);
  return `${cents < 0 ? "−" : "+"}${billions(cents)}`;
}

/**
 * The card for `week` from the two lines in dollars. `reasons` says why a
 * line is null when it failed; the SOMA line's reason comes first.
 */
export function mbsTieOutView(
  week: string,
  soma: Decimal | null,
  h41: Decimal | null,
  reasons: { soma?: string; h41?: string } = {}
): MbsTieOutView {
  const label = weekLabel(week);
  const s = soma && centsOfBillion(soma);
  const h = h41 && centsOfBillion(h41);
  const base = {
    week,
    weekLabel: label,
    soma: s === null ? null : billions(s),
    h41: h === null ? null : billions(h),
  };
  if (s === null || h === null) {
    const error =
      s === null
        ? reasons.soma ??
          `No SOMA mortgage-backed holdings are loaded for ${label}, so no difference is shown.`
        : reasons.h41 ??
          `The H.4.1 MBS line for ${label} is not loaded, so no difference is shown.`;
    return {
      ...base,
      difference: null,
      withinTolerance: null,
      finding: null,
      error,
    };
  }
  const diff = s - h;
  const withinTolerance = Math.abs(diff) <= MBS_TIEOUT_TOLERANCE_B * 100;
  return {
    ...base,
    difference: signedBillions(diff),
    withinTolerance,
    finding: withinTolerance
      ? null
      : `SOMA holdings are $${billions(diff)}B ${
          diff < 0 ? "below" : "above"
        } the H.4.1 line this week. The figures are shown as loaded, with no adjustment to make them tie.`,
    error: null,
  };
}

/** The H.4.1 MBS line for `week`, in dollars, or null when the series or
 * the week's price is not loaded. Rejects on a service error. */
export async function fetchH41Mbs(
  week: string,
  apiKey: string
): Promise<Decimal | null> {
  let seriesId: string | undefined;
  try {
    const series = await FetchSecurityProtoByIdentifier(
      IdentifierTypeProto.SERIES_ID,
      H41_MBS_SERIES_ID,
      apiKey
    );
    seriesId = UUID.fromUUIDProto(series.getUuid())?.toString();
  } catch (error) {
    if (/^No security found/.test((error as Error)?.message ?? "")) return null;
    throw error;
  }
  if (!seriesId) return null;
  const start = Date.parse(`${week}T00:00:00Z`);
  const points = await searchSeriesPrices(
    seriesId,
    (request) => {
      const range = new DateRangeProto();
      stampOwn(range);
      range.setStart(ZonedDateTime.from(new Date(start)).toProto());
      range.setEnd(ZonedDateTime.from(new Date(start + DAY_MS)).toProto());
      request.setDateRange(range);
    },
    apiKey
  );
  // The week's UTC day; the latest stamp wins if an older one is loaded.
  const inWeek = points
    .filter((p) => p.at >= start && p.at < start + DAY_MS)
    .sort((a, b) => a.at - b.at);
  const latest = inWeek[inWeek.length - 1];
  return latest ? new Decimal(latest.value) : null;
}

/** SOMA's mortgage-backed par for `week`, in dollars, or null when none is
 * loaded. Rejects on a service error. */
export async function fetchSomaMortgageBacked(
  week: string,
  apiKey: string
): Promise<Decimal | null> {
  const positions = await searchPositions(
    somaRequest(week, MBS_TIEOUT_FIELDS, MBS_TIEOUT_MEASURES).toProto(),
    apiKey
  );
  return somaMortgageBackedPar(positions.map(somaRowOf));
}

/**
 * The tie-out for the H.4.1 week of `requested` (?week=, snapped to its
 * Wednesday; the latest week when missing, invalid or after `now`). Never
 * rejects: a failed read makes that line missing, with the reason.
 */
export async function loadMbsTieOut(
  requested: string | null,
  now: Date,
  apiKey: string
): Promise<MbsTieOutView> {
  const week = somaWeek(requested, now.toISOString().slice(0, 10));
  const label = weekLabel(week);
  const failed = (what: string) => (error: unknown) => {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch ${what} for ${week}`,
      (error as Error)?.message
    );
    return null;
  };
  const reasons: { soma?: string; h41?: string } = {};
  const [soma, h41] = await Promise.all([
    fetchSomaMortgageBacked(week, apiKey).catch((error) => {
      reasons.soma = `SOMA's mortgage-backed holdings for ${label} could not be loaded, so no difference is shown.`;
      return failed("SOMA mortgage-backed holdings")(error);
    }),
    fetchH41Mbs(week, apiKey).catch((error) => {
      reasons.h41 = `The H.4.1 MBS line for ${label} could not be loaded, so no difference is shown.`;
      return failed("the H.4.1 MBS line")(error);
    }),
  ]);
  return mbsTieOutView(week, soma, h41, reasons);
}
