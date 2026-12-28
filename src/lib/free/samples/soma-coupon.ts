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

// SOMA's trades on or before `asOf`, valued at the end of that day in New York.
function search(asOf: string, fields: number[], measures: number[]) {
  const [y, m, d] = asOf.split('-').map(Number);
  const filter = new PositionFilter()
    .addEqualsFilter(FieldProto.PORTFOLIO_NAME, 'Federal Reserve SOMA Holdings')
    .addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS,
      new Date(y, m - 1, d));
  return service.search(new QueryPositionRequest(
    filter, PositionTypeProto.TRANSACTION, PositionViewProto.DEFAULT_VIEW,
    fields, measures, new ZonedDateTime(fromInstant(endOfDay(asOf, 'America/New_York'), 'America/New_York'))));
}

// Every trade up to the week, by type and security (the coupon is on each
// security).
const coupon = await search(week,
  [FieldProto.TRADE_DATE, FieldProto.PRODUCT_TYPE, FieldProto.SECURITY],
  [MeasureProto.DIRECTED_QUANTITY]);

export const positions = { coupon };
console.log(week, coupon.length);
