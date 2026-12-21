// US-394: what /treasuries2's mortgage-backed tie-out card shows, built on
// the server (src/lib/server/soma-mbs.ts): display strings only. SOMA's
// mortgage-backed holdings are one line, agency MBS and CMBS together, as
// H.4.1's MBS line includes both (owner ruling, 20 Dec).

/** The card's row labels and their sources, in order. */
export const MBS_TIEOUT_LABELS = {
  soma: "SOMA mortgage-backed securities (agency MBS and CMBS)",
  somaSource: "NY Fed SOMA holdings",
  h41: "H.4.1 mortgage-backed securities",
  h41Source: "Fed H.4.1, table 1",
  difference: "Difference (SOMA − H.4.1)",
} as const;

/** How far apart the two lines may be and still tie out, in $ billions
 * (the approved design). */
export const MBS_TIEOUT_TOLERANCE_B = 0.1;

export interface MbsTieOutView {
  /** The H.4.1 week (a Wednesday, ISO) and the same in words. */
  week: string;
  weekLabel: string;
  /** Par in $ billions to the cent, e.g. "2,039.83"; null when not loaded. */
  soma: string | null;
  /** The H.4.1 line, same units; null when not loaded. */
  h41: string | null;
  /** soma − h41 as shown, signed, e.g. "+0.03" or "−7.58"; null unless
   * both lines loaded. */
  difference: string | null;
  /** Whether the difference is within MBS_TIEOUT_TOLERANCE_B; null unless
   * both lines loaded. */
  withinTolerance: boolean | null;
  /** When over the tolerance: which line is higher, and by how much. */
  finding: string | null;
  /** Why there is no tie-out for the week; null when both lines loaded. */
  error: string | null;
}
