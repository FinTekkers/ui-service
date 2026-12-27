import math
import os
import time
from datetime import datetime, timezone
from decimal import Decimal

from google.protobuf.timestamp_pb2 import Timestamp

from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.position.measure_pb2 import MeasureProto
from fintekkers.models.position.position_pb2 import PositionProto
from fintekkers.models.position.position_util_pb2 import MeasureMapEntry, PositionFilterOperator
from fintekkers.models.price.price_pb2 import PriceProto
from fintekkers.models.security.identifier.identifier_pb2 import IdentifierProto
from fintekkers.models.security.identifier.identifier_type_pb2 import IdentifierTypeProto
from fintekkers.models.security.product_type_pb2 import ProductTypeProto
from fintekkers.models.util.date_range_pb2 import DateRangeProto
from fintekkers.models.util.local_timestamp_pb2 import LocalTimestampProto
from fintekkers.requests.price.query_price_request_pb2 import PRICE_HORIZON_MAX
from fintekkers.requests.valuation.product_inputs_pb2 import (
    InflationIndexInput, MonthlyIndexReading, MonthlyIndexReadings)
from fintekkers.wrappers.models.position_filter import PositionFilter
from fintekkers.wrappers.models.price import market_price_decimal
from fintekkers.wrappers.models.security.product_inputs import MarketData, for_security
from fintekkers.wrappers.models.util.local_timestamp import end_of_day, from_instant
from fintekkers.wrappers.models.util.serialization import ProtoSerializationUtil
from fintekkers.wrappers.requests.price import QueryPriceRequest
from fintekkers.wrappers.requests.security import QuerySecurityRequest
from fintekkers.wrappers.requests.valuation import ValuationRequests
from fintekkers.wrappers.services.price import PriceService
from fintekkers.wrappers.services.security import SecurityService
from fintekkers.wrappers.services.valuation import ValuationService

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")

# TII 1 7/8 01/15/36.
CUSIP = "91282CPU9"
# Rows per price read: the service returns at most 10,000.
PRICE_LIMIT = 10_000
# CPI-U NSA, and the reference CPI's months m-3 and m-2 of the price date's month m.
CPI_SERIES_ID = "CUUR0000SA0"
CPI_LAGS = [3, 2]
# A month BLS never published: Treasury's TIPS index stands in as the year-ago level.
TREASURY_FILLS = {"2025-10": "325.604"}
MAIN_MEASURES = [MeasureProto.REFERENCE_CPI, MeasureProto.INDEX_RATIO, MeasureProto.INFLATION_ADJUSTED_PRINCIPAL,
                 MeasureProto.MARKET_VALUE, MeasureProto.YIELD_TO_MATURITY, MeasureProto.PRESENT_VALUE_CASHFLOWS]
ACCRUAL_MEASURES = [MeasureProto.ACCRUED_INTEREST]
PROJECTION_MEASURES = [MeasureProto.PRESENT_VALUE_CASHFLOWS]


def instant(when):
    # A UTC instant as a request timestamp.
    stamp = Timestamp()
    stamp.FromDatetime(when)
    return LocalTimestampProto(timestamp=stamp, time_zone="UTC")


def at(price):
    return price.proto.as_of.timestamp.ToDatetime(tzinfo=timezone.utc)


def by_security(uuid):
    return PositionFilter().add_filter(FieldProto.SECURITY_ID, PositionFilterOperator.EQUALS, uuid)


def by_month(rows):
    # One level per month: the latest stamp wins.
    months = {}
    for p in rows:
        key = at(p).strftime("%Y-%m")
        if key not in months or at(p) > at(months[key]):
            months[key] = p
    return months


def level(price):
    return ProtoSerializationUtil.deserialize(price.proto.price)


def tips():
    securities, prices = SecurityService(), PriceService()

    # 1. The TIPS, from the security master by CUSIP.
    cusip = IdentifierProto(identifier_type=IdentifierTypeProto.CUSIP, identifier_value=CUSIP)
    found = list(securities.search(QuerySecurityRequest.create_query_request({FieldProto.IDENTIFIER: cusip})))
    if not found:
        raise SystemExit(f"No security for CUSIP {CUSIP}")
    bond = found[0]

    # 2. Every stored price, up to now rounded up to the second, in one read.
    as_of = instant(datetime.fromtimestamp(math.ceil(time.time()), timezone.utc))
    tips_prices = list(prices.search(QueryPriceRequest.create_search_request(
        as_of, by_security(bond.get_id()), limit=PRICE_LIMIT)))
    if len(tips_prices) >= PRICE_LIMIT:
        raise SystemExit(f"{PRICE_LIMIT} prices: more may be stored; read them in date windows")
    if not tips_prices:
        raise SystemExit(f"No price for CUSIP {CUSIP}")
    # The page values the latest price of the past 7 days; this values the newest row.
    newest = max(tips_prices, key=at)
    price = ProtoSerializationUtil.deserialize(market_price_decimal(newest.proto))
    price_date = at(newest).date()

    # 3. The CPI-U NSA series, among the RATES securities.
    rates = list(securities.search(QuerySecurityRequest.create_query_request({FieldProto.ASSET_CLASS: "RATES"})))
    series = next((s for s in rates if s.proto.product_type == ProductTypeProto.CPI_SERIES and any(
        i.identifier_type == IdentifierTypeProto.SERIES_ID and i.identifier_value == CPI_SERIES_ID
        for i in s.proto.identifiers)), None)
    if series is None:
        raise SystemExit(f"No CPI-U series {CPI_SERIES_ID}")

    # 4. CPI-U for months m-3 and m-2, each read as [1st 00:00Z, next 1st 00:00Z].
    readings = []
    for lag in CPI_LAGS:
        index = price_date.year * 12 + price_date.month - 1 - lag
        start = datetime(index // 12, index % 12 + 1, 1, tzinfo=timezone.utc)
        end = datetime((index + 1) // 12, (index + 1) % 12 + 1, 1, tzinfo=timezone.utc)
        window = DateRangeProto(start=instant(start), end=instant(end))
        rows = prices.search(QueryPriceRequest.create_search_request(
            instant(datetime.now(timezone.utc)), by_security(series.get_id()), date_range=window))
        reading = by_month(p for p in rows if at(p) < end).get(start.strftime("%Y-%m"))
        if reading is None:
            raise SystemExit(f"No CPI-U level for {start:%Y-%m}")
        readings.append((start.year, start.month, level(reading)))

    # 5. CPI-U's change over the 12 months to its latest month, in percent a year.
    history = by_month(prices.search(QueryPriceRequest.create_search_request(
        instant(datetime.now(timezone.utc)), by_security(series.get_id()), horizon=PRICE_HORIZON_MAX)))
    if not history:
        raise SystemExit("No CPI-U levels")
    latest_month = max(history)
    year, month = (int(part) for part in latest_month.split("-"))
    year_ago = f"{year - 1}-{month:02d}"
    year_ago_level = level(history[year_ago]) if year_ago in history else TREASURY_FILLS.get(year_ago)
    if year_ago_level is None:
        raise SystemExit(f"No CPI-U level for {year_ago}")
    inflation_rate = (level(history[latest_month]) / Decimal(year_ago_level) - 1) * 100

    # 6. Three valuations of the TIPS's face, as of the end of the price date in
    # New York: the figures, accrued interest, and the cashflows projected at that rate.
    # run_valuation can't send TipsInput.assumed_inflation_rate, so each
    # request is built with ValuationRequests.typed and sent on the wrapper's
    # own channel (the broker, with your key).
    cpi = InflationIndexInput(readings=MonthlyIndexReadings(readings=[
        MonthlyIndexReading(year=y, month=m, value=ProtoSerializationUtil.serialize(v)) for y, m, v in readings]))
    position = PositionProto(measures=[MeasureMapEntry(
        measure=MeasureProto.DIRECTED_QUANTITY,
        measure_decimal_value=ProtoSerializationUtil.serialize(bond.get_face_value()))])
    valuation_as_of = from_instant(end_of_day(price_date, "America/New_York"), "America/New_York")
    service = ValuationService()

    def value(measures, assumed_inflation_rate=None):
        product_input = for_security(bond.proto, PriceProto(price=ProtoSerializationUtil.serialize(price)),
                                     MarketData(cpi=cpi))
        if assumed_inflation_rate is not None:
            product_input.tips.assumed_inflation_rate.CopyFrom(ProtoSerializationUtil.serialize(assumed_inflation_rate))
        return service.stub.RunValuation(ValuationRequests.typed(valuation_as_of, product_input, position, measures))

    return {
        "security": bond,
        "prices": tips_prices,
        "cpi": readings,
        "cpi_latest_month": latest_month,
        "inflation_rate": inflation_rate,
        "valuation": value(MAIN_MEASURES),
        "accrued": value(ACCRUAL_MEASURES),
        "projection": value(PROJECTION_MEASURES, inflation_rate),
    }


def show(label, response):
    for entry in response.measure_results:
        print(label, MeasureProto.Name(entry.measure),
              ProtoSerializationUtil.deserialize(entry.measure_decimal_value))
    for cf in response.cashflows:
        print(label, "cashflow", f"{cf.cashflow_date.year}-{cf.cashflow_date.month}-{cf.cashflow_date.day}",
              ProtoSerializationUtil.deserialize(cf.fv_amount))


if __name__ == "__main__":
    results = tips()
    print("security", CUSIP, results["security"].proto.description)
    for p in results["prices"]:
        print("price", at(p).isoformat(), ProtoSerializationUtil.deserialize(market_price_decimal(p.proto)))
    for y, m, v in results["cpi"]:
        print("cpi", f"{y}-{m}", v)
    print("cpi 12-month change", results["cpi_latest_month"], results["inflation_rate"])
    show("valuation", results["valuation"])
    show("accrued", results["accrued"])
    show("projection", results["projection"])
