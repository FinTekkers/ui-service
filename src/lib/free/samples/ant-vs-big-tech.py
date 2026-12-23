import os
from datetime import datetime, timedelta, timezone

from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.price.price_series_pb2 import PriceSeriesBasisProto
from fintekkers.models.security.identifier.identifier_pb2 import IdentifierProto
from fintekkers.models.security.identifier.identifier_type_pb2 import IdentifierTypeProto
from fintekkers.wrappers.models.util.serialization import ProtoSerializationUtil
from fintekkers.wrappers.requests.security import QuerySecurityRequest
from fintekkers.wrappers.services.security import SecurityService

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")

# Anthropic, the ten biggest US tech companies and the S&P 500 ETF, by
# exchange ticker.
TICKERS = ["ANT", "AAPL", "GOOGL", "MSFT", "NVDA", "AMZN", "SPCX", "AVGO", "META", "TSLA", "MU", "SPY"]
# Split-adjusted closes, one call per ticker.
BASES = [PriceSeriesBasisProto.PRICE_RETURN]
# The page's longest timeframe: five years back to today (UTC).
DAYS = 5 * 365 + 1


def price_series():
    end = datetime.now(timezone.utc).date()
    start = end - timedelta(days=DAYS)
    service = SecurityService()
    results = {}
    for ticker in TICKERS:
        # 1. The security, from the security master by exchange ticker.
        identifier = IdentifierProto(identifier_type=IdentifierTypeProto.EXCH_TICKER, identifier_value=ticker)
        found = list(service.search(QuerySecurityRequest.create_query_request({FieldProto.IDENTIFIER: identifier})))
        if not found:
            raise SystemExit(f"No security for ticker {ticker}")

        # 2. Security.GetPriceSeries: the split-adjusted closes.
        response = service.get_price_series(found[0].get_id(), BASES, start, end)
        results[ticker] = {
            PriceSeriesBasisProto.Name(series.basis): sorted(
                (ProtoSerializationUtil.deserialize(point.date), ProtoSerializationUtil.deserialize(point.value))
                for point in series.points)
            for series in response.series
        }
    return results


if __name__ == "__main__":
    for ticker, by_basis in price_series().items():
        for basis, points in by_basis.items():
            ends = [f"{day.isoformat()} {value}" for day, value in points[:1] + points[-1:]]
            print(ticker, basis, len(points), "points", *ends)
