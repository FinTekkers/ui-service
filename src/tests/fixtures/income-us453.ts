/**
 * US-453: the JEPI golden fixture as the broker would send it, for the
 * income unit tests and the portfolios-page e2e mock broker. Two
 * portfolios hold 1,000 JEPI each and have one 409.06 dividend credit
 * each: PENDING in "JEPI golden owed", SETTLED in "JEPI golden settled".
 * Each also holds USD cash, which earns no dividend and has no
 * DIVIDEND_INCOME measure.
 *
 * JEPI is matched by ticker only: no CUSIP. The builders take the
 * ledger-models classes they need (any copy of them), so the CommonJS mock
 * broker and the ESM unit tests share one fixture.
 */

export const US453_AS_OF = "2026-12-23T15:00:00Z";
export const GOLDEN_CREDIT = "409.06";
/** US-477: the golden credit's dividend_id, the uuid of JEPI's 1 Dec 2026
 * DividendProto (US453_DIVIDENDS[0]). */
export const US453_DIVIDEND_ID = "45300000-0000-4000-8000-000000000200";

export const US453_PORTFOLIOS = {
  owed: {
    id: "45300000-0000-4000-8000-000000000001",
    name: "JEPI golden owed",
  },
  settled: {
    id: "45300000-0000-4000-8000-000000000002",
    name: "JEPI golden settled",
  },
};

export const US453_SECURITIES = {
  jepi: {
    uuid: "45300000-0000-4000-8000-0000000000e1",
    productType: "ETF",
    identifierType: "EXCH_TICKER",
    identifier: "JEPI",
  },
  usd: {
    uuid: "45300000-0000-4000-8000-0000000000c1",
    productType: "CURRENCY",
    identifierType: "CASH",
    identifier: "USD",
  },
};

type PortfolioKey = keyof typeof US453_PORTFOLIOS;
type SecurityKey = keyof typeof US453_SECURITIES;

/** Which Position/Search: no status filter, or SETTLEMENT_STATUS EQUALS. */
export type IncomeSearch = "ALL" | "PENDING" | "SETTLED";

/** Each search's rows: portfolio, security, DIVIDEND_INCOME (null: none). */
export const US453_INCOME: Record<
  IncomeSearch,
  [PortfolioKey, SecurityKey, string | null][]
> = {
  ALL: [
    ["owed", "jepi", GOLDEN_CREDIT],
    ["owed", "usd", null],
    ["settled", "jepi", GOLDEN_CREDIT],
    ["settled", "usd", null],
  ],
  PENDING: [
    ["owed", "jepi", GOLDEN_CREDIT],
    ["owed", "usd", null],
    ["settled", "jepi", "0"],
  ],
  SETTLED: [
    ["owed", "jepi", "0"],
    ["settled", "jepi", GOLDEN_CREDIT],
    ["settled", "usd", null],
  ],
};

/** The PENDING transactions: the owed portfolio's dividend credit. */
export const US453_PENDING: {
  portfolio: PortfolioKey;
  type: string;
  amount: string;
  settlementDate: string | null;
  dividend: boolean;
}[] = [
  {
    portfolio: "owed",
    type: "DEPOSIT",
    amount: GOLDEN_CREDIT,
    settlementDate: "2026-12-03",
    dividend: true,
  },
];

export interface Us453LedgerModels {
  PositionProto: any;
  FieldMapEntry: any;
  MeasureMapEntry: any;
  FieldProto: Record<string, any>;
  MeasureProto: Record<string, any>;
  SecurityProto: any;
  IdentifierProto: any;
  ProductTypeProto: Record<string, any>;
  IdentifierTypeProto: Record<string, any>;
  PortfolioProto: any;
  TransactionProto: any;
  TransactionTypeProto: Record<string, any>;
  SettlementStatusProto: Record<string, any>;
  LocalDateProto: any;
  Any: any;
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

function packed(lm: Us453LedgerModels, type: string, message: any): any {
  const any = new lm.Any();
  any.setTypeUrl(`type.googleapis.com/${type}`);
  any.setValue(message.serializeBinary());
  return any;
}

function uuidProto(lm: Us453LedgerModels, id: string): any {
  return new lm.UUID(lm.UUID.fromString(id)).toUUIDProto();
}

function securityProto(lm: Us453LedgerModels, key: SecurityKey): any {
  const s = US453_SECURITIES[key];
  return new lm.SecurityProto()
    .setUuid(uuidProto(lm, s.uuid))
    .setAsOf(lm.ZonedDateTime.from(new Date(US453_AS_OF)).toProto())
    .setProductType(enumValue(lm.ProductTypeProto, s.productType))
    .setIdentifiersList([
      new lm.IdentifierProto()
        .setIdentifierType(enumValue(lm.IdentifierTypeProto, s.identifierType))
        .setIdentifierValue(s.identifier),
    ]);
}

function decimal(lm: Us453LedgerModels, value: string): any {
  return lm.encodeDecimal(lm.parseDecimalString(value));
}

/** One search's PositionProtos, fields PORTFOLIO_ID, PORTFOLIO_NAME, SECURITY. */
export function buildIncomePositions(
  search: IncomeSearch,
  lm: Us453LedgerModels
): any[] {
  return US453_INCOME[search].map(([portfolio, security, value]) => {
    const p = US453_PORTFOLIOS[portfolio];
    const position = new lm.PositionProto().setFieldsList([
      new lm.FieldMapEntry()
        .setField(lm.FieldProto.PORTFOLIO_ID)
        .setFieldValuePacked(
          packed(lm, "fintekkers.models.util.UUIDProto", uuidProto(lm, p.id))
        ),
      new lm.FieldMapEntry()
        .setField(lm.FieldProto.PORTFOLIO_NAME)
        .setStringValue(p.name),
      new lm.FieldMapEntry()
        .setField(lm.FieldProto.SECURITY)
        .setFieldValuePacked(
          packed(
            lm,
            "fintekkers.models.security.SecurityProto",
            securityProto(lm, security)
          )
        ),
    ]);
    if (value !== null) {
      position.setMeasuresList([
        new lm.MeasureMapEntry()
          .setMeasure(lm.MeasureProto.DIVIDEND_INCOME)
          .setMeasureDecimalValue(decimal(lm, value)),
      ]);
    }
    return position;
  });
}

/** The PENDING TransactionProtos, portfolios and the cash security as links
 * (as the ledger sends: a dividend deposit is stored on the cash security,
 * tenant `test`, 25 Dec 2026). */
export function buildPendingTransactions(
  lm: Us453LedgerModels,
  rows = US453_PENDING
): any[] {
  return rows.map((t, i) => {
    const proto = new lm.TransactionProto()
      .setUuid(
        uuidProto(
          lm,
          `45300000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`
        )
      )
      .setPortfolio(
        new lm.PortfolioProto()
          .setUuid(uuidProto(lm, US453_PORTFOLIOS[t.portfolio].id))
          .setIsLink(true)
      )
      .setSecurity(
        new lm.SecurityProto()
          .setUuid(uuidProto(lm, US453_SECURITIES.usd.uuid))
          .setIsLink(true)
      )
      .setTransactionType(enumValue(lm.TransactionTypeProto, t.type))
      .setQuantity(decimal(lm, t.amount))
      .setSettlementStatus(lm.SettlementStatusProto.PENDING);
    if (t.settlementDate) {
      const [y, m, d] = t.settlementDate.split("-").map(Number);
      proto.setSettlementDate(
        new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d)
      );
    }
    if (t.dividend) {
      // The first is US453_DIVIDEND_ID, JEPI's golden dividend.
      proto.setDividendId(
        uuidProto(
          lm,
          `45300000-0000-4000-8000-0000000002${String(i).padStart(2, "0")}`
        )
      );
    }
    return proto;
  });
}

/** JEPI's dividends for the security page: the 1 Dec 2026 golden split,
 * and an October record with no split stored (made-up amount). The golden
 * one's uuid is the owed credit's dividend_id (US-477). */
export const US453_DIVIDENDS: {
  uuid: string;
  exDate: string;
  amount: string;
  taxSplits: [string, string, string][];
}[] = [
  {
    uuid: US453_DIVIDEND_ID,
    exDate: "2026-12-01",
    amount: "0.40906",
    taxSplits: [
      ["QUALIFIED", "0.066227", "FINAL"],
      ["ORDINARY", "0.342833", "FINAL"],
    ],
  },
  {
    uuid: "45300000-0000-4000-8000-0000000002e0",
    exDate: "2026-10-01",
    amount: "0.388",
    taxSplits: [],
  },
];

/** The shares of JEPI held today, across the caller's portfolios. */
export const US453_SHARES_HELD = "1000";

export interface Us453DividendModels {
  DividendProto: any;
  DividendTaxSplitProto: any;
  DividendTaxTypeProto: Record<string, any>;
  DividendTaxSplitStatusProto: Record<string, any>;
  LocalDateProto: any;
  UUID: any;
  encodeDecimal: (v: any) => any;
  parseDecimalString: (s: string) => any;
}

/** SearchCorporateActions' DividendProtos for JEPI. */
export function buildDividends(lm: Us453DividendModels): any[] {
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  return US453_DIVIDENDS.map((d) => {
    const [y, m, day] = d.exDate.split("-").map(Number);
    return new lm.DividendProto()
      .setUuid(new lm.UUID(lm.UUID.fromString(d.uuid)).toUUIDProto())
      .setExDate(new lm.LocalDateProto().setYear(y).setMonth(m).setDay(day))
      .setAmount(decimal(d.amount))
      .setTaxSplitsList(
        d.taxSplits.map(([type, perShare, status]) =>
          new lm.DividendTaxSplitProto()
            .setTaxType(enumValue(lm.DividendTaxTypeProto, type))
            .setAmountPerShare(decimal(perShare))
            .setStatus(enumValue(lm.DividendTaxSplitStatusProto, status))
        )
      );
  });
}
