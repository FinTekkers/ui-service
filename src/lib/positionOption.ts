/**
 * US-471: an option's terms, and an option position's cells, read as the
 * ledger sends them. gRPC-free, like $lib/positionPrice, so any bundle can
 * import it. Nothing here works out expiry or a value: the status is the
 * ledger's own warning text (LS-332), and a row with no MARKET_VALUE keeps
 * none.
 */
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import type { SecurityProto as SecurityProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";
import { isOption } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";
import { fromDecimalProto } from "$lib/decimal";
import { isoDateOf, priceProtoOf } from "$lib/positionPrice";

const { SecurityProto, OptionDetailsProto } = security_pkg;
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { ErrorCode } = error_pkg;

/** An option's terms as shown: strike as sent, expiry YYYY-MM-DD, Call or Put. */
export type OptionTerms = { strike: string; expiry: string; putCall: string };

/** An option row's cells. status and priceDate are null when not sent. */
export type OptionCells = OptionTerms & {
  status: string | null;
  priceDate: string | null;
};

const PUT_CALL: Record<number, string> = {
  [OptionDetailsProto.OptionType.CALL]: "Call",
  [OptionDetailsProto.OptionType.PUT]: "Put",
};

function isoDate(date: LocalDateProto | undefined): string {
  if (!date || !date.getYear()) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getYear()}-${pad(date.getMonth())}-${pad(date.getDay())}`;
}

/** The option's terms, or null when the security is not an option (ledger-models' isOption). */
export function optionTermsOf(
  security: SecurityProtoType | undefined
): OptionTerms | null {
  if (!security || !isOption(security)) return null;
  const option = security.getOptionDetails();
  return {
    strike: fromDecimalProto(option?.getStrike()) ?? "",
    expiry: isoDate(option?.getExpiryDate()),
    putCall: option ? PUT_CALL[option.getOptionType()] ?? "" : "",
  };
}

/** A position's SECURITY field, or undefined when it has none. */
function securityOf(position: PositionProto): SecurityProtoType | undefined {
  const bytes = position
    .getFieldsList()
    .find((f) => f.getField() === FieldProto.SECURITY)
    ?.getFieldValuePacked()
    ?.getValue_asU8();
  if (!bytes || bytes.length === 0) return undefined;
  try {
    return SecurityProto.deserializeBinary(bytes);
  } catch {
    return undefined;
  }
}

// LS-332 puts an expired option's reason on the value measures it left
// absent, with code EXPIRED or MISSING_INPUT; market value's comes first.
const STATUS_CODES: readonly number[] = [
  ErrorCode.EXPIRED,
  ErrorCode.MISSING_INPUT,
];
const STATUS_MEASURES: readonly number[] = [
  MeasureProto.MARKET_VALUE,
  MeasureProto.PROFIT_LOSS,
  MeasureProto.PROFIT_LOSS_PERCENT,
];

/** The ledger's status text for the row's value, as sent, or null. */
function statusOf(position: PositionProto): string | null {
  const warnings = position
    .getWarningsList()
    .filter((w) => STATUS_CODES.includes(w.getCode()));
  for (const measure of STATUS_MEASURES) {
    const text = warnings
      .find((w) => w.getMeasure() === measure)
      ?.getDetail()
      ?.getMessageForUser();
    if (text) return text;
  }
  return null;
}

/**
 * An option position's cells, or null for any other product. The price
 * date is the PRICE field's as-of, so it is set only when the request
 * asked for PRICE (Price used, US-405).
 */
export function optionOfPosition(position: PositionProto): OptionCells | null {
  const terms = optionTermsOf(securityOf(position));
  if (!terms) return null;
  return {
    ...terms,
    status: statusOf(position),
    priceDate: isoDateOf(priceProtoOf(position)?.getAsOf()),
  };
}
