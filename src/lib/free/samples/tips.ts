import { SecurityService } from '@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService';
import { PriceService } from '@fintekkers/ledger-models/node/wrappers/services/price-service/PriceService';
import { ValuationService } from '@fintekkers/ledger-models/node/wrappers/services/valuation-service/ValuationService';
import { ValuationRequests } from '@fintekkers/ledger-models/node/wrappers/requests/valuation/ValuationRequests';
import { forSecurity } from '@fintekkers/ledger-models/node/wrappers/models/security/product_inputs';
import { Identifier } from '@fintekkers/ledger-models/node/wrappers/models/security/identifier';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import Price, { marketPriceDecimal } from '@fintekkers/ledger-models/node/wrappers/models/price/Price';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { endOfDay, fromInstant } from '@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp';
import { decodeDecimal, encodeDecimal, parseDecimalString, toCanonicalString, toDecimalJs } from '@fintekkers/ledger-models/node/wrappers/models/utils/decimal';
import { stampOwn } from '@fintekkers/ledger-models/node/wrappers/util/object-types';
import { IdentifierProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js';
import { IdentifierTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js';
import { ProductTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js';
import { PositionProto } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js';
import { MeasureMapEntry } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js';
import { PriceProto } from '@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js';
import { DateRangeProto } from '@fintekkers/ledger-models/node/fintekkers/models/util/date_range_pb.js';
import { PriceHorizonProto } from '@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js';
import { InflationIndexInput, MonthlyIndexReading, MonthlyIndexReadings } from '@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
import measure_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js';
import operation_pkg from '@fintekkers/ledger-models/node/fintekkers/requests/util/operation_pb.js';
import type { ValuationResponseProto } from '@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js';
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { RequestOperationTypeProto } = operation_pkg;

// Your free API key (Pro register/login).
const { env } = process;
const apiKey = env.FINTEKKERS_API_KEY;
if (!apiKey) throw new Error('Set FINTEKKERS_API_KEY to your API key');

// TII 1⅞ 01/15/36.
export const CUSIP = '91282CPU9';
// Rows per price read: the service returns at most 10,000.
export const PRICE_LIMIT = 10_000;
// CPI-U NSA, and the reference CPI's months m-3 and m-2 of the price date's month m.
export const CPI_SERIES_ID = 'CUUR0000SA0';
export const CPI_LAGS = [3, 2];
// A month BLS never published: Treasury's TIPS index stands in as the year-ago level.
export const TREASURY_FILLS: Record<string, string> = { '2025-10': '325.604' };
export const MAIN_MEASURES = ['REFERENCE_CPI', 'INDEX_RATIO', 'INFLATION_ADJUSTED_PRINCIPAL',
  'MARKET_VALUE', 'YIELD_TO_MATURITY', 'PRESENT_VALUE_CASHFLOWS'] as const;
export const ACCRUAL_MEASURES = ['ACCRUED_INTEREST'] as const;
export const PROJECTION_MEASURES = ['PRESENT_VALUE_CASHFLOWS'] as const;

const securities = new SecurityService(apiKey);
const prices = new PriceService(apiKey);
const valuations = new ValuationService(apiKey);
const decimal = (text: string) => encodeDecimal(parseDecimalString(text));
const at = (p: Price) => p.proto.getAsOf()!.getTimestamp()!.toDate().getTime();
const monthKey = (d: Date) => d.toISOString().slice(0, 7);

// 1. The TIPS, from the security master by CUSIP.
const cusip = new IdentifierProto().setIdentifierType(IdentifierTypeProto.CUSIP).setIdentifierValue(CUSIP);
const [tips] = await securities.searchSecurity(ZonedDateTime.now().toProto(),
  new PositionFilter().addObjectFilter(FieldProto.IDENTIFIER, new Identifier(cusip)));
if (!tips) throw new Error(`No security for CUSIP ${CUSIP}`);

// 2. Every stored price, up to now rounded up to the second, in one read.
const asOf = ZonedDateTime.from(new Date(Math.ceil(Date.now() / 1000) * 1000)).toProto();
const tipsPrices = await prices.search(asOf, new PositionFilter().addEqualsFilter(FieldProto.SECURITY_ID, tips.getID()),
  [], { limit: PRICE_LIMIT });
if (tipsPrices.length >= PRICE_LIMIT) throw new Error(`${PRICE_LIMIT} prices: more may be stored; read them in date windows`);
// The page values the latest price of the past 7 days; this values the newest row.
const newest = tipsPrices.reduce<Price | undefined>((a, p) => (a && at(a) >= at(p) ? a : p), undefined);
if (!newest) throw new Error(`No price for CUSIP ${CUSIP}`);
const price = toDecimalJs(decodeDecimal(marketPriceDecimal(newest.proto)!)).toString();
const priceDate = new Date(at(newest)).toISOString().slice(0, 10);

// 3. The CPI-U NSA series, among the RATES securities.
const rates = await securities.searchSecurity(ZonedDateTime.now().toProto(),
  new PositionFilter().addEqualsFilter(FieldProto.ASSET_CLASS, 'RATES'));
const series = rates.find((s) => s.proto.getProductType() === ProductTypeProto.CPI_SERIES &&
  s.proto.getIdentifiersList().some((id) => id.getIdentifierType() === IdentifierTypeProto.SERIES_ID &&
    id.getIdentifierValue() === CPI_SERIES_ID));
if (!series) throw new Error(`No CPI-U series ${CPI_SERIES_ID}`);
const bySeries = new PositionFilter().addEqualsFilter(FieldProto.SECURITY_ID, series.getID());

// One level per month: the latest stamp wins.
function byMonth(rows: Price[]) {
  const months = new Map<string, Price>();
  for (const p of rows) {
    const seen = months.get(monthKey(new Date(at(p))));
    if (!seen || at(p) > at(seen)) months.set(monthKey(new Date(at(p))), p);
  }
  return months;
}
const level = (p: Price) => toCanonicalString(decodeDecimal(marketPriceDecimal(p.proto)!));

// 4. CPI-U for months m-3 and m-2, each read as [1st 00:00Z, next 1st 00:00Z].
const [year, month] = priceDate.split('-').map(Number);
const readings: { year: number; month: number; value: string }[] = [];
for (const lag of CPI_LAGS) {
  const start = new Date(Date.UTC(year, month - 1 - lag, 1));
  const end = new Date(Date.UTC(year, month - lag, 1));
  const window = new DateRangeProto()
    .setStart(ZonedDateTime.from(start).toProto())
    .setEnd(ZonedDateTime.from(end).toProto());
  const rows = await prices.search(ZonedDateTime.now().toProto(), bySeries, [], { dateRange: window });
  const reading = byMonth(rows.filter((p) => at(p) < end.getTime())).get(monthKey(start));
  if (!reading) throw new Error(`No CPI-U level for ${monthKey(start)}`);
  readings.push({ year: start.getUTCFullYear(), month: start.getUTCMonth() + 1, value: level(reading) });
}

// 5. CPI-U's change over the 12 months to its latest month, in percent a year.
const history = byMonth(await prices.search(ZonedDateTime.now().toProto(), bySeries, [],
  { horizon: PriceHorizonProto.PRICE_HORIZON_MAX }));
const latestMonth = [...history.keys()].sort().at(-1);
if (!latestMonth) throw new Error('No CPI-U levels');
const [ly, lm] = latestMonth.split('-').map(Number);
const yearAgo = `${ly - 1}-${String(lm).padStart(2, '0')}`;
const yearAgoLevel = history.has(yearAgo) ? level(history.get(yearAgo)!) : TREASURY_FILLS[yearAgo];
if (!yearAgoLevel) throw new Error(`No CPI-U level for ${yearAgo}`);
const inflationRate = toDecimalJs(parseDecimalString(level(history.get(latestMonth)!)))
  .dividedBy(toDecimalJs(parseDecimalString(yearAgoLevel))).minus(1).times(100).toFixed();

// 6. Three valuations of the TIPS's face, as of the end of the price date in
// New York: the figures, accrued interest, and the cashflows projected at that rate.
const face = toCanonicalString(decodeDecimal(tips.proto.getBondDetails()!.getFaceValue()!));
const cpi = new InflationIndexInput().setReadings(new MonthlyIndexReadings().setReadingsList(
  readings.map((r) => new MonthlyIndexReading().setYear(r.year).setMonth(r.month).setValue(decimal(r.value)))));
function value(measures: readonly (keyof typeof MeasureProto)[], assumedInflationRate?: string) {
  const position = stampOwn(new PositionProto()).setMeasuresList([new MeasureMapEntry()
    .setMeasure(MeasureProto.DIRECTED_QUANTITY)
    .setMeasureDecimalValue(decimal(face))]);
  const input = forSecurity(tips.proto, new PriceProto().setPrice(decimal(price)), { cpi });
  if (assumedInflationRate) input.getTips()!.setAssumedInflationRate(decimal(assumedInflationRate));
  const request = ValuationRequests.typed(fromInstant(endOfDay(priceDate, 'America/New_York'), 'America/New_York'),
    input, position, measures.map((name) => MeasureProto[name]))
    .setOperationType(RequestOperationTypeProto.GET);
  return valuations.runValuation(request);
}
const valuation = await value(MAIN_MEASURES);
const accrued = await value(ACCRUAL_MEASURES);
const projection = await value(PROJECTION_MEASURES, inflationRate);

// The service outputs, as returned.
export const results = {
  security: tips.proto, prices: tipsPrices.map((p) => p.proto), cpi: readings,
  cpiHistory: [...history.values()].map((p) => p.proto), inflationRate, valuation, accrued, projection,
};

const measureName = (m: number) => Object.keys(MeasureProto).find((k) => MeasureProto[k as keyof typeof MeasureProto] === m);
const print = (label: string, response: ValuationResponseProto) => {
  for (const entry of response.getMeasureResultsList()) {
    const raw = entry.getMeasureDecimalValue();
    console.log(label, measureName(entry.getMeasure()), raw ? toCanonicalString(decodeDecimal(raw)) : '');
  }
  for (const cf of response.getCashflowsList()) {
    const d = cf.getCashflowDate();
    const amount = cf.getFvAmount();
    console.log(label, 'cashflow', `${d?.getYear()}-${d?.getMonth()}-${d?.getDay()}`, amount ? toCanonicalString(decodeDecimal(amount)) : '');
  }
};
console.log('security', CUSIP, tips.proto.getDescription());
for (const p of tipsPrices) {
  const v = marketPriceDecimal(p.proto);
  console.log('price', new Date(at(p)).toISOString(), v ? toCanonicalString(decodeDecimal(v)) : '');
}
readings.forEach((r) => console.log('cpi', `${r.year}-${r.month}`, r.value));
console.log('cpi 12-month change', latestMonth, inflationRate);
print('valuation', valuation);
print('accrued', accrued);
print('projection', projection);
