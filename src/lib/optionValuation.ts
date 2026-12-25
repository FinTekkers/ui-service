/**
 * US-472: the option security page's Valuation card, as plain data the card
 * renders. Built on the server from Security/GetValuation (LM-704, served
 * by ledger-service LS-341) in $lib/server/option-valuation; no figure is
 * computed, rounded or defaulted on the way.
 */

/** Why a measure has no value, as the response names it. */
export interface AbsenceReason {
  /** The ErrorCode name, e.g. NO_IMPLIED_VOLATILITY. */
  code: string;
  /** The warning's message_for_user, or "". */
  message: string;
}

/** One measure tile. Labels and units are the ledger-models catalog's. */
export interface OptionTile {
  measure: string;
  label: string;
  units: string | null;
  /** The decimal string exactly as returned, or null when absent. */
  value: string | null;
  /** When the value is absent: the response's reason, or null when the
   * response gave none (a valuation defect, shown as "No reason returned"). */
  reason: AbsenceReason | null;
}

/** A stored price the valuation used: its value as stored and its date. */
export interface UsedPrice {
  value: string;
  date: string;
}

/** One dividend the valuation used. */
export interface UsedDividend {
  exDate: string | null;
  payDate: string | null;
  amount: string | null;
  projected: boolean;
}

export type OptionValuation =
  | { state: "error"; message: string }
  | {
      state: "ok";
      /** The option's own stored price; null when the response has none. */
      securityPrice: UsedPrice | null;
      /** The underlier's stored price; null when the response has none. */
      underlierPrice: UsedPrice | null;
      tiles: OptionTile[];
      dividends: UsedDividend[];
      /** Response errors and warnings about no one measure, word for word. */
      messages: string[];
    };
