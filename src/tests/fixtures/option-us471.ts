/**
 * US-471 fixtures: listed AMZN equity options (EQUITY_VANILLA, LM-685),
 * shaped like ledger-service's OptionFixtures (LS-327): American, physical,
 * multiplier 100, on a COMMON_STOCK underlier link, settling in USD.
 *
 * Specs only, no ledger-models imports, as in securities-us417: Vitest passes
 * its own ledger-models in as `lm`, the e2e mock broker its CommonJS copy.
 * The OSI symbols are written out here, as the ledger stores them; the UI
 * never builds one by hand.
 */

export const US471_AS_OF = "2026-12-21T18:00:00Z";

/** The AMZN stock the options are on. */
export const US471_AMZN = {
  uuid: "47100000-0000-4000-8000-000000000001",
  ticker: "AMZN",
};

export interface Us471Option {
  uuid: string;
  osi: string;
  root: string;
  expiry: string; // YYYY-MM-DD
  optionType: "CALL" | "PUT";
  strike: string;
}

export const US471_OPTIONS = {
  // The item's sample: AMZN 265 call expiring 16 Oct 2026.
  call: {
    uuid: "47100000-0000-4000-8000-000000000002",
    osi: "AMZN  261016C00265000",
    root: "AMZN",
    expiry: "2026-10-16",
    optionType: "CALL",
    strike: "265",
  },
  live: {
    uuid: "47100000-0000-4000-8000-000000000003",
    osi: "AMZN  270115C00265000",
    root: "AMZN",
    expiry: "2027-01-15",
    optionType: "CALL",
    strike: "265",
  },
  put: {
    uuid: "47100000-0000-4000-8000-000000000004",
    osi: "AMZN  261120P00200000",
    root: "AMZN",
    expiry: "2026-11-20",
    optionType: "PUT",
    strike: "200",
  },
} satisfies Record<string, Us471Option>;

/** The ledger-models pieces the builders need. */
export interface Us471Models {
  SecurityProto: any;
  OptionDetailsProto: any;
  EquityDetailsProto?: any;
  IdentifierProto: any;
  LocalDateProto: any;
  ProductTypeProto: Record<string, number>;
  IdentifierTypeProto: Record<string, number>;
  UUID: any;
  ZonedDateTime: any;
  encodeDecimal: (d: any) => any;
  parseDecimalString: (s: string) => any;
}

function asOfProto(lm: Us471Models) {
  return lm.ZonedDateTime.from(new Date(US471_AS_OF)).toProto();
}

function identifier(lm: Us471Models, type: string, value: string) {
  return new lm.IdentifierProto()
    .setIdentifierType(lm.IdentifierTypeProto[type])
    .setIdentifierValue(value);
}

/** The option's stored SecurityProto, as the ledger sends it. */
export function buildUs471Option(spec: Us471Option, lm: Us471Models): any {
  const [year, month, day] = spec.expiry.split("-").map(Number);
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  const link = new lm.SecurityProto()
    .setIsLink(true)
    .setUuid(new lm.UUID(lm.UUID.fromString(US471_AMZN.uuid)).toUUIDProto())
    .setAsOf(asOfProto(lm));
  const option = new lm.OptionDetailsProto()
    .setOptionType(lm.OptionDetailsProto.OptionType[spec.optionType])
    .setStrike(decimal(spec.strike))
    .setExpiryDate(
      new lm.LocalDateProto().setYear(year).setMonth(month).setDay(day)
    )
    .setExerciseStyle(lm.OptionDetailsProto.ExerciseStyle.AMERICAN)
    .setMultiplier(decimal("100"))
    .setSettlementType(lm.OptionDetailsProto.SettlementType.PHYSICAL)
    .setUnderlier(link)
    .setRootSymbol(spec.root)
    .setUnderlierProductType(lm.ProductTypeProto.COMMON_STOCK);
  return new lm.SecurityProto()
    .setUuid(new lm.UUID(lm.UUID.fromString(spec.uuid)).toUUIDProto())
    .setAsOf(asOfProto(lm))
    .setProductType(lm.ProductTypeProto.EQUITY_VANILLA)
    .setAssetClass("EQUITY")
    .setIssuerName("Amazon.com, Inc.")
    .setIdentifiersList([identifier(lm, "OSI", spec.osi)])
    .setOptionDetails(option);
}

/** The AMZN stock, found by its EXCH_TICKER. */
export function buildUs471Amzn(lm: Us471Models): any {
  return new lm.SecurityProto()
    .setUuid(new lm.UUID(lm.UUID.fromString(US471_AMZN.uuid)).toUUIDProto())
    .setAsOf(asOfProto(lm))
    .setProductType(lm.ProductTypeProto.COMMON_STOCK)
    .setAssetClass("EQUITY")
    .setIssuerName("Amazon.com, Inc.")
    .setIdentifiersList([identifier(lm, "EXCH_TICKER", US471_AMZN.ticker)]);
}
