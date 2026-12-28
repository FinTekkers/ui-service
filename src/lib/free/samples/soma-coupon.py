import math
import os
from datetime import datetime, timedelta

import pytz
from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.position.position_util_pb2 import PositionFilterOperator
from fintekkers.models.transaction.transaction_type_pb2 import TransactionTypeProto
from fintekkers.models.util.object_type_pb2 import ObjectTypeProto
from fintekkers.requests.transaction.query_transaction_request_pb2 import QueryTransactionRequestProto
from fintekkers.wrappers.models.position_filter import PositionFilter
from fintekkers.wrappers.models.util.decimal import decode_decimal
from fintekkers.wrappers.models.util.local_timestamp import end_of_day
from fintekkers.wrappers.models.util.serialization import ProtoSerializationUtil
from fintekkers.wrappers.requests.transaction import QueryTransactionRequest
from fintekkers.wrappers.services.transaction import TransactionService
from fintekkers.wrappers.util.object_types import stamp

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")


def bill_investment_yield(price, settle, maturity):
    # A bill's bond-equivalent (investment) yield, %: price P per 100, d
    # days to maturity, B 366 when a 29 February falls within the 12 months
    # after settlement, else 365. Up to 182 days the simple formula holds;
    # beyond, a*i^2 + b*i + c = 0 with a = d/(2B) - 0.25, b = d/B,
    # c = (P - 100)/P; when a is 0, i = -c/b.
    days = (maturity - settle).days
    end = settle.replace(year=settle.year + 1)
    basis = 365
    for year in range(settle.year, end.year + 1):
        leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
        feb29 = f"{year}-02-29"
        if leap and feb29 > settle.isoformat() and feb29 <= end.isoformat():
            basis = 366
    if days <= 182:
        return ((100 - price) / price) * (basis / days) * 100
    a = days / (2 * basis) - 0.25
    b = days / basis
    c = (price - 100) / price
    if a == 0:
        return (-c / b) * 100
    return ((-b + math.sqrt(b * b - 4 * a * c)) / (2 * a)) * 100


def soma_book_yield_trades():
    # The latest H.4.1 week: the last Wednesday on or before today, UTC.
    today = datetime.now(pytz.utc).date()
    week = today - timedelta(days=(today.weekday() - 2) % 7)

    # SOMA's BUY and SELL trades on or before the week, other than mortgage
    # securities, valued at the end of that day in New York.
    horizon = end_of_day(week, "America/New_York").astimezone(pytz.timezone("America/New_York"))

    def filt(tx_type):
        return (PositionFilter()
                .add_filter(FieldProto.PORTFOLIO_NAME, PositionFilterOperator.EQUALS,
                            "Federal Reserve SOMA Holdings")
                .add_filter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS, week)
                .add_filter(FieldProto.TRANSACTION_TYPE, PositionFilterOperator.EQUALS, tx_type)
                .add_filter(FieldProto.PRODUCT_TYPE, PositionFilterOperator.NOT_EQUALS,
                            "MORTGAGE_BACKED"))

    def search(tx_type):
        proto = stamp(QueryTransactionRequestProto(
            search_transaction_input=filt(tx_type).to_proto(),
            as_of=ProtoSerializationUtil.serialize(horizon),
            limit=100000,
        ), ObjectTypeProto.OBJECT_TYPE_QUERY_TRANSACTION_REQUEST)
        return TransactionService().search_with_security_and_portfolio(QueryTransactionRequest(proto))

    trades = (search(TransactionTypeProto.BUY)
              + search(TransactionTypeProto.SELL))

    # Each purchase's price, coupon and maturity: the page turns them into book yields.
    for trade in trades:
        t = trade.proto
        day = t.trade_date
        bond = t.security.bond_details
        mat = bond.maturity_date
        print(f"{day.year}-{day.month:02d}-{day.day:02d}",
              decode_decimal(t.price.price) if t.HasField("price") else None,
              decode_decimal(bond.coupon_rate) if bond.HasField("coupon_rate") else None,
              f"{mat.year}-{mat.month:02d}-{mat.day:02d}" if mat.year else None)
    return {"book_yield": trades}


if __name__ == "__main__":
    for name, rows in soma_book_yield_trades().items():
        print(name, len(rows))
