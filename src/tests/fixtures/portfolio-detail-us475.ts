/**
 * US-475: the portfolio page's fixture, beside the US-453 JEPI golden one
 * (income-us453.ts), for the unit tests and the e2e mock broker.
 *
 *  - A third portfolio, "Sample no dividends", holds a Treasury and no
 *    equity: it has no dividend income and no owed payments.
 *  - Holdings (DIRECTED_QUANTITY, MARKET_VALUE, PROFIT_LOSS by
 *    SECURITY_DESCRIPTION) for each portfolio. "JEPI golden owed"'s JEPI
 *    has no market value and no P&L, so those show "—".
 *  - "Sample no dividends" has 25 trades on distinct past dates and one
 *    maturity dated 30 years ahead (bond maturities are stored as
 *    future-dated trades). Dates are relative to the run's `today`.
 *
 * The builders take the ledger-models classes they need, as in
 * income-us453.ts.
 */
import {
  US453_AS_OF,
  US453_PORTFOLIOS,
  US453_SECURITIES,
  type Us453LedgerModels,
} from "./income-us453";

export const US475_NO_DIVIDENDS = {
  id: "47500000-0000-4000-8000-000000000003",
  name: "Sample no dividends",
};

export const US475_PORTFOLIOS = [
  US453_PORTFOLIOS.owed,
  US453_PORTFOLIOS.settled,
  US475_NO_DIVIDENDS,
];

/** One holding: SECURITY_DESCRIPTION, then each measure (null: not sent). */
export type HoldingFixture = {
  description: string;
  quantity: string | null;
  marketValue: string | null;
  profitLoss: string | null;
};

export const US475_HOLDINGS: Record<string, HoldingFixture[]> = {
  [US453_PORTFOLIOS.owed.id]: [
    {
      description: "JEPI",
      quantity: "1000",
      marketValue: null,
      profitLoss: null,
    },
    {
      description: "USD",
      quantity: "2500",
      marketValue: "2500",
      profitLoss: null,
    },
  ],
  [US453_PORTFOLIOS.settled.id]: [
    {
      description: "JEPI",
      quantity: "1000",
      marketValue: "57840",
      profitLoss: "1215.3",
    },
    {
      description: "USD",
      quantity: "409.06",
      marketValue: "409.06",
      profitLoss: null,
    },
  ],
  [US475_NO_DIVIDENDS.id]: [
    {
      description: "UST 4.125% 15 Nov 2032",
      quantity: "100000",
      marketValue: "98421.9",
      profitLoss: "-1042.1",
    },
    // Matured: zero quantity, not an open position.
    {
      description: "UST 1.250% 30 Nov 2026",
      quantity: "0",
      marketValue: "0",
      profitLoss: "0",
    },
  ],
};

/** "Sample no dividends"'s P&L row, as the page shows it. */
export const US475_BOND_ROW = {
  security: "UST 4.125% 15 Nov 2032",
  quantity: "100,000",
  marketValue: "$98,421.90",
  profitLoss: "-$1,042.10",
};

export const US475_PAST_TRADES = 25;

export type TradeFixture = {
  id: string;
  portfolioId: string;
  type: "BUY" | "MATURATION";
  /** YYYY-MM-DD */
  tradeDate: string;
  quantity: string;
};

function isoDaysFrom(today: string, days: number): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Sample no dividends"'s trades, stored order (oldest first), the
 * maturity last. */
export function us475Trades(today: string): TradeFixture[] {
  const trades: TradeFixture[] = [];
  for (let i = US475_PAST_TRADES; i >= 1; i--) {
    trades.push({
      id: `47500000-0000-4000-8000-0000000010${String(i).padStart(2, "0")}`,
      portfolioId: US475_NO_DIVIDENDS.id,
      type: "BUY",
      tradeDate: isoDaysFrom(today, -i),
      quantity: String(1000 * i),
    });
  }
  trades.push({
    id: "47500000-0000-4000-8000-000000001099",
    portfolioId: US475_NO_DIVIDENDS.id,
    type: "MATURATION",
    tradeDate: isoDaysFrom(today, 365 * 30),
    quantity: "100000",
  });
  return trades;
}

function enumValue(e: Record<string, any>, name: string): number {
  if (!Object.prototype.hasOwnProperty.call(e, name)) {
    throw new Error(`fixture: no enum value ${name}`);
  }
  return e[name];
}

function uuidProto(lm: Us453LedgerModels, id: string): any {
  return new lm.UUID(lm.UUID.fromString(id)).toUUIDProto();
}

function decimal(lm: Us453LedgerModels, value: string): any {
  return lm.encodeDecimal(lm.parseDecimalString(value));
}

function localDate(lm: Us453LedgerModels, iso: string): any {
  const [y, m, d] = iso.split("-").map(Number);
  return new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d);
}

/** A portfolio's holdings as PositionProtos. */
export function buildHoldingPositions(
  portfolioId: string,
  lm: Us453LedgerModels
): any[] {
  const holdings = Object.prototype.hasOwnProperty.call(
    US475_HOLDINGS,
    portfolioId
  )
    ? US475_HOLDINGS[portfolioId]
    : [];
  return holdings.map((h) => {
    const measures: any[] = [];
    const add = (name: string, value: string | null) => {
      if (value === null) return;
      measures.push(
        new lm.MeasureMapEntry()
          .setMeasure(enumValue(lm.MeasureProto, name))
          .setMeasureDecimalValue(decimal(lm, value))
      );
    };
    add("DIRECTED_QUANTITY", h.quantity);
    add("MARKET_VALUE", h.marketValue);
    add("PROFIT_LOSS", h.profitLoss);
    return new lm.PositionProto()
      .setFieldsList([
        new lm.FieldMapEntry()
          .setField(lm.FieldProto.SECURITY_DESCRIPTION)
          .setStringValue(h.description),
      ])
      .setMeasuresList(measures);
  });
}

/** Trades as the ledger sends them, with the full JEPI security and
 * portfolio (not links), so no GetByIds call is needed. */
export function buildTrades(
  trades: TradeFixture[],
  lm: Us453LedgerModels
): any[] {
  const jepi = US453_SECURITIES.jepi;
  return trades.map((t) => {
    const portfolio = US475_PORTFOLIOS.find((p) => p.id === t.portfolioId);
    return new lm.TransactionProto()
      .setUuid(uuidProto(lm, t.id))
      .setAsOf(lm.ZonedDateTime.from(new Date(US453_AS_OF)).toProto())
      .setPortfolio(
        new lm.PortfolioProto()
          .setUuid(uuidProto(lm, t.portfolioId))
          .setPortfolioName(portfolio?.name ?? "")
          .setAsOf(lm.ZonedDateTime.from(new Date(US453_AS_OF)).toProto())
      )
      .setSecurity(
        new lm.SecurityProto()
          .setUuid(uuidProto(lm, jepi.uuid))
          .setAsOf(lm.ZonedDateTime.from(new Date(US453_AS_OF)).toProto())
          .setProductType(enumValue(lm.ProductTypeProto, jepi.productType))
          .setIdentifiersList([
            new lm.IdentifierProto()
              .setIdentifierType(
                enumValue(lm.IdentifierTypeProto, jepi.identifierType)
              )
              .setIdentifierValue(jepi.identifier),
          ])
      )
      .setTransactionType(enumValue(lm.TransactionTypeProto, t.type))
      .setQuantity(decimal(lm, t.quantity))
      .setTradeDate(localDate(lm, t.tradeDate))
      .setSettlementDate(localDate(lm, t.tradeDate));
  });
}

/** Portfolio/Search's PortfolioProtos: the golden two and the third. */
export function buildUs475Portfolios(lm: Us453LedgerModels): any[] {
  return US475_PORTFOLIOS.map((p) =>
    new lm.PortfolioProto()
      .setUuid(uuidProto(lm, p.id))
      .setPortfolioName(p.name)
      .setAsOf(lm.ZonedDateTime.from(new Date(US453_AS_OF)).toProto())
  );
}
