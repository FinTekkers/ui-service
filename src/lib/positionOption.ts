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
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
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
const { IdentifierTypeProto } = identifier_type_pkg;

/** An option's terms as shown: strike as sent, expiry YYYY-MM-DD, Call or Put. */
export type OptionTerms = { strike: string; expiry: string; putCall: string };

/**
 * An option row's cells. status and priceDate are null when not sent.
 * US-474: statusCode is the ErrorCode name of the warning status came from
 * ("EXPIRED" or "MISSING_INPUT"), null with no status; osi is the option's
 * OSI identifier as stored, "" when it has none.
 */
export type OptionCells = OptionTerms & {
  status: string | null;
  statusCode: OptionStatusCode | null;
  osi: string;
  priceDate: string | null;
};

/** The ErrorCode names LS-332 gives an expired option's status. */
export type OptionStatusCode = "EXPIRED" | "MISSING_INPUT";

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
// absent, with code EXPIRED ("expired, awaiting exercise") or MISSING_INPUT
// ("underlier close missing for <date>"); market value's comes first.
const STATUS_CODES: Readonly<Record<number, OptionStatusCode>> = {
  [ErrorCode.EXPIRED]: "EXPIRED",
  [ErrorCode.MISSING_INPUT]: "MISSING_INPUT",
};
const STATUS_MEASURES: readonly number[] = [
  MeasureProto.MARKET_VALUE,
  MeasureProto.PROFIT_LOSS,
  MeasureProto.PROFIT_LOSS_PERCENT,
];

/** The ledger's status for the row's value: its text as sent and its code, or null. */
function statusOf(
  position: PositionProto
): { text: string; code: OptionStatusCode } | null {
  const warnings = position
    .getWarningsList()
    .filter((w) =>
      Object.prototype.hasOwnProperty.call(STATUS_CODES, w.getCode())
    );
  for (const measure of STATUS_MEASURES) {
    const warning = warnings.find((w) => w.getMeasure() === measure);
    const text = warning?.getDetail()?.getMessageForUser();
    if (warning && text) {
      return { text, code: STATUS_CODES[warning.getCode()] };
    }
  }
  return null;
}

/** The security's OSI identifier as stored, or "". */
function osiOf(security: SecurityProtoType): string {
  return (
    security
      .getIdentifiersList()
      .find((i) => i.getIdentifierType() === IdentifierTypeProto.OSI)
      ?.getIdentifierValue() ?? ""
  );
}

/**
 * An option position's cells, or null for any other product. The price
 * date is the PRICE field's as-of, so it is set only when the request
 * asked for PRICE (Price used, US-405).
 */
export function optionOfPosition(position: PositionProto): OptionCells | null {
  const security = securityOf(position);
  const terms = optionTermsOf(security);
  if (!security || !terms) return null;
  const status = statusOf(position);
  return {
    ...terms,
    status: status?.text ?? null,
    statusCode: status?.code ?? null,
    osi: osiOf(security),
    priceDate: isoDateOf(priceProtoOf(position)?.getAsOf()),
  };
}
