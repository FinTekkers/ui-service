/**
 * US-472 fixtures: the Amazon 265 call's Security/GetValuation responses
 * (LM-704) and option positions (LS-330 measures and warnings).
 *
 * Specs only, no ledger-models imports, like securities-us417.ts: Vitest
 * passes its own ledger-models copy as `lm`, and the e2e mock broker the
 * CommonJS copy it loads with createRequire. Figures are fixture values,
 * not market data.
 */
import type { Us417Fixture } from "./securities-us417";

/** The option, as GetByIds returns it (EQUITY_VANILLA, under EQUITY_OPTION: the option arm). */
export const US472_OPTION: Us417Fixture = {
  uuid: "47200000-0000-4000-8000-000000000001",
  productType: "EQUITY_VANILLA",
  assetClass: "EQUITY",
  issuerName: "Amazon.com Inc",
  identifierType: "EXCH_TICKER",
  identifier: "AMZN 261016C00265000",
  settlementCurrency: "USD",
};

/** The same option for the no-volatility and the failing responses. */
export const US472_OPTION_NO_VOL: Us417Fixture = {
  ...US472_OPTION,
  uuid: "47200000-0000-4000-8000-000000000002",
  identifier: "AMZN 261016C00230000",
};
export const US472_OPTION_UNAVAILABLE: Us417Fixture = {
  ...US472_OPTION,
  uuid: "47200000-0000-4000-8000-000000000003",
  identifier: "AMZN 261016P00230000",
};

export interface Us472Warning {
  /** ErrorCode name. */
  code: string;
  /** MeasureProto name; absent for a warning about no one measure. */
  measure?: string;
  message: string;
}

export interface Us472Valuation {
  /** MeasureProto name → decimal string, as returned. */
  values: Record<string, string>;
  warnings: Us472Warning[];
  securityPrice?: { value: string; asOf: string };
  underlierPrice?: { value: string; asOf: string };
  /** option_inputs_used.price_date: set to a different day than the prices,
   * so a test proves the page reads the prices' own dates. */
  inputsPriceDate?: string;
  dividends: {
    exDate: string;
    payDate: string;
    amount: string;
    projected: boolean;
  }[];
}

/** Long enough that any rounding or float round-trip would change it. */
export const US472_LONG_DECIMAL = "0.123456789012";

/** Every measure returned (metric 5). */
export const US472_FULL: Us472Valuation = {
  values: {
    MODEL_PRICE: "1.42",
    IMPLIED_VOLATILITY: "0.386",
    DELTA: "0.142",
    GAMMA: "0.0121",
    VEGA: "0.104",
    THETA: "-0.086",
    RHO: US472_LONG_DECIMAL,
  },
  warnings: [],
  securityPrice: { value: "1.42", asOf: "2026-09-30T20:00:00Z" },
  underlierPrice: { value: "245.10", asOf: "2026-09-29T20:00:00Z" },
  inputsPriceDate: "2026-09-28",
  dividends: [
    {
      exDate: "2026-10-09",
      payDate: "2026-10-23",
      amount: "0.75",
      projected: false,
    },
    {
      exDate: "2027-01-08",
      payDate: "2027-01-22",
      amount: "0.75",
      projected: true,
    },
  ],
};

const NEEDS_VOL = "Needs implied volatility";

/** No implied volatility, so no model price and no greeks (metric 3). */
export const US472_NO_VOL: Us472Valuation = {
  values: {},
  warnings: [
    {
      code: "PRICE_BELOW_EXERCISE_VALUE",
      measure: "IMPLIED_VOLATILITY",
      message: "Price below exercise value",
    },
    ...["MODEL_PRICE", "DELTA", "GAMMA", "VEGA", "THETA", "RHO"].map(
      (measure) => ({
        code: "NO_IMPLIED_VOLATILITY",
        measure,
        message: NEEDS_VOL,
      })
    ),
  ],
  securityPrice: { value: "14.90", asOf: "2026-09-30T20:00:00Z" },
  underlierPrice: { value: "245.10", asOf: "2026-09-30T20:00:00Z" },
  dividends: [],
};

/** The ledger-models pieces the builders need (any copy of them). */
export interface Us472LedgerModels {
  SecurityValuationResponseProto: any;
  ValuationResponseProto: any;
  OptionInputsUsedProto: any;
  OptionDividendInput: any;
  DividendProto: any;
  MeasureMapEntry: any;
  SummaryProto: any;
  WarningProto: any;
  Message: any;
  PriceProto: any;
  LocalTimestampProto: any;
  LocalDateProto: any;
  Timestamp: any;
  PositionProto: any;
  FieldMapEntry: any;
  FieldProto: Record<string, any>;
  MeasureProto: Record<string, any>;
  ErrorCode: Record<string, any>;
  encodeDecimal: (v: any) => any;
  parseDecimalString: (s: string) => any;
}

function enumValue(e: Record<string, any>, name: string): number {
  if (!Object.prototype.hasOwnProperty.call(e, name)) {
    throw new Error(`fixture: no enum value ${name}`);
  }
  return e[name];
}

function warningProto(w: Us472Warning, lm: Us472LedgerModels): any {
  const proto = new lm.WarningProto()
    .setCode(enumValue(lm.ErrorCode, w.code))
    .setDetail(new lm.Message().setMessageForUser(w.message));
  if (w.measure) proto.setMeasure(enumValue(lm.MeasureProto, w.measure));
  return proto;
}

function measureEntries(
  values: Record<string, string>,
  lm: Us472LedgerModels
): any[] {
  return Object.entries(values).map(([name, value]) =>
    new lm.MeasureMapEntry()
      .setMeasure(enumValue(lm.MeasureProto, name))
      .setMeasureDecimalValue(lm.encodeDecimal(lm.parseDecimalString(value)))
  );
}

/** A SecurityValuationResponseProto for `v`. */
export function buildUs472Response(
  v: Us472Valuation,
  lm: Us472LedgerModels
): any {
  const date = (iso: string) => {
    const [y, m, d] = iso.split("-").map(Number);
    return new lm.LocalDateProto().setYear(y).setMonth(m).setDay(d);
  };
  const decimal = (s: string) => lm.encodeDecimal(lm.parseDecimalString(s));
  const price = (p: { value: string; asOf: string }) =>
    new lm.PriceProto()
      .setAsOf(
        new lm.LocalTimestampProto()
          .setTimestamp(
            new lm.Timestamp().setSeconds(Date.parse(p.asOf) / 1000)
          )
          .setTimeZone("America/New_York")
      )
      .setPrice(decimal(p.value));

  const inputs = new lm.OptionInputsUsedProto().setDividendsList(
    v.dividends.map((d) =>
      new lm.OptionDividendInput()
        .setDividend(
          new lm.DividendProto()
            .setExDate(date(d.exDate))
            .setPayDate(date(d.payDate))
            .setAmount(decimal(d.amount))
        )
        .setProjected(d.projected)
    )
  );
  if (v.inputsPriceDate) inputs.setPriceDate(date(v.inputsPriceDate));

  const valuation = new lm.ValuationResponseProto()
    .setMeasureResultsList(measureEntries(v.values, lm))
    .setSummary(
      new lm.SummaryProto().setWarningsList(
        v.warnings.map((w) => warningProto(w, lm))
      )
    )
    .setOptionInputsUsed(inputs);
  const response = new lm.SecurityValuationResponseProto().setValuation(
    valuation
  );
  if (v.securityPrice) response.setSecurityPrice(price(v.securityPrice));
  if (v.underlierPrice) response.setUnderlierPrice(price(v.underlierPrice));
  return response;
}

export interface Us472PositionRow {
  description: string;
  values: Record<string, string>;
  warnings: Us472Warning[];
}

const GREEKS = ["DELTA", "GAMMA", "VEGA", "THETA", "RHO"];

/** Option positions, as LS-330 returns them (metrics 2 and 3). */
export const US472_POSITIONS: Us472PositionRow[] = [
  {
    description: "AMZN 16 Oct 2026 265 Call (short 5)",
    values: {
      DIRECTED_QUANTITY: "-5",
      DELTA: US472_LONG_DECIMAL,
      GAMMA: "0.0121",
      VEGA: "0.104",
      THETA: "-0.086",
      RHO: "0.015",
      DELTA_SHARES: "-71",
    },
    warnings: [],
  },
  {
    description: "AMZN 16 Oct 2026 230 Put (short 3)",
    values: {
      DIRECTED_QUANTITY: "-3",
      DELTA: "-0.118",
      GAMMA: "0.0109",
      VEGA: "0.091",
      THETA: "-0.079",
      RHO: "-0.012",
      DELTA_SHARES: "35",
    },
    warnings: [],
  },
  {
    description: "AMZN 16 Oct 2026 230 Call (long 2)",
    values: { DIRECTED_QUANTITY: "2" },
    warnings: [...GREEKS, "DELTA_SHARES"].map((measure) => ({
      code: "NO_IMPLIED_VOLATILITY",
      measure,
      message: NEEDS_VOL,
    })),
  },
];

/** PositionProtos for `rows`, with only the measures the request asked for
 * (`measures`, MeasureProto values) among each row's values. */
export function buildUs472Positions(
  rows: Us472PositionRow[],
  measures: number[],
  lm: Us472LedgerModels
): any[] {
  return rows.map((row) =>
    new lm.PositionProto()
      .setFieldsList([
        new lm.FieldMapEntry()
          .setField(lm.FieldProto.SECURITY_DESCRIPTION)
          .setStringValue(row.description),
      ])
      .setMeasuresList(
        measureEntries(row.values, lm).filter((e: any) =>
          measures.includes(e.getMeasure())
        )
      )
      .setWarningsList(row.warnings.map((w) => warningProto(w, lm)))
  );
}
