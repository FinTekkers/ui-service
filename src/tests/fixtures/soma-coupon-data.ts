/**
 * US-500: the average coupon's fixture trades: plain data plus a builder
 * that packs them as the coupon search returns them (TRADE_DATE ×
 * PRODUCT_TYPE × SECURITY, DIRECTED_QUANTITY). US-505 renamed the card
 * and widened its line from notes only. The builder takes its
 * ledger-models pieces as `lm`, so the vitest suites and the Playwright
 * mock SOMA broker (which loads ledger-models through createRequire)
 * share it. No $lib imports: Playwright can't resolve the alias.
 */
export interface SomaCouponTrade {
  tradeDate: string | null;
  productType: string;
  cusip: string | null;
  maturityDate: string | null;
  couponPct: string | null;
  directedQuantity: string | null;
}

/** The ledger-models pieces buildSomaCouponPositions needs (any copy). */
export interface SomaCouponLedgerModels {
  PositionProto: any;
  FieldMapEntry: any;
  MeasureMapEntry: any;
  FieldProto: Record<string, number>;
  MeasureProto: Record<string, number>;
  ProductTypeProto: Record<string, number>;
  IdentifierProto: any;
  IdentifierTypeProto: Record<string, number>;
  SecurityProto: any;
  BondDetailsProto: any;
  LocalDateProto: any;
  UUID: any;
  Any: any;
  pack: (value: unknown) => any;
  encodeDecimal: (v: any) => any;
  parseDecimalString: (s: string) => any;
}

function enumValue(e: Record<string, number>, name: string): number {
  if (!Object.prototype.hasOwnProperty.call(e, name)) {
    throw new Error(`fixture: no enum value ${name}`);
  }
  return e[name];
}

/** `trades` as the broker's PositionProtos, in order. */
export function buildSomaCouponPositions(
  trades: SomaCouponTrade[],
  lm: SomaCouponLedgerModels
): any[] {
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  const date = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d);
  };
  return trades.map((t, i) => {
    const fields: any[] = [
      new lm.FieldMapEntry()
        .setField(lm.FieldProto.PRODUCT_TYPE)
        .setEnumValue(enumValue(lm.ProductTypeProto, t.productType)),
    ];
    if (t.tradeDate) {
      const [y, m, d] = t.tradeDate.split("-").map(Number);
      fields.push(
        new lm.FieldMapEntry()
          .setField(lm.FieldProto.TRADE_DATE)
          .setFieldValuePacked(lm.pack(new Date(y, m - 1, d)))
      );
    }
    const security = new lm.SecurityProto()
      .setUuid(
        new lm.UUID(
          lm.UUID.fromString(
            `50000000-0000-4000-8000-${String(i).padStart(12, "0")}`
          )
        ).toUUIDProto()
      )
      .setProductType(enumValue(lm.ProductTypeProto, t.productType))
      .setIdentifiersList(
        t.cusip
          ? [
              new lm.IdentifierProto()
                .setIdentifierType(lm.IdentifierTypeProto.CUSIP)
                .setIdentifierValue(t.cusip),
            ]
          : []
      );
    if (t.maturityDate || t.couponPct) {
      const bond = new lm.BondDetailsProto();
      if (t.maturityDate) bond.setMaturityDate(date(t.maturityDate));
      if (t.couponPct) bond.setCouponRate(decimal(t.couponPct));
      security.setBondDetails(bond);
    }
    const packed = new lm.Any();
    packed.pack(
      security.serializeBinary(),
      "fintekkers.models.security.SecurityProto"
    );
    fields.push(
      new lm.FieldMapEntry()
        .setField(lm.FieldProto.SECURITY)
        .setFieldValuePacked(packed)
    );
    const proto = new lm.PositionProto().setFieldsList(fields);
    if (t.directedQuantity) {
      proto.setMeasuresList([
        new lm.MeasureMapEntry()
          .setMeasure(lm.MeasureProto.DIRECTED_QUANTITY)
          .setMeasureDecimalValue(decimal(t.directedQuantity)),
      ]);
    }
    return proto;
  });
}

/**
 * Deterministic fixture trades, December 2018 to December 2026: one note
 * bought in 2018 and one security on the 15th of every month after (a
 * bond in November 2019 and a TIPS in September 2020, notes otherwise),
 * plus a bill and a floating-rate note outside the coupon scope but
 * counted as face left out, and a mortgage bond and a cash leg dropped
 * outright. The coupons shape the average like the real one: 2.65% in
 * January 2019, falling every month to its low of 1.93% in March 2022,
 * then rising every month to 3.33% in December 2026.
 */
export const SOMA_COUPON_E2E_TRADES: SomaCouponTrade[] = (() => {
  const trades: SomaCouponTrade[] = [
    {
      tradeDate: "2018-12-19",
      productType: "TREASURY_NOTE",
      cusip: "500N00000",
      maturityDate: "2038-12-15",
      couponPct: "2.80",
      directedQuantity: "100000000000",
    },
  ];
  let n = 0;
  for (let y = 2019; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      // n = 0 is January 2019, n = 38 March 2022, n = 39 April 2022.
      // Every coupon up to the low sits below the running average, and
      // every one after sits above it, so the low is exactly March 2022.
      let coupon: string;
      if (n === 0) coupon = "1.15";
      else if (n <= 20) coupon = "1.75";
      else if (n <= 38) coupon = "1.69";
      else if (n === 39) coupon = "4.73";
      else coupon = "4.53";
      // Two months buy the other coupon-paying types, at the same face
      // and coupon a note would have: the average counts all three.
      const productType =
        n === 10 ? "TREASURY_BOND" : n === 20 ? "TIPS" : "TREASURY_NOTE";
      trades.push({
        tradeDate: `${y}-${mm}-15`,
        productType,
        cusip: `500N${String(n + 1).padStart(5, "0")}`,
        maturityDate: `${y + 10}-${mm}-15`,
        couponPct: coupon,
        directedQuantity: "10000000000",
      });
      n++;
    }
  }
  trades.push(
    // Left out of the SOMA line, with face shown: far-future maturities
    // keep them held whenever the suite runs.
    {
      tradeDate: "2026-01-15",
      productType: "TBILL",
      cusip: "500B00002",
      maturityDate: "2035-01-15",
      couponPct: null,
      directedQuantity: "150000000000",
    },
    {
      tradeDate: "2026-03-15",
      productType: "TREASURY_FRN",
      cusip: "500F00001",
      maturityDate: "2031-03-15",
      couponPct: null,
      directedQuantity: "25000000000",
    },
    // Dropped outright: a mortgage bond and a cash leg.
    {
      tradeDate: "2020-06-15",
      productType: "MORTGAGE_BACKED",
      cusip: "500M00001",
      maturityDate: "2050-06-15",
      couponPct: "3.00",
      directedQuantity: "200000000000",
    },
    {
      tradeDate: "2020-06-15",
      productType: "CURRENCY",
      cusip: null,
      maturityDate: null,
      couponPct: null,
      directedQuantity: "-200000000000",
    }
  );
  return trades;
})();
