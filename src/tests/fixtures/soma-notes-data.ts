/**
 * US-500: What the Fed's notes pay's fixture trades: plain data plus a
 * builder that packs them as the notes search returns them (TRADE_DATE ×
 * PRODUCT_TYPE × SECURITY, DIRECTED_QUANTITY). The builder takes its
 * ledger-models pieces as `lm`, so the vitest suites and the Playwright
 * mock SOMA broker (which loads ledger-models through createRequire)
 * share it. No $lib imports: Playwright can't resolve the alias.
 */
export interface SomaNoteTrade {
  tradeDate: string | null;
  productType: string;
  cusip: string | null;
  maturityDate: string | null;
  couponPct: string | null;
  directedQuantity: string | null;
}

/** The ledger-models pieces buildSomaNotesPositions needs (any copy). */
export interface SomaNotesLedgerModels {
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
export function buildSomaNotesPositions(
  trades: SomaNoteTrade[],
  lm: SomaNotesLedgerModels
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
 * bought in 2018 and one on the 15th of every month after, coupons
 * climbing from 0.50%, plus a bond and a cash leg outside the note
 * scope. The average dips to its low in 2020, then rises every month.
 */
export const SOMA_NOTES_E2E_TRADES: SomaNoteTrade[] = (() => {
  const trades: SomaNoteTrade[] = [
    {
      tradeDate: "2018-12-19",
      productType: "TREASURY_NOTE",
      cusip: "500N00000",
      maturityDate: "2028-12-15",
      couponPct: "2.00",
      directedQuantity: "100000000000",
    },
  ];
  let n = 0;
  for (let y = 2019; y <= 2026; y++) {
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, "0");
      trades.push({
        tradeDate: `${y}-${mm}-15`,
        productType: "TREASURY_NOTE",
        cusip: `500N${String(n + 1).padStart(5, "0")}`,
        maturityDate: `${y + 10}-${mm}-15`,
        couponPct: (0.5 + n * 0.035).toFixed(2),
        directedQuantity: "10000000000",
      });
      n++;
    }
  }
  trades.push(
    {
      tradeDate: "2020-06-15",
      productType: "TREASURY_BOND",
      cusip: "500B00001",
      maturityDate: "2050-05-15",
      couponPct: "3.00",
      directedQuantity: "50000000000",
    },
    {
      tradeDate: "2020-06-15",
      productType: "CURRENCY",
      cusip: null,
      maturityDate: null,
      couponPct: null,
      directedQuantity: "-50000000000",
    }
  );
  return trades;
})();
