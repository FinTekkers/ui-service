import os
from datetime import datetime, timedelta

import pytz
from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.position.measure_pb2 import MeasureProto
from fintekkers.models.position.position_pb2 import PositionViewProto
from fintekkers.wrappers.models.util.local_timestamp import end_of_day, from_instant
from fintekkers.wrappers.requests.portfolio import QueryPortfolioRequest
from fintekkers.wrappers.requests.position import QueryPositionRequest
from fintekkers.wrappers.services.portfolio import PortfolioService
from fintekkers.wrappers.services.position import PositionService

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")


def soma_positions():
    # The latest H.4.1 week: the last Wednesday on or before today, UTC.
    today = datetime.now(pytz.utc).date()
    week = today - timedelta(days=(today.weekday() - 2) % 7)
    year_ago = week - timedelta(days=364)

    # PositionService searches by portfolio, so look SOMA's up by name.
    request = QueryPortfolioRequest.create_query_request(
        {FieldProto.PORTFOLIO_NAME: "Federal Reserve SOMA Holdings"}
    )
    portfolio = next(PortfolioService().search(request))
    service = PositionService()

    def search(as_of, fields, measures):
        # SOMA's trades on or before as_of, valued at the end of that day in New York.
        horizon = end_of_day(as_of, "America/New_York").astimezone(pytz.timezone("America/New_York"))
        request = QueryPositionRequest.create_query_request(portfolio, PositionViewProto.DEFAULT_VIEW,
                                                            horizon, FieldProto.TRADE_DATE, fields, measures)
        # The request's own stamp reads horizon's wall clock as this machine's
        # local time: send the true moment, labelled New York.
        request.proto.as_of.CopyFrom(from_instant(horizon, "America/New_York"))
        return list(service._search(request))

    return {
        # The week's holdings by CUSIP, and the year-ago week's by type and maturity.
        "holdings": search(week,
                           [FieldProto.IDENTIFIER, FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE],
                           [MeasureProto.DIRECTED_QUANTITY, MeasureProto.INFLATION_COMPENSATION]),
        "prior_week": search(year_ago,
                             [FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE],
                             [MeasureProto.DIRECTED_QUANTITY, MeasureProto.INFLATION_COMPENSATION]),
        # Every trade up to the week: by type, and by type and maturity.
        "history": search(week,
                          [FieldProto.TRADE_DATE, FieldProto.TRANSACTION_TYPE, FieldProto.PRODUCT_TYPE],
                          [MeasureProto.DIRECTED_QUANTITY]),
        "mix": search(week,
                      [FieldProto.TRADE_DATE, FieldProto.PRODUCT_TYPE, FieldProto.MATURITY_DATE],
                      [MeasureProto.DIRECTED_QUANTITY]),
    }


if __name__ == "__main__":
    for name, rows in soma_positions().items():
        print(name, len(rows))
