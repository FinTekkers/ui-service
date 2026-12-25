/**
 * US-417: the fixtures in fixtures/securities-us417.ts as Vitest-side
 * protos, ledger-models Security wrappers and securityDataOf rows.
 */
import {
  SecurityProto,
  BondDetailsProto,
  EquityDetailsProto,
  CashDetailsProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import { IssuanceProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/bond/issuance_pb";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import { CouponTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/coupon_type_pb";
import { CouponFrequencyProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/coupon_frequency_pb";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { securityDataOf, type securityData } from "$lib/security";
import {
  US417_SECURITIES,
  buildUs417Proto,
  type Us417Fixture,
} from "../fixtures/securities-us417";

export type Us417Key = keyof typeof US417_SECURITIES;

const LM = {
  SecurityProto,
  BondDetailsProto,
  EquityDetailsProto,
  CashDetailsProto,
  IssuanceProto,
  IdentifierProto,
  LocalDateProto,
  ProductTypeProto,
  IdentifierTypeProto,
  CouponTypeProto,
  CouponFrequencyProto,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

export function us417Proto(key: Us417Key): SecurityProto {
  return buildUs417Proto(US417_SECURITIES[key], LM);
}

/** US-472: any fixture's proto, e.g. an option from options-us472.ts. */
export function fixtureProto(f: Us417Fixture): SecurityProto {
  return buildUs417Proto(f, LM);
}

export function us417Row(key: Us417Key): securityData {
  return securityDataOf(Security.create(us417Proto(key)));
}
