/**
 * US-475: the portfolio page's broker requests, in one place, so tests can
 * check exactly what is sent.
 *
 *  - holdings: the Position/Search the portfolios list's positions link
 *    already makes (DIRECTED_QUANTITY, MARKET_VALUE, PROFIT_LOSS by
 *    SECURITY_DESCRIPTION, TRANSACTION / DEFAULT_VIEW, TRADE_DATE <= today),
 *    filtered on PORTFOLIO_ID, minus the yield measures;
 *  - recent transactions: Transaction/Search on PORTFOLIO_ID and
 *    TRADE_DATE <= today, the latest 20 by trade date (LM-699 order_by,
 *    honoured by LS-335 with limit). Bond maturities are stored as
 *    future-dated trades, so without the date filter a bond portfolio's
 *    latest 20 are maturities decades ahead.
 *
 * Both use the same `today`. Server and tests only: it imports the
 * ledger-models wrappers, so it lives under src/lib/server/.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import order_by_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/transaction_order_by_pb.js";
import type { TransactionOrderByProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/transaction_order_by_pb";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/wrappers/models/position/position_filter_operator";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;

/** TRADE_DATE <= today, as /data/positions sends its Business date. */
export const TRADE_DATE_OPERATOR = "LESS_THAN_OR_EQUALS";

export const HOLDINGS_FIELDS = [FieldProto.SECURITY_DESCRIPTION];
export const HOLDINGS_MEASURES = [
  MeasureProto.DIRECTED_QUANTITY,
  MeasureProto.MARKET_VALUE,
  MeasureProto.PROFIT_LOSS,
];

/** The holdings search, as FetchPosition's arguments. */
export function holdingsQuery(portfolioId: string, today: string) {
  return {
    requestData: { fields: HOLDINGS_FIELDS, measures: HOLDINGS_MEASURES },
    positionView: PositionViewProto.DEFAULT_VIEW,
    positionType: PositionTypeProto.TRANSACTION,
    tradeDate: today,
    tradeDateOperator: TRADE_DATE_OPERATOR,
    portfolioId,
  };
}

export const RECENT_TRANSACTIONS_LIMIT = 20;

export type RecentTransactionsQuery = {
  filter: PositionFilter;
  limit: number;
  orderBy: TransactionOrderByProto;
};

/** The latest 20 transactions of `portfolioId` traded on or before `today`,
 * newest first. */
export function recentTransactionsQuery(
  portfolioId: string,
  today: string
): RecentTransactionsQuery {
  const filter = new PositionFilter();
  filter.addFilter(
    FieldProto.PORTFOLIO_ID,
    PositionFilterOperator.fromName("EQUALS"),
    new UUID(UUID.fromString(portfolioId.trim()))
  );
  filter.addFilter(
    FieldProto.TRADE_DATE,
    PositionFilterOperator.fromName(TRADE_DATE_OPERATOR),
    new Date(today)
  );
  return {
    filter,
    limit: RECENT_TRANSACTIONS_LIMIT,
    orderBy: order_by_pkg.TransactionOrderByProto.TRADE_DATE_NEWEST_FIRST,
  };
}
