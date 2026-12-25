/**
 * US-471: the option create form's values, and the OptionDetailsProto they
 * make. gRPC-free, so the page's live OSI preview and the server's create
 * action build the contract the same way.
 *
 * No option rule is checked here: the ledger runs ledger-models' rules and
 * the form lists its violations as sent. A value that can't be read (an
 * empty or non-decimal strike, a date that isn't YYYY-MM-DD, no call or
 * put) is left unset, so the ledger names that field. The OSI symbol is
 * only ever ledger-models' buildOsiSymbol (LM-685).
 */
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import type { OptionDetailsProto as OptionDetailsProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import { buildOsiSymbol } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";
import {
  activeProductTypes,
  isDescendantOf,
} from "@fintekkers/ledger-models/node/wrappers/models/security/product_hierarchy";
import { toDecimalProto } from "$lib/decimal";

const { OptionDetailsProto } = security_pkg;
const { LocalDateProto } = local_date_pkg;

/** The form's fields, as typed. Enum fields hold the generated enum name. */
export type OptionFormInput = {
  productType: string;
  underlier: string;
  root: string;
  expiry: string;
  putCall: string;
  strike: string;
  exerciseStyle: string;
  multiplier: string;
  settlementType: string;
};

export const OPTION_FORM_KEYS: readonly (keyof OptionFormInput)[] = [
  "productType",
  "underlier",
  "root",
  "expiry",
  "putCall",
  "strike",
  "exerciseStyle",
  "multiplier",
  "settlementType",
];

/** The active product types under OPTION in hierarchy.json, e.g. EQUITY_VANILLA. */
export const OPTION_PRODUCT_TYPES: readonly string[] =
  activeProductTypes().filter((name) => isDescendantOf(name, "OPTION"));

/** A generated enum's names, without its UNKNOWN (0) value. */
function namesOf(enumObject: object): string[] {
  return Object.entries(enumObject)
    .filter(([, value]) => typeof value === "number" && value !== 0)
    .map(([name]) => name);
}

export const OPTION_TYPES = namesOf(OptionDetailsProto.OptionType);
export const EXERCISE_STYLES = namesOf(OptionDetailsProto.ExerciseStyle);
export const SETTLEMENT_TYPES = namesOf(OptionDetailsProto.SettlementType);

/** `CASH_SETTLED` reads `Cash settled`. */
export function enumLabel(name: string): string {
  const text = name.replace(/_/g, " ").toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Each field's string as sent; a missing field is "". */
export function optionFormInputOf(form: FormData): OptionFormInput {
  const input = {} as OptionFormInput;
  for (const key of OPTION_FORM_KEYS) {
    const value = form.get(key);
    input[key] = typeof value === "string" ? value : "";
  }
  return input;
}

/** The enum value for an own-key name, or undefined (unset). */
function enumValue(enumObject: object, name: string): number | undefined {
  if (!Object.prototype.hasOwnProperty.call(enumObject, name)) return undefined;
  const value = (enumObject as Record<string, unknown>)[name];
  return typeof value === "number" ? value : undefined;
}

function decimalOrUnset(value: string) {
  try {
    return toDecimalProto(value);
  } catch {
    return undefined;
  }
}

function localDateOrUnset(value: string) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return undefined;
  return new LocalDateProto()
    .setYear(Number(parts[1]))
    .setMonth(Number(parts[2]))
    .setDay(Number(parts[3]));
}

/**
 * The contract terms the form sets. The underlier link and its product
 * type need the ledger's security, so the server adds them.
 */
export function optionDetailsOf(
  input: OptionFormInput
): OptionDetailsProtoType {
  const option = new OptionDetailsProto().setRootSymbol(input.root);
  const optionType = enumValue(OptionDetailsProto.OptionType, input.putCall);
  if (optionType !== undefined) option.setOptionType(optionType);
  const strike = decimalOrUnset(input.strike);
  if (strike) option.setStrike(strike);
  const expiry = localDateOrUnset(input.expiry);
  if (expiry) option.setExpiryDate(expiry);
  const style = enumValue(
    OptionDetailsProto.ExerciseStyle,
    input.exerciseStyle
  );
  if (style !== undefined) option.setExerciseStyle(style);
  const multiplier = decimalOrUnset(input.multiplier);
  if (multiplier) option.setMultiplier(multiplier);
  const settlement = enumValue(
    OptionDetailsProto.SettlementType,
    input.settlementType
  );
  if (settlement !== undefined) option.setSettlementType(settlement);
  return option;
}

/** ledger-models' OSI symbol for the form's terms, or undefined. */
export function osiSymbolOf(input: OptionFormInput): string | undefined {
  return buildOsiSymbol(optionDetailsOf(input));
}
