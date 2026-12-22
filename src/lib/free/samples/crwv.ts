import { SecurityService } from '@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService';
import { ValuationService } from '@fintekkers/ledger-models/node/wrappers/services/valuation-service/ValuationService';
import { ValuationRequests } from '@fintekkers/ledger-models/node/wrappers/requests/valuation/ValuationRequests';
import { forSecurity } from '@fintekkers/ledger-models/node/wrappers/models/security/product_inputs';
import { Identifier } from '@fintekkers/ledger-models/node/wrappers/models/security/identifier';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { decodeDecimal, encodeDecimal, parseDecimalString, toCanonicalString } from '@fintekkers/ledger-models/node/wrappers/models/utils/decimal';
import { stampOwn } from '@fintekkers/ledger-models/node/wrappers/util/object-types';
import { IdentifierProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js';
import { IdentifierTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js';
import { PositionProto } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js';
import { MeasureMapEntry } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js';
import { PriceProto } from '@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js';
import { LocalDateProto } from '@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js';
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

// The CoreWeave 9.25% 2030 notes at the page's example clean price.
export const ISIN = 'USU2069EAA83';
export const PRICE = '81.375';
// The calculator on 100 face, DV01 on $1,000,000 face.
export const CALC_FACE = '100';
export const DV01_FACE = '1000000';
export const CALC_MEASURES = ['ACCRUED_INTEREST', 'DIRTY_PRICE', 'YIELD_TO_MATURITY',
  'MACAULAY_DURATION', 'MODIFIED_DURATION', 'CONVEXITY', 'PRESENT_VALUE_CASHFLOWS'] as const;
export const DV01_MEASURES = ['DV01'] as const;
export const SWEEP_MEASURES = ['YIELD_TO_MATURITY'] as const;
// The price/yield sweep: 60 to 110 in steps of 2.5.
export const SWEEP_PRICES = ['60', '62.5', '65', '67.5', '70', '72.5', '75', '77.5', '80', '82.5',
  '85', '87.5', '90', '92.5', '95', '97.5', '100', '102.5', '105', '107.5', '110'];
// Trade today in New York; valuation-service settles T+1 on its US_SIFMA calendar.
export const TRADE_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
export const SETTLEMENT = { lagBusinessDays: 1, calendarId: 'US_SIFMA' };

const securities = new SecurityService(apiKey);
const valuations = new ValuationService(apiKey);
const decimal = (text: string) => encodeDecimal(parseDecimalString(text));

// 1. The notes, from the security master by ISIN.
const isin = new IdentifierProto()
  .setIdentifierType(IdentifierTypeProto.ISIN)
  .setIdentifierValue(ISIN);
const [bond] = await securities.searchSecurity(ZonedDateTime.now().toProto(),
  new PositionFilter().addObjectFilter(FieldProto.IDENTIFIER, new Identifier(isin)));
if (!bond) throw new Error(`No security for ISIN ${ISIN}`);

// Values `face` of the notes at clean `price`, to maturity, for `measures`.
function value(price: string, face: string, measures: readonly (keyof typeof MeasureProto)[]) {
  const position = stampOwn(new PositionProto()).setMeasuresList([new MeasureMapEntry()
    .setMeasure(MeasureProto.DIRECTED_QUANTITY)
    .setMeasureDecimalValue(decimal(face))]);
  const [year, month, day] = TRADE_DATE.split('-').map(Number);
  const request = ValuationRequests.typed(ZonedDateTime.now().toProto(),
    forSecurity(bond.proto, new PriceProto().setPrice(decimal(price))),
    position, measures.map((name) => MeasureProto[name]))
    .setOperationType(RequestOperationTypeProto.GET)
    .setSettlementConvention(ValuationRequests.settlementConvention(
      new LocalDateProto().setYear(year).setMonth(month).setDay(day),
      SETTLEMENT.lagBusinessDays, SETTLEMENT.calendarId));
  return valuations.runValuation(request);
}

// 2. The main valuation, 3. DV01, 4. the yield at each sweep price.
const valuation = await value(PRICE, CALC_FACE, CALC_MEASURES);
const dv01 = await value(PRICE, DV01_FACE, DV01_MEASURES);
const sweep: ValuationResponseProto[] = [];
for (const price of SWEEP_PRICES) {
  sweep.push(await value(price, CALC_FACE, SWEEP_MEASURES));
}

// The service outputs, as returned.
export const results = { security: bond.proto, valuation, dv01, sweep };

const measureName = (m: number) => Object.keys(MeasureProto).find((k) => MeasureProto[k as keyof typeof MeasureProto] === m);
const print = (label: string, response: ValuationResponseProto) => {
  for (const entry of response.getMeasureResultsList()) {
    const raw = entry.getMeasureDecimalValue();
    console.log(label, measureName(entry.getMeasure()), raw ? toCanonicalString(decodeDecimal(raw)) : '');
  }
};
console.log('security', ISIN, bond.proto.getDescription());
print('valuation', valuation);
print('dv01', dv01);
SWEEP_PRICES.forEach((price, i) => print(`sweep ${price}`, sweep[i]));
