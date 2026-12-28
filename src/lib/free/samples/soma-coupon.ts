import { TransactionService } from '@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { endOfDay, fromInstant } from '@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp';
import { decodeDecimal, toCanonicalString } from '@fintekkers/ledger-models/node/wrappers/models/utils/decimal';
import { PositionFilterOperator } from '@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
import { TransactionTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js';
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

// SOMA's BUY and SELL trades on or before the week, other than mortgage
// securities, valued at the end of that day in New York.
const [y, m, d] = week.split('-').map(Number);
function filterFor(type: 'BUY' | 'SELL') {
  return new PositionFilter()
    .addEqualsFilter(FieldProto.PORTFOLIO_NAME, 'Federal Reserve SOMA Holdings')
    .addFilter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS,
      new Date(y, m - 1, d))
    .addEqualsFilter(FieldProto.TRANSACTION_TYPE, TransactionTypeProto[type])
    .addFilter(FieldProto.PRODUCT_TYPE, PositionFilterOperator.NOT_EQUALS,
      undefined, 'MORTGAGE_BACKED');
}
const asOf = new ZonedDateTime(fromInstant(endOfDay(week, 'America/New_York'), 'America/New_York'));
const buys = await service.searchWithSecurityAndPortfolio(asOf.toProto(), filterFor('BUY'), 100000);
const sells = await service.searchWithSecurityAndPortfolio(asOf.toProto(), filterFor('SELL'), 100000);
const trades = [...buys, ...sells];

// A bill's bond-equivalent (investment) yield, %: price P per 100, d days
// to maturity, B 366 when a 29 February falls within the 12 months after
// settlement, else 365. Up to 182 days the simple formula holds; beyond,
// a*i^2 + b*i + c = 0 with a = d/(2B) - 0.25, b = d/B, c = (P - 100)/P.
function billInvestmentYield(price: number, settle: string, maturity: string): number {
  const days = Math.round((Date.parse(maturity) - Date.parse(settle)) / DAY);
  const end = new Date(Date.parse(settle));
  end.setUTCFullYear(end.getUTCFullYear() + 1);
  const endIso = end.toISOString().slice(0, 10);
  let basis = 365;
  for (let year = Number(settle.slice(0, 4)); year <= Number(endIso.slice(0, 4)); year++) {
    const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
    if (leap && `${year}-02-29` > settle && `${year}-02-29` <= endIso) basis = 366;
  }
  if (days <= 182) return ((100 - price) / price) * (basis / days) * 100;
  const a = days / (2 * basis) - 0.25;
  const b = days / basis;
  const c = (price - 100) / price;
  if (a === 0) return (-c / b) * 100;
  return ((-b + Math.sqrt(b * b - 4 * a * c)) / (2 * a)) * 100;
}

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
