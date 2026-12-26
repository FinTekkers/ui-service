import { PositionService } from '@fintekkers/ledger-models/node/wrappers/services/position-service/PositionService';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { endOfDay, fromInstant } from '@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp';
import { QueryPositionRequest } from '@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest';
import { PositionFilterOperator } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
import measure_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js';
import position_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js';
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;

// Your free API key (Pro register/login).
const { env } = process;
const apiKey = env.FINTEKKERS_API_KEY;
if (!apiKey) throw new Error('Set FINTEKKERS_API_KEY to your API key');
const service = new PositionService(apiKey);

// The latest H.4.1 week: the last Wednesday on or before today, UTC.
const DAY = 24 * 60 * 60 * 1000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
const back = (new Date(today).getUTCDay() - 3 + 7) % 7;
const week = new Date(today - back * DAY).toISOString().slice(0, 10);

// 31 December 2010 to 2025, then the latest week. A period's result is
// its end date's figures less its start date's.
const dates: string[] = [];
for (let year = 2010; year <= 2025; year++) dates.push(`${year}-12-31`);
dates.push(week);

// The four parts, market value and accrued interest, and the face value.
const measures = [
  MeasureProto.COUPON_INCOME, MeasureProto.MATURITY_PROFIT_LOSS,
  MeasureProto.REALIZED_PROFIT_LOSS, MeasureProto.PROFIT_LOSS,
  MeasureProto.MARKET_VALUE, MeasureProto.ACCRUED_INTEREST,
  MeasureProto.DIRECTED_QUANTITY,
];

// SOMA's trades on or before `asOf`, valued at the end of that day in New
// York, by product type, leaving out agency MBS.
function search(asOf: string) {
  const [y, m, d] = asOf.split('-').map(Number);
  const filter = new PositionFilter()
    .addEqualsFilter(FieldProto.PORTFOLIO_NAME, 'Federal Reserve SOMA Holdings')
    .addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS,
      new Date(y, m - 1, d))
    .addFilter(FieldProto.PRODUCT_TYPE, PositionFilterOperator.NOT_EQUALS,
      undefined, 'MORTGAGE_BACKED');
  return service.search(new QueryPositionRequest(
    filter, PositionTypeProto.TRANSACTION, PositionViewProto.DEFAULT_VIEW,
    [FieldProto.PRODUCT_TYPE], measures,
    new ZonedDateTime(fromInstant(endOfDay(asOf, 'America/New_York'), 'America/New_York'))));
}

// One search per date, side by side, keyed by its date.
const results = await Promise.all(dates.map(search));
export const positions = Object.fromEntries(dates.map((asOf, i) => [asOf, results[i]]));
console.log(week, results.map((rows) => rows.length));
