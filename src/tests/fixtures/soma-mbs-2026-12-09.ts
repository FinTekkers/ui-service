/**
 * US-394: one H.4.1 week of /treasuries2's mortgage-backed tie-out, as the
 * ledger's SOMA search (grouped by PRODUCT_TYPE) and the H.4.1 series return
 * it. The figures are the approved design's: SOMA agency MBS $2,031.46B plus
 * CMBS $8.37B, one MORTGAGE_BACKED row of $2,039.83B, against an H.4.1 line
 * of $2,039.80B. The H.4.1 price is in dollars, as macro/fed_h41.py stores
 * it (FRED's $ millions × 1e6), stamped 00:00 UTC on the week.
 */
import type { SomaRow } from "../../lib/server/free-soma";

export const WEEK = "2026-12-09";

const treasury = (productType: string, directedQuantity: string): SomaRow => ({
  cusip: null,
  productType,
  maturityDate: null,
  directedQuantity,
  inflationCompensation: null,
});

/** The week's rows: Treasuries and the cash leg are not in the tie-out. */
export const ROWS: SomaRow[] = [
  treasury("TREASURY_NOTE", "2020907948900"),
  treasury("TBILL", "598905926700"),
  treasury("CURRENCY", "-21499954794863.722001"),
  treasury("MORTGAGE_BACKED", "2039830000000"),
];

/** H.4.1's MBS line for the week, in dollars. */
export const H41_DOLLARS = "2039800000000.00";

/** What the card shows, in $ billions. */
export const SHOWN = { soma: "2,039.83", h41: "2,039.80", difference: "+0.03" };

/** A week where SOMA is below H.4.1 by more than the tolerance. */
export const BELOW = {
  rows: [treasury("MORTGAGE_BACKED", "2034530000000")],
  h41: "2042110000000.00",
  shown: { soma: "2,034.53", h41: "2,042.11", difference: "−7.58" },
};
