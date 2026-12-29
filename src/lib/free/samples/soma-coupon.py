import os
from datetime import datetime, timedelta

import pytz
from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.position.position_util_pb2 import FieldMapEntry, PositionFilterOperator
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


def soma_book_yield_trades():
    # The latest H.4.1 week: the last Wednesday on or before today, UTC.
    today = datetime.now(pytz.utc).date()
    week = today - timedelta(days=(today.weekday() - 2) % 7)

    # SOMA's BUY and SELL trades on or before the week, other than mortgage
    # securities, valued at the end of that day in New York.
    horizon = end_of_day(week, "America/New_York").astimezone(pytz.timezone("America/New_York"))

    def filt(tx_type):
        proto = (PositionFilter()
                .add_filter(FieldProto.PORTFOLIO_NAME, PositionFilterOperator.EQUALS,
                            "Federal Reserve SOMA Holdings")
                .add_filter(FieldProto.TRADE_DATE, PositionFilterOperator.LESS_THAN_OR_EQUALS, week)
                .add_filter(FieldProto.PRODUCT_TYPE, PositionFilterOperator.NOT_EQUALS,
                            "MORTGAGE_BACKED")
                .to_proto())
        # PositionFilter refuses TRANSACTION_TYPE ("does not support enum
        # field"), so append it to the proto directly.
        proto.filters.append(FieldMapEntry(field=FieldProto.TRANSACTION_TYPE, operator=PositionFilterOperator.EQUALS, enum_value=tx_type))
        return proto

    def search(tx_type):
        proto = stamp(QueryTransactionRequestProto(
            search_transaction_input=filt(tx_type),
            as_of=ProtoSerializationUtil.serialize(horizon),
            limit=100000,
        ), ObjectTypeProto.OBJECT_TYPE_QUERY_TRANSACTION_REQUEST)
        return TransactionService().search_with_security_and_portfolio(QueryTransactionRequest(proto))

    trades = (search(TransactionTypeProto.BUY)
              + search(TransactionTypeProto.SELL))

    # Each trade's type, price, coupon, maturity and face: the page turns
    # each purchase into a book yield at the price paid, weighted by face.
    for trade in trades:
        t = trade.proto
        day = t.trade_date
        bond = t.security.bond_details
        mat = bond.maturity_date
        print(f"{day.year}-{day.month:02d}-{day.day:02d}",
              TransactionTypeProto.Name(t.transaction_type) if t.transaction_type else None,
              decode_decimal(t.price.price) if t.HasField("price") else None,
              decode_decimal(bond.coupon_rate) if bond.HasField("coupon_rate") else None,
              f"{mat.year}-{mat.month:02d}-{mat.day:02d}" if mat.year else None,
              decode_decimal(t.quantity) if t.HasField("quantity") else None)
    return {"book_yield": trades}


if __name__ == "__main__":
    for name, rows in soma_book_yield_trades().items():
        print(name, len(rows))
