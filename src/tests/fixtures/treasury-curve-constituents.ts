/**
 * US-413: eleven Treasury curve constituents, one per tenor bucket as of
 * mid-December 2026, and price rows with FedInvest's sides (bid = Sell,
 * ask = Buy) stamped at 22:30Z, after the curve route's T12:00 as-of. Only 912810UY2 (the 30Y, issued
 * 2026-11-16) is a real CUSIP; the others are placeholders.
 */
import {
  BondDetailsProto,
  SecurityProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { CouponTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/coupon_type_pb.js";
import { CouponFrequencyProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/coupon_frequency_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb.js";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { toDecimalProto } from "$lib/decimal";

export interface Constituent {
  uuid: string;
  cusip: string;
  tenor: string;
  issue: string;
  maturity: string;
  coupon: string;
}

const row = (
  n: number,
  cusip: string,
  tenor: string,
  issue: string,
  maturity: string,
  coupon: string
): Constituent => ({
  uuid: `00000000-0000-4000-8000-000000000${400 + n}`,
  cusip,
  tenor,
  issue,
  maturity,
  coupon,
});

export const CONSTITUENTS: Constituent[] = [
  row(1, "FIXTURE01", "1M", "2026-12-15", "2027-01-19", "0"),
  row(2, "FIXTURE03", "3M", "2026-12-15", "2027-03-18", "0"),
  row(3, "FIXTURE06", "6M", "2026-12-15", "2027-06-17", "0"),
  row(4, "FIXTURE12", "1Y", "2026-12-10", "2027-12-16", "0"),
  row(5, "FIXTURE24", "2Y", "2026-11-30", "2028-11-30", "3.5"),
  row(6, "FIXTURE36", "3Y", "2026-12-15", "2029-12-15", "3.625"),
  row(7, "FIXTURE60", "5Y", "2026-11-30", "2031-11-30", "3.75"),
  row(8, "FIXTURE84", "7Y", "2026-11-30", "2033-11-30", "4.0"),
  row(9, "FIXTURE120", "10Y", "2026-11-15", "2036-11-15", "4.25"),
  row(10, "FIXTURE240", "20Y", "2026-11-30", "2046-11-15", "4.625"),
  row(11, "912810UY2", "30Y", "2026-11-16", "2056-11-15", "4.75"),
];

export const TWENTY_YEAR = CONSTITUENTS[9];
export const THIRTY_YEAR = CONSTITUENTS[10];

function localDate(iso: string): LocalDateProto {
  const [y, m, d] = iso.split("-").map(Number);
  return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
}

function securityProto(c: Constituent): SecurityProto {
  const bill = c.coupon === "0";
  return new SecurityProto()
    .setUuid(new UUID(UUID.fromString(c.uuid)).toUUIDProto())
    .setProductType(
      bill ? ProductTypeProto.TBILL : ProductTypeProto.TREASURY_NOTE
    )
    .setIssuerName("US Government")
    .setIdentifiersList([
      new IdentifierProto()
        .setIdentifierValue(c.cusip)
        .setIdentifierType(IdentifierTypeProto.CUSIP),
    ])
    .setBondDetails(
      new BondDetailsProto()
        .setCouponType(bill ? CouponTypeProto.ZERO : CouponTypeProto.FIXED)
        .setCouponRate(toDecimalProto(c.coupon))
        .setCouponFrequency(CouponFrequencyProto.SEMIANNUALLY)
        .setFaceValue(toDecimalProto("100"))
        .setIssueDate(localDate(c.issue))
        .setDatedDate(localDate(c.issue))
        .setMaturityDate(localDate(c.maturity))
    );
}

/** The constituents as fetchSecuritiesByUuids returns them. */
export function securities(): Security[] {
  return CONSTITUENTS.map((c) => Security.create(securityProto(c)));
}

/** A price stamped at 22:30Z on `date`; only the given sides are set. */
export function priceRow(
  date: string,
  sides: { price?: string; bid?: string; ask?: string }
): PriceProto {
  const seconds = Date.parse(`${date}T22:30:00Z`) / 1000;
  const p = new PriceProto().setAsOf(
    new LocalTimestampProto()
      .setTimestamp(new Timestamp().setSeconds(seconds).setNanos(0))
      .setTimeZone("America/New_York")
  );
  if (sides.price) p.setPrice(toDecimalProto(sides.price));
  if (sides.bid) p.setBid(toDecimalProto(sides.bid));
  if (sides.ask) p.setAsk(toDecimalProto(sides.ask));
  return p;
}
