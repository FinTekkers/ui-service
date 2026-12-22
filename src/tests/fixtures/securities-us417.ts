/**
 * US-417 fixtures: one stored security per product family the securities
 * grid and /data/securities/<uuid> show (bond, TIPS, FRN, MBS, T-bill,
 * equity, cash), plus the edge cases the item pins: an equity with no
 * first_trade_date, and a bond with no issuance quantity and no maturity.
 *
 * Specs only, no ledger-models imports: Vitest builds the protos from its
 * own (vite-transformed) ledger-models, and the e2e mock broker from the
 * CommonJS copy it loads with createRequire. Both pass that copy in as
 * `lm` to buildUs417Proto.
 */

export const US417_AS_OF = "2026-12-21T18:00:00Z";

export interface Us417Fixture {
  uuid: string;
  productType: string; // ProductTypeProto name
  assetClass: string;
  issuerName: string;
  identifierType: string; // IdentifierTypeProto name
  identifier: string;
  // bond_details.issue_date: a bond's issue date, and the field the
  // ledger-models wrapper's getIssueDate() reads for cash.
  issueDate?: string;
  firstTradeDate?: string; // equity_details.first_trade_date
  maturityDate?: string;
  datedDate?: string;
  couponRate?: string;
  couponType?: string; // CouponTypeProto name
  couponFrequency?: string; // CouponFrequencyProto name
  faceValue?: string;
  // An issuance record, with this post-auction outstanding quantity
  // (null: the record has no quantity).
  issuance?: { outstanding: string | null };
  settlementCurrency?: string;
}

export const US417_SECURITIES = {
  bond: {
    uuid: "41700000-0000-4000-8000-000000000001",
    productType: "TREASURY_NOTE",
    assetClass: "RATES",
    issuerName: "US Government",
    identifierType: "CUSIP",
    identifier: "91282CJL6",
    issueDate: "2023-11-30",
    datedDate: "2023-11-30",
    maturityDate: "2030-11-30",
    couponRate: "4.375",
    couponType: "FIXED",
    couponFrequency: "SEMIANNUALLY",
    faceValue: "1000",
    issuance: { outstanding: "72416000000" },
    settlementCurrency: "USD",
  },
  tips: {
    uuid: "41700000-0000-4000-8000-000000000002",
    productType: "TIPS",
    assetClass: "RATES",
    issuerName: "US Government",
    identifierType: "CUSIP",
    identifier: "912810RL4",
    issueDate: "2015-02-15",
    datedDate: "2015-02-15",
    maturityDate: "2045-02-15",
    couponRate: "0.75",
    couponType: "FIXED",
    couponFrequency: "SEMIANNUALLY",
    faceValue: "1000",
    settlementCurrency: "USD",
  },
  frn: {
    uuid: "41700000-0000-4000-8000-000000000003",
    productType: "TREASURY_FRN",
    assetClass: "RATES",
    issuerName: "US Government",
    identifierType: "CUSIP",
    identifier: "91282CLM1",
    issueDate: "2024-10-31",
    datedDate: "2024-10-31",
    maturityDate: "2026-10-31",
    couponType: "FLOAT",
    couponFrequency: "QUARTERLY",
    faceValue: "1000",
    settlementCurrency: "USD",
  },
  mbs: {
    uuid: "41700000-0000-4000-8000-000000000004",
    productType: "MORTGAGE_BACKED",
    assetClass: "CREDIT",
    issuerName: "Fannie Mae",
    identifierType: "CUSIP",
    identifier: "3140XQ7K2",
    issueDate: "2024-03-01",
    datedDate: "2024-03-01",
    maturityDate: "2054-03-01",
    couponRate: "5.5",
    couponType: "FIXED",
    couponFrequency: "MONTHLY",
    faceValue: "1000",
    settlementCurrency: "USD",
  },
  tbill: {
    uuid: "41700000-0000-4000-8000-000000000005",
    productType: "TBILL",
    assetClass: "RATES",
    issuerName: "US Government",
    identifierType: "CUSIP",
    identifier: "912797KX4",
    issueDate: "2026-10-01",
    maturityDate: "2027-01-28",
    faceValue: "1000",
    settlementCurrency: "USD",
  },
  equity: {
    uuid: "41700000-0000-4000-8000-000000000006",
    productType: "COMMON_STOCK",
    assetClass: "EQUITY",
    issuerName: "Apple Inc",
    identifierType: "EXCH_TICKER",
    identifier: "AAPL",
    firstTradeDate: "1980-12-12",
    settlementCurrency: "USD",
  },
  equityNoDate: {
    uuid: "41700000-0000-4000-8000-000000000007",
    productType: "COMMON_STOCK",
    assetClass: "EQUITY",
    issuerName: "Microsoft Corp",
    identifierType: "EXCH_TICKER",
    identifier: "MSFT",
    settlementCurrency: "USD",
  },
  cash: {
    uuid: "41700000-0000-4000-8000-000000000008",
    productType: "CURRENCY",
    assetClass: "CASH",
    issuerName: "US Government",
    identifierType: "CASH",
    identifier: "USD",
    issueDate: "1792-04-02",
    settlementCurrency: "USD",
  },
  bondNoQtyNoMaturity: {
    uuid: "41700000-0000-4000-8000-000000000009",
    productType: "TREASURY_BOND",
    assetClass: "RATES",
    issuerName: "US Government",
    identifierType: "CUSIP",
    identifier: "912810TX6",
    issueDate: "2024-02-15",
    couponRate: "4.5",
    couponType: "FIXED",
    couponFrequency: "SEMIANNUALLY",
    faceValue: "1000",
    issuance: { outstanding: null },
    settlementCurrency: "USD",
  },
} satisfies Record<string, Us417Fixture>;

/** The ledger-models pieces buildUs417Proto needs (any copy of them). */
export interface Us417LedgerModels {
  SecurityProto: any;
  BondDetailsProto: any;
  EquityDetailsProto: any;
  CashDetailsProto: any;
  IssuanceProto: any;
  IdentifierProto: any;
  LocalDateProto: any;
  ProductTypeProto: Record<string, any>;
  IdentifierTypeProto: Record<string, any>;
  CouponTypeProto: Record<string, any>;
  CouponFrequencyProto: Record<string, any>;
  UUID: any;
  ZonedDateTime: any;
  encodeDecimal: (v: any) => any;
  parseDecimalString: (s: string) => any;
}

function enumValue(e: Record<string, any>, name: string): number {
  if (!Object.prototype.hasOwnProperty.call(e, name)) {
    throw new Error(`fixture: no enum value ${name}`);
  }
  return e[name];
}

/** A stored SecurityProto for `f`, as the security search streams it. */
export function buildUs417Proto(f: Us417Fixture, lm: Us417LedgerModels): any {
  const date = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d);
  };
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));

  const proto = new lm.SecurityProto()
    .setUuid(new lm.UUID(lm.UUID.fromString(f.uuid)).toUUIDProto())
    .setAsOf(lm.ZonedDateTime.from(new Date(US417_AS_OF)).toProto())
    .setProductType(enumValue(lm.ProductTypeProto, f.productType))
    .setAssetClass(f.assetClass)
    .setIssuerName(f.issuerName)
    .setIdentifiersList([
      new lm.IdentifierProto()
        .setIdentifierType(enumValue(lm.IdentifierTypeProto, f.identifierType))
        .setIdentifierValue(f.identifier),
    ]);

  if (f.settlementCurrency) {
    proto.setSettlementCurrency(
      new lm.SecurityProto().setCashDetails(
        new lm.CashDetailsProto().setCashId(f.settlementCurrency)
      )
    );
  }

  if (f.firstTradeDate !== undefined || f.productType === "COMMON_STOCK") {
    const equity = new lm.EquityDetailsProto();
    if (f.firstTradeDate) equity.setFirstTradeDate(date(f.firstTradeDate));
    proto.setEquityDetails(equity);
  }

  const hasBondDetails =
    f.issueDate ||
    f.maturityDate ||
    f.couponRate ||
    f.faceValue ||
    f.issuance !== undefined;
  if (hasBondDetails) {
    const bond = new lm.BondDetailsProto();
    if (f.issueDate) bond.setIssueDate(date(f.issueDate));
    if (f.datedDate) bond.setDatedDate(date(f.datedDate));
    if (f.maturityDate) bond.setMaturityDate(date(f.maturityDate));
    if (f.couponRate) bond.setCouponRate(decimal(f.couponRate));
    if (f.couponType)
      bond.setCouponType(enumValue(lm.CouponTypeProto, f.couponType));
    if (f.couponFrequency)
      bond.setCouponFrequency(
        enumValue(lm.CouponFrequencyProto, f.couponFrequency)
      );
    if (f.faceValue) bond.setFaceValue(decimal(f.faceValue));
    if (f.issuance) {
      const issuance = new lm.IssuanceProto();
      if (f.issuance.outstanding !== null) {
        issuance.setPostAuctionOutstandingQuantity(
          decimal(f.issuance.outstanding)
        );
      }
      bond.setIssuanceInfoList([issuance]);
    }
    proto.setBondDetails(bond);
  }
  return proto;
}
