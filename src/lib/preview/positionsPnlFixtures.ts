/**
 * US-392: hard-coded QueryPositionResponseProto fixtures for the
 * /preview/positions-pnl page, built with the LM-585 types (ledger-models
 * 1.1.98): REALIZED_PROFIT_LOSS and typed position warnings. The price
 * behind a position's values is its PRICE field (a packed PriceProto, as
 * tax lots carry it) and its valuation date is its AS_OF field. Sample data only: nothing here calls a service, and
 * this module must never import $lib/positions (it opens the gRPC client).
 *
 * Values follow the LM-585 proto comments (docs/adr/pnl_contract.md):
 * - REALIZED_PROFIT_LOSS is absent in the TAX_LOT view, with an
 *   UNSUPPORTED_IN_VIEW warning per position; in the TRANSACTION view no
 *   sales gives 0.
 * - STALE_PRICE keeps the values, valued at a PRICE whose as_of is before
 *   the position's AS_OF.
 * - NO_PRICE: PROFIT_LOSS and PROFIT_LOSS_PERCENT absent, no PRICE field.
 * - ZERO_COST: PROFIT_LOSS_PERCENT absent, PROFIT_LOSS kept.
 * - TIPS_NO_CPI: the TIPS measures that need CPI are absent.
 *
 * PROFIT_LOSS_PERCENT is in percent points (1.76 means 1.76%), the units
 * PositionGrid's formatPercent shows today.
 *
 * Totals worked by hand (both views hold the same securities, as of
 * 2026-10-15). Included: UST 2031, AAPL, USD cash, MSFT, GEHC; excluded: the
 * TIPS (TIPS_NO_CPI) and UST 2052 (NO_PRICE), so "excludes 2".
 *   market value  1,012,500 + 22,000 + 250,000 + 32,800 + 2,550 = 1,319,850
 *   unrealised       17,500 +  4,000 +       0 +  8,800 + 2,550 =    32,850
 *   cost (MV − PL)  995,000 + 18,000 + 250,000 + 24,000 +     0 = 1,287,000
 *   P&L %           32,850 ÷ 1,287,000 = 2.5524…% → 2.55%
 *   realised        TAX_LOT: absent on every row → —
 *                   TRANSACTION: 1,600 (AAPL); UST 2052's 2,000 is excluded
 */
import query_position_response_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import position_util_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import summary_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import message_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import price_source_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js";
import price_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import local_timestamp_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import any_pkg from "google-protobuf/google/protobuf/any_pb.js";
import type { Message as JspbMessage } from "google-protobuf";
import timestamp_pkg from "google-protobuf/google/protobuf/timestamp_pb.js";
import type { QueryPositionResponseProto as QueryPositionResponseProtoType } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb";
import type { FieldMapEntry as FieldMapEntryType } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb";
import type { LocalTimestampProto as LocalTimestampProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb";
import type { PriceProto as PriceProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";

const { QueryPositionResponseProto } = query_position_response_pkg;
const { PositionProto, PositionTypeProto, PositionViewProto } = position_pkg;
const { FieldMapEntry, MeasureMapEntry } = position_util_pkg;
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { SummaryProto } = summary_pkg;
const { WarningProto, PositionWarningProto, ErrorCode } = error_pkg;
const { Message } = message_pkg;
const { PriceSourceProto } = price_source_pkg;
const { PriceProto } = price_pkg;
const { LocalTimestampProto } = local_timestamp_pkg;
const { Any } = any_pkg;
const { Timestamp } = timestamp_pkg;

// The Any type names ledger-models packs these messages under.
const PRICE_TYPE = "fintekkers.models.price.PriceProto";
const LOCAL_TIMESTAMP_TYPE = "fintekkers.models.util.LocalTimestampProto";

export const AS_OF = "2026-10-15";

export type PreviewViewName = "TAX_LOT" | "TRANSACTION";

/** A grid row: field and measure values keyed by enum number, as on /data/positions. */
export type PreviewRow = Record<number, string | null | undefined> & {
  rowId: string;
  /** The PRICE field as `price · date · source`, or null with no PRICE. */
  price: string | null;
  /** The AS_OF field's date, or null with no AS_OF. */
  asOf: string | null;
  /** True when the PRICE's as_of date is before the position's AS_OF. */
  priceStale: boolean;
};

type ErrorCodeName =
  | "STALE_PRICE"
  | "NO_PRICE"
  | "ZERO_COST"
  | "UNSUPPORTED_IN_VIEW"
  | "TIPS_NO_CPI";
type MeasureName =
  | "MARKET_VALUE"
  | "PROFIT_LOSS"
  | "PROFIT_LOSS_PERCENT"
  | "REALIZED_PROFIT_LOSS";

type Spec = {
  description: string;
  productType: string;
  lotOpenDate?: string;
  quantity: string;
  costBasis: string;
  price?: { price: string; date: string };
  marketValue?: string;
  unrealised?: string;
  pnlPercent?: string;
  realised?: string;
  warnings?: Array<{
    code: ErrorCodeName;
    measures: readonly MeasureName[];
    message: string;
  }>;
};

const FIELDS = [FieldProto.SECURITY_DESCRIPTION, FieldProto.PRODUCT_TYPE];
const MEASURES = [
  MeasureProto.DIRECTED_QUANTITY,
  MeasureProto.UNADJUSTED_COST_BASIS,
  MeasureProto.MARKET_VALUE,
  MeasureProto.PROFIT_LOSS,
  MeasureProto.PROFIT_LOSS_PERCENT,
  MeasureProto.REALIZED_PROFIT_LOSS,
];

const STALE = {
  code: "STALE_PRICE",
  measures: ["PROFIT_LOSS", "PROFIT_LOSS_PERCENT"],
  message:
    "Price dated 2026-10-08 is older than the as-of date 2026-10-15. Values use that price.",
} as const;
const NO_PRICE = {
  code: "NO_PRICE",
  measures: ["PROFIT_LOSS", "PROFIT_LOSS_PERCENT"],
  message:
    "No price at or before 2026-10-15. Market value, unrealized P&L and P&L % are absent.",
} as const;
const ZERO_COST = {
  code: "ZERO_COST",
  measures: ["PROFIT_LOSS_PERCENT"],
  message: "Cost basis is 0.00, so P&L % is not defined.",
} as const;
const TIPS_NO_CPI = {
  code: "TIPS_NO_CPI",
  measures: ["MARKET_VALUE", "PROFIT_LOSS", "PROFIT_LOSS_PERCENT"],
  message:
    "No CPI-U index ratio for 2026-10-15, so the inflation-adjusted values are absent.",
} as const;
const UNSUPPORTED = {
  code: "UNSUPPORTED_IN_VIEW",
  measures: ["REALIZED_PROFIT_LOSS"],
  message:
    "Realized P&L is defined in the TRANSACTION view only. Switch views to see it.",
} as const;

const BOND = "UST 4.25% 2031-08-15";
const TIPS = "TII 1.125% 2033-01-15";
const LONG_BOND = "UST 2.875% 2052-05-15";
const PRICED = { date: AS_OF };

const TAX_LOT_SPECS: Spec[] = [
  {
    description: BOND,
    productType: "BOND",
    lotOpenDate: "2025-11-03",
    quantity: "1000000",
    costBasis: "99.50",
    price: { price: "101.25", ...PRICED },
    marketValue: "1012500.00",
    unrealised: "17500.00",
    pnlPercent: "1.76",
  },
  {
    description: TIPS,
    productType: "TIPS",
    lotOpenDate: "2026-02-12",
    quantity: "500000",
    costBasis: "98.00",
    price: { price: "99.40", ...PRICED },
    warnings: [TIPS_NO_CPI],
  },
  {
    description: "AAPL",
    productType: "EQUITY",
    lotOpenDate: "2025-03-10",
    quantity: "60",
    costBasis: "150.00",
    price: { price: "200.00", ...PRICED },
    marketValue: "12000.00",
    unrealised: "3000.00",
    pnlPercent: "33.33",
  },
  {
    description: "AAPL",
    productType: "EQUITY",
    lotOpenDate: "2026-05-20",
    quantity: "50",
    costBasis: "180.00",
    price: { price: "200.00", ...PRICED },
    marketValue: "10000.00",
    unrealised: "1000.00",
    pnlPercent: "11.11",
  },
  {
    description: "USD cash",
    productType: "CASH",
    quantity: "250000.00",
    costBasis: "1.00",
    price: { price: "1.00", ...PRICED },
    marketValue: "250000.00",
    unrealised: "0.00",
    pnlPercent: "0.00",
  },
  {
    description: "MSFT",
    productType: "EQUITY",
    lotOpenDate: "2024-09-16",
    quantity: "80",
    costBasis: "300.00",
    price: { price: "410.00", date: "2026-10-08" },
    marketValue: "32800.00",
    unrealised: "8800.00",
    pnlPercent: "36.67",
    warnings: [STALE],
  },
  {
    description: LONG_BOND,
    productType: "BOND",
    lotOpenDate: "2023-06-01",
    quantity: "200000",
    costBasis: "88.00",
    warnings: [NO_PRICE],
  },
  {
    description: "GEHC",
    productType: "EQUITY",
    lotOpenDate: "2023-01-04",
    quantity: "30",
    costBasis: "0.00",
    price: { price: "85.00", ...PRICED },
    marketValue: "2550.00",
    unrealised: "2550.00",
    warnings: [ZERO_COST],
  },
].map((spec) => ({
  ...spec,
  warnings: [...(spec.warnings ?? []), UNSUPPORTED],
}));

const TRANSACTION_SPECS: Spec[] = [
  {
    description: BOND,
    productType: "BOND",
    quantity: "1000000",
    costBasis: "99.50",
    price: { price: "101.25", ...PRICED },
    marketValue: "1012500.00",
    unrealised: "17500.00",
    pnlPercent: "1.76",
    realised: "0.00",
  },
  {
    description: TIPS,
    productType: "TIPS",
    quantity: "500000",
    costBasis: "98.00",
    price: { price: "99.40", ...PRICED },
    realised: "0.00",
    warnings: [TIPS_NO_CPI],
  },
  // 40 of 150 sold at 190.00 on 2026-06-02, FIFO against the 150.00 lot.
  {
    description: "AAPL",
    productType: "EQUITY",
    quantity: "110",
    costBasis: "163.64",
    price: { price: "200.00", ...PRICED },
    marketValue: "22000.00",
    unrealised: "4000.00",
    pnlPercent: "22.22",
    realised: "1600.00",
  },
  {
    description: "USD cash",
    productType: "CASH",
    quantity: "250000.00",
    costBasis: "1.00",
    price: { price: "1.00", ...PRICED },
    marketValue: "250000.00",
    unrealised: "0.00",
    pnlPercent: "0.00",
    realised: "0.00",
  },
  {
    description: "MSFT",
    productType: "EQUITY",
    quantity: "80",
    costBasis: "300.00",
    price: { price: "410.00", date: "2026-10-08" },
    marketValue: "32800.00",
    unrealised: "8800.00",
    pnlPercent: "36.67",
    realised: "0.00",
    warnings: [STALE],
  },
  // 50,000 of 250,000 face sold at 92.00 against the 88.00 lot: realised
  // 2,000.00, which the totals drop with the row (NO_PRICE).
  {
    description: LONG_BOND,
    productType: "BOND",
    quantity: "200000",
    costBasis: "88.00",
    realised: "2000.00",
    warnings: [NO_PRICE],
  },
  {
    description: "GEHC",
    productType: "EQUITY",
    quantity: "30",
    costBasis: "0.00",
    price: { price: "85.00", ...PRICED },
    marketValue: "2550.00",
    unrealised: "2550.00",
    realised: "0.00",
    warnings: [ZERO_COST],
  },
];

/** Midnight UTC of an ISO date. */
function localTimestamp(iso: string): LocalTimestampProtoType {
  return new LocalTimestampProto()
    .setTimestamp(
      new Timestamp().setSeconds(Date.parse(`${iso}T00:00:00Z`) / 1000)
    )
    .setTimeZone("UTC");
}

/** A LocalTimestampProto's date in its own time zone, as YYYY-MM-DD. */
function isoDateOf(ts: LocalTimestampProtoType | undefined): string | null {
  const t = ts?.getTimestamp();
  if (!ts || !t) return null;
  const millis = t.getSeconds() * 1000 + Math.floor(t.getNanos() / 1e6);
  return new Date(millis).toLocaleDateString("sv-SE", {
    timeZone: ts.getTimeZone() || "UTC",
  });
}

function stringField(field: number, value: string) {
  return new FieldMapEntry().setField(field).setStringValue(value);
}

function packedField(
  field: number,
  message: { serializeBinary(): Uint8Array },
  typeName: string
) {
  const any = new Any();
  any.pack(message.serializeBinary(), typeName);
  return new FieldMapEntry().setField(field).setFieldValuePacked(any);
}

function measure(measureEnum: number, value: string) {
  return new MeasureMapEntry()
    .setMeasure(measureEnum)
    .setMeasureDecimalValue(toDecimalProto(value));
}

function build(specs: Spec[], type: number): QueryPositionResponseProtoType {
  const response = new QueryPositionResponseProto();
  const summary = new SummaryProto();
  specs.forEach((spec, index) => {
    const position = new PositionProto()
      .setPositionView(PositionViewProto.DEFAULT_VIEW)
      .setPositionType(type);
    position.addFields(
      stringField(FieldProto.SECURITY_DESCRIPTION, spec.description)
    );
    position.addFields(stringField(FieldProto.PRODUCT_TYPE, spec.productType));
    position.addFields(
      packedField(FieldProto.AS_OF, localTimestamp(AS_OF), LOCAL_TIMESTAMP_TYPE)
    );
    if (spec.lotOpenDate) {
      position.addFields(
        stringField(FieldProto.TAX_LOT_OPEN_DATE, spec.lotOpenDate)
      );
    }
    // An absent measure has no entry.
    const values: Array<[number, string | undefined]> = [
      [MeasureProto.DIRECTED_QUANTITY, spec.quantity],
      [MeasureProto.UNADJUSTED_COST_BASIS, spec.costBasis],
      [MeasureProto.MARKET_VALUE, spec.marketValue],
      [MeasureProto.PROFIT_LOSS, spec.unrealised],
      [MeasureProto.PROFIT_LOSS_PERCENT, spec.pnlPercent],
      [MeasureProto.REALIZED_PROFIT_LOSS, spec.realised],
    ];
    for (const [m, v] of values) {
      if (v !== undefined) position.addMeasures(measure(m, v));
    }
    if (spec.price) {
      const price = new PriceProto()
        .setPrice(toDecimalProto(spec.price.price))
        .setAsOf(localTimestamp(spec.price.date))
        .setPriceSource(PriceSourceProto.MARKET);
      position.addFields(packedField(FieldProto.PRICE, price, PRICE_TYPE));
    }
    response.addPositions(position);

    for (const w of spec.warnings ?? []) {
      for (const m of w.measures) {
        summary.addWarnings(
          new WarningProto()
            .setCode(ErrorCode[w.code])
            .setDetail(new Message().setMessageForUser(w.message))
            .setPositionWarning(
              new PositionWarningProto()
                .setPositionIndex(index)
                .setMeasure(MeasureProto[m])
            )
        );
      }
    }
  });
  response.setErrorsOrWarnings(summary);
  return response;
}

export function taxLotResponse(): QueryPositionResponseProtoType {
  return build(TAX_LOT_SPECS, PositionTypeProto.TAX_LOT);
}

export function transactionResponse(): QueryPositionResponseProtoType {
  return build(TRANSACTION_SPECS, PositionTypeProto.TRANSACTION);
}

// jspb enums are plain name → number objects, with no reverse mapping.
function nameOf(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** A packed field's message, or undefined when absent or another type. */
function unpacked<T extends JspbMessage>(
  entry: FieldMapEntryType | undefined,
  deserialize: (bytes: Uint8Array) => T,
  typeName: string
): T | undefined {
  return (
    entry?.getFieldValuePacked()?.unpack(deserialize, typeName) ?? undefined
  );
}

/** `101.25 · 2026-10-15 · MARKET`, or null when there is no price. */
export function formatPrice(price: PriceProtoType | undefined): string | null {
  const value = fromDecimalProto(price?.getPrice());
  const date = isoDateOf(price?.getAsOf());
  if (!price || !value || !date) return null;
  return `${value} · ${date} · ${nameOf(
    PriceSourceProto,
    price.getPriceSource()
  )}`;
}

/**
 * Grid rows from a response, one per position in order, so `rows[i].rowId`
 * is the row of `position_index` i. The shape is what `elementsToReturn` in
 * src/lib/positions.ts builds; that module can't be imported here because it
 * opens the gRPC position client. Values are read from the protos, not
 * through the ledger-models Position wrapper: the wrapper's import graph
 * fails in the browser bundle ("Class extends value undefined"), and every
 * fixture field is a string value. Lift one gRPC-free mapper for both when
 * searchPositions is wired.
 */
export function toPreviewRows(
  response: QueryPositionResponseProtoType,
  prefix: string
): PreviewRow[] {
  return response.getPositionsList().map((proto, index) => {
    const fields = proto.getFieldsList();
    const entry = (field: number) => fields.find((f) => f.getField() === field);
    const price = unpacked(
      entry(FieldProto.PRICE),
      PriceProto.deserializeBinary,
      PRICE_TYPE
    );
    const asOf = isoDateOf(
      unpacked(
        entry(FieldProto.AS_OF),
        LocalTimestampProto.deserializeBinary,
        LOCAL_TIMESTAMP_TYPE
      )
    );
    const priceDate = isoDateOf(price?.getAsOf());
    const row = {
      rowId: `${prefix}-${index}`,
      price: formatPrice(price),
      asOf,
      // ISO dates compare in date order as strings.
      priceStale: !!priceDate && !!asOf && priceDate < asOf,
    } as PreviewRow;
    for (const field of fields) {
      if (field.getFieldValuePacked()) continue;
      row[field.getField()] = field.getStringValue() || null;
    }
    for (const m of proto.getMeasuresList()) {
      row[m.getMeasure()] = fromDecimalProto(m.getMeasureDecimalValue());
    }
    return row;
  });
}

/** What PositionGrid needs for one view: its request shape and names. */
export function gridShape(view: PreviewViewName) {
  const fields =
    view === "TAX_LOT" ? [...FIELDS, FieldProto.TAX_LOT_OPEN_DATE] : FIELDS;
  return {
    requestData: { fields, measures: MEASURES },
    metadata: {
      fields: fields.map((f) => nameOf(FieldProto, f)),
      measures: MEASURES.map((m) => nameOf(MeasureProto, m)),
    },
  };
}

/** A row's label for the warnings panel and "excludes N". */
export function rowLabel(row: PreviewRow): string {
  const description = row[FieldProto.SECURITY_DESCRIPTION] ?? "";
  const lot = row[FieldProto.TAX_LOT_OPEN_DATE];
  return lot ? `${description} · lot ${lot}` : String(description);
}

/** The PnlInput of a row, for pnlTotals. */
export function pnlInput(row: PreviewRow) {
  return {
    label: rowLabel(row),
    marketValue: row[MeasureProto.MARKET_VALUE],
    unrealised: row[MeasureProto.PROFIT_LOSS],
    realised: row[MeasureProto.REALIZED_PROFIT_LOSS],
  };
}
