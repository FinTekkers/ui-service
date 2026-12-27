import os
from datetime import date, datetime, timedelta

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


def soma_pnl_positions():
    # The latest H.4.1 week: the last Wednesday on or before today, UTC.
    today = datetime.now(pytz.utc).date()
    week = today - timedelta(days=(today.weekday() - 2) % 7)

    # 31 December 2010 to 2025, then the latest week. A period's result is
    # its end date's figures less its start date's.
    dates = [f"{year}-12-31" for year in range(2010, 2026)] + [week.isoformat()]

    # PositionService searches by portfolio, so look SOMA's up by name.
    request = QueryPortfolioRequest.create_query_request(
        {FieldProto.PORTFOLIO_NAME: "Federal Reserve SOMA Holdings"}
    )
    portfolio = next(PortfolioService().search(request))
    service = PositionService()

    def search(as_of):
        # SOMA's trades on or before as_of, valued at the end of that day in
        # New York, by product type: the four parts, market value and accrued
        # interest, and the face value.
        horizon = end_of_day(date.fromisoformat(as_of), "America/New_York").astimezone(
            pytz.timezone("America/New_York"))
        request = QueryPositionRequest.create_query_request(
            portfolio, PositionViewProto.DEFAULT_VIEW, horizon, FieldProto.TRADE_DATE,
            [FieldProto.PRODUCT_TYPE],
            [MeasureProto.COUPON_INCOME, MeasureProto.MATURITY_PROFIT_LOSS,
             MeasureProto.REALIZED_PROFIT_LOSS, MeasureProto.PROFIT_LOSS,
             MeasureProto.MARKET_VALUE, MeasureProto.ACCRUED_INTEREST,
             MeasureProto.DIRECTED_QUANTITY])
        # The request's own stamp reads horizon's wall clock as this machine's
        # local time: send the true moment, labelled New York.
        request.proto.as_of.CopyFrom(from_instant(horizon, "America/New_York"))
        rows = service._search(request)
        # The Python search takes no product type filter: leave out agency
        # MBS here, as the page's search does.
        return [row for row in rows
                if str(row.get_field_value(FieldProto.PRODUCT_TYPE)) != "MORTGAGE_BACKED"]

    return {as_of: search(as_of) for as_of in dates}


if __name__ == "__main__":
    for as_of, rows in soma_pnl_positions().items():
        print(as_of, len(rows))
