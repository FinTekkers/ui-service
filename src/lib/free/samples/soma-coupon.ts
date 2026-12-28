import { TransactionService } from '@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { endOfDay, fromInstant } from '@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp';
import { decodeDecimal, toCanonicalString } from '@fintekkers/ledger-models/node/wrappers/models/utils/decimal';
import { PositionFilterOperator } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
const { FieldProto } = field_pkg;

// Your free API key (Pro register/login).
const { env } = process;
const apiKey = env.FINTEKKERS_API_KEY;
if (!apiKey) throw new Error('Set FINTEKKERS_API_KEY to your API key');
const service = new TransactionService(apiKey);

// The latest H.4.1 week: the last Wednesday on or before today, UTC.
const DAY = 24 * 60 * 60 * 1000;
const today = Date.parse(new Date().toISOString().slice(0, 10));
const back = (new Date(today).getUTCDay() - 3 + 7) % 7;
const week = new Date(today - back * DAY).toISOString().slice(0, 10);

// SOMA's trades on or before the week, valued at the end of that day in New York.
const [y, m, d] = week.split('-').map(Number);
const filter = new PositionFilter()
  .addEqualsFilter(FieldProto.PORTFOLIO_NAME, 'Federal Reserve SOMA Holdings')
  .addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS,
    new Date(y, m - 1, d));
const asOf = new ZonedDateTime(fromInstant(endOfDay(week, 'America/New_York'), 'America/New_York'));
const trades = await service.searchWithSecurityAndPortfolio(asOf.toProto(), filter, 100000);

// Each purchase's price, coupon and maturity: the page turns them into book yields.
for (const trade of trades) {
  const raw = trade.proto.getPrice()?.getPrice();
  const security = trade.getSecurity();
  const maturity = security.getMaturityDate();
  console.log(
    trade.getTradeDate()?.toISOString().slice(0, 10),
    raw ? toCanonicalString(decodeDecimal(raw)) : 'no price',
    security.isBond() ? security.getCouponRate()?.toString() ?? '' : '',
    maturity ? maturity.toISOString().slice(0, 10) : '');
}

export const transactions = { bookYield: trades };
console.log(week, trades.length);
