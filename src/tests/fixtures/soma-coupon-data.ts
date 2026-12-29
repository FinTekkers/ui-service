/**
 * US-507: the book yield's fixture trades: plain data plus a builder that
 * packs them as the Transaction search returns them. (US-505's position
 * builder is replaced: the page now searches transactions.) The builder
 * takes its ledger-models pieces as `lm`, so the vitest suites and the
 * Playwright mock SOMA broker (which loads ledger-models through
 * createRequire) share it. No $lib imports: Playwright can't resolve the
 * alias.
 */
export interface SomaTradeTransaction {
  tradeDate: string | null;
  transactionType: string;
  productType: string;
  cusip: string | null;
  maturityDate: string | null;
  /** US-509: the original issue date (ISO); unset when the trade's
   * security carries none. */
  issueDate?: string;
  couponPct: string | null;
  /** The price paid per 100; null when the trade carries none. */
  price: string | null;
  quantity: string | null;
  /** When set, the security is a link with this hyphenated UUID instead
   * of a full security. */
  securityLink?: string;
}

/** The ledger-models pieces buildSomaTradeTransactions needs (any copy). */
export interface SomaTradeLedgerModels {
  TransactionProto: any;
  TransactionTypeProto: Record<string, number>;
  PriceProto: any;
  ProductTypeProto: Record<string, number>;
  IdentifierProto: any;
  IdentifierTypeProto: Record<string, number>;
  SecurityProto: any;
  BondDetailsProto: any;
  LocalDateProto: any;
  UUID: any;
  encodeDecimal: (v: any) => any;
  parseDecimalString: (s: string) => any;
}

function enumValue(e: Record<string, number>, name: string): number {
  if (!Object.prototype.hasOwnProperty.call(e, name)) {
    throw new Error(`fixture: no enum value ${name}`);
  }
  return e[name];
}

/** The full security for `trade` with hyphenated `uuid`. */
export function buildSomaTradeSecurity(
  trade: SomaTradeTransaction,
  lm: SomaTradeLedgerModels,
  uuid: string
): any {
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  const security = new lm.SecurityProto()
    .setUuid(new lm.UUID(lm.UUID.fromString(uuid)).toUUIDProto())
    .setProductType(enumValue(lm.ProductTypeProto, trade.productType))
    .setIdentifiersList(
      trade.cusip
        ? [
            new lm.IdentifierProto()
              .setIdentifierType(lm.IdentifierTypeProto.CUSIP)
              .setIdentifierValue(trade.cusip),
          ]
        : []
    );
  if (trade.maturityDate || trade.couponPct || trade.issueDate) {
    const bond = new lm.BondDetailsProto();
    if (trade.maturityDate) {
      const [y, m, d] = trade.maturityDate.split("-").map(Number);
      bond.setMaturityDate(
        new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d)
      );
    }
    if (trade.issueDate) {
      const [y, m, d] = trade.issueDate.split("-").map(Number);
      bond.setIssueDate(
        new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d)
      );
    }
    if (trade.couponPct) bond.setCouponRate(decimal(trade.couponPct));
    security.setBondDetails(bond);
  }
  return security;
}

/** `trades` as the broker's TransactionProtos, in order. */
export function buildSomaTradeTransactions(
  trades: SomaTradeTransaction[],
  lm: SomaTradeLedgerModels
): any[] {
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  const date = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d);
  };
  return trades.map((t, i) => {
    const proto = new lm.TransactionProto().setTransactionType(
      enumValue(lm.TransactionTypeProto, t.transactionType)
    );
    if (t.tradeDate) proto.setTradeDate(date(t.tradeDate));
    if (t.quantity) proto.setQuantity(decimal(t.quantity));
    if (t.price) proto.setPrice(new lm.PriceProto().setPrice(decimal(t.price)));
    if (t.securityLink) {
      proto.setSecurity(
        new lm.SecurityProto()
          .setIsLink(true)
          .setUuid(
            new lm.UUID(lm.UUID.fromString(t.securityLink)).toUUIDProto()
          )
      );
    } else {
      proto.setSecurity(
        buildSomaTradeSecurity(
          t,
          lm,
          `50000000-0000-4000-8000-${String(i).padStart(12, "0")}`
        )
      );
    }
    return proto;
  });
}

/**
 * Deterministic fixture trades, December 2018 to December 2026: one note
 * bought in 2018 and one security on the 15th of every month after (a
 * bond in November 2019, notes otherwise), each priced so its book yield
 * is the coupon the US-505 fixture averaged: 2.80% on the 2018 note,
 * 1.15% in January 2019, 1.75% then 1.69% down to the low, 4.73% in
 * April 2022 and 4.53% after, all at a 2.00% coupon. The prices below
 * are the street present values at those yields, to 8 decimal places;
 * each round-trips through streetYield to within 1e-6. The line keeps
 * the US-505 shape: 2.65% in January 2019, falling every month to its
 * low of 1.93% in March 2022, then rising every month to 3.34% in
 * December 2026 (the October 2026 bill lifts the end by a point).
 *
 * Also: a 91-day bill at 99.00 in scope, a note stored at 100 (out of
 * the average, so the covered share is 95.5% at the pinned week), a TIPS
 * and a floating-rate note counted as face left out, and a mortgage bond
 * and a cash leg dropped outright.
 */
export const SOMA_BOOK_YIELD_E2E_TRADES: SomaTradeTransaction[] = (() => {
  // Street prices per 100 at a 2.00% coupon for each target yield.
  const PRICE: Record<string, string> = {
    "2.80-anchor": "87.81719602",
    "1.15": "108.00775574",
    "1.75": "102.28433931",
    "1.69": "102.84120060",
    "4.73": "78.44690093",
    "4.53": "79.83479521",
  };
  const targetOf = (n: number): string => {
    if (n === 0) return "1.15";
    if (n <= 20) return "1.75";
    if (n <= 38) return "1.69";
    if (n === 39) return "4.73";
    return "4.53";
  };
  const trades: SomaTradeTransaction[] = [
    {
      tradeDate: "2018-12-19",
      transactionType: "BUY",
      productType: "TREASURY_NOTE",
      cusip: "500N00000",
      maturityDate: "2038-12-15",
      issueDate: "2018-12-15",
      couponPct: "2.00",
      price: PRICE["2.80-anchor"],
      quantity: "100000000000",
    },
  ];
  let n = 0;
  for (let y = 2019; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      // n = 0 is January 2019, n = 38 March 2022, n = 39 April 2022.
      // Every yield up to the low sits below the running average, and
      // every one after sits above it, so the low is exactly March 2022.
      const target = targetOf(n);
      trades.push({
        tradeDate: `${y}-${mm}-15`,
        transactionType: "BUY",
        productType: n === 10 ? "TREASURY_BOND" : "TREASURY_NOTE",
        cusip: `500N${String(n + 1).padStart(5, "0")}`,
        maturityDate: `${y + 10}-${mm}-15`,
        issueDate: `${y}-${mm}-15`,
        couponPct: "2.00",
        price: PRICE[target],
        quantity: "10000000000",
      });
      n++;
    }
  }
  trades.push(
    // In scope: a 91-day bill at 99.00, held at the pinned week.
    {
      tradeDate: "2026-10-15",
      transactionType: "BUY",
      productType: "TBILL",
      cusip: "500B00002",
      maturityDate: "2027-01-14",
      issueDate: "2026-10-15",
      couponPct: null,
      price: "99.00",
      quantity: "10000000000",
    },
    // No known price: out of the average, in the face held.
    {
      tradeDate: "2026-06-15",
      transactionType: "BUY",
      productType: "TREASURY_NOTE",
      cusip: "500U00001",
      maturityDate: "2036-06-15",
      issueDate: "2026-06-15",
      couponPct: "2.00",
      price: "100",
      quantity: "50000000000",
    },
    // Left out of the SOMA line, with face shown: far-future maturities
    // keep them held whenever the suite runs.
    {
      tradeDate: "2026-01-15",
      transactionType: "BUY",
      productType: "TIPS",
      cusip: "500T00001",
      maturityDate: "2035-01-15",
      issueDate: "2026-01-15",
      couponPct: null,
      price: null,
      quantity: "150000000000",
    },
    {
      tradeDate: "2026-03-15",
      transactionType: "BUY",
      productType: "TREASURY_FRN",
      cusip: "500F00001",
      maturityDate: "2031-03-15",
      issueDate: "2026-03-15",
      couponPct: null,
      price: null,
      quantity: "25000000000",
    },
    // Dropped outright: a mortgage bond and a cash leg.
    {
      tradeDate: "2020-06-15",
      transactionType: "BUY",
      productType: "MORTGAGE_BACKED",
      cusip: "500M00001",
      maturityDate: "2050-06-15",
      issueDate: "2020-06-15",
      couponPct: "3.00",
      price: "99.00",
      quantity: "200000000000",
    },
    {
      tradeDate: "2020-06-15",
      transactionType: "BUY",
      productType: "CURRENCY",
      cusip: null,
      maturityDate: null,
      couponPct: null,
      price: null,
      quantity: "-200000000000",
    }
  );
  return trades;
})();
