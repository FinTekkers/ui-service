// US-396: the price / total-return toggle on /free/btc-vs-spy,
// /free/tech-vs-sp500 and /free/sigma-moves. Both series come from
// Security.GetPriceSeries (Valuation.RunPriceSeries): "price" is its
// PRICE_RETURN series (closes back-adjusted for splits), "total" its
// TOTAL_RETURN series (dividends reinvested on the ex-date close). Labels
// only: no page computes either basis.

export type PriceBasis = "price" | "total";

/** One value per basis: each page's data carries both, so a toggle never
 * reloads. */
export type ByBasis<T> = Record<PriceBasis, T>;

/** The toggle's buttons, in order. */
export const PRICE_BASES: readonly { id: PriceBasis; label: string }[] = [
  { id: "price", label: "Price" },
  { id: "total", label: "Total return" },
];

/** A page opens on price; a reload returns to it (not kept in the URL). */
export const DEFAULT_BASIS: PriceBasis = "price";

/** How a title, legend or note names the basis shown. */
export function basisLabel(b: PriceBasis): "price" | "total return" {
  return b === "total" ? "total return" : "price";
}

/** "SPY total return", "BTCUSD price". */
export function legendFor(ticker: string, b: PriceBasis): string {
  return `${ticker} ${basisLabel(b)}`;
}

/** The note under every toggle. */
export const BASIS_NOTE =
  "Total return reinvests dividends on the ex-date close.";

/** US-396: the one basis sentence every toggled page shows, replacing
 * US-395's provider-adjusted closes sentence. */
export function seriesBasis(b: PriceBasis): string {
  return b === "total"
    ? "Series: total return from the Fintekkers valuation service: daily closes adjusted for splits, with each dividend reinvested at its ex-date close, before tax."
    : "Series: price from the Fintekkers valuation service: daily closes adjusted for splits, with no dividends.";
}
