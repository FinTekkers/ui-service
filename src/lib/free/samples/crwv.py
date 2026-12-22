import os
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.position.measure_pb2 import MeasureProto
from fintekkers.models.position.position_pb2 import PositionProto
from fintekkers.models.position.position_util_pb2 import MeasureMapEntry
from fintekkers.models.price.price_pb2 import PriceProto
from fintekkers.models.security.identifier.identifier_pb2 import IdentifierProto
from fintekkers.models.security.identifier.identifier_type_pb2 import IdentifierTypeProto
from fintekkers.wrappers.models.position import Position
from fintekkers.wrappers.models.price import Price
from fintekkers.wrappers.models.util.serialization import ProtoSerializationUtil
from fintekkers.wrappers.requests.security import QuerySecurityRequest
from fintekkers.wrappers.requests.valuation import ValuationRequests
from fintekkers.wrappers.services.security import SecurityService
from fintekkers.wrappers.services.valuation import ValuationService

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")

# The CoreWeave 9.25% 2030 notes at the page's example clean price.
ISIN = "USU2069EAA83"
PRICE = "81.375"
# The calculator on 100 face, DV01 on $1,000,000 face.
CALC_FACE = "100"
DV01_FACE = "1000000"
CALC_MEASURES = [MeasureProto.ACCRUED_INTEREST, MeasureProto.DIRTY_PRICE, MeasureProto.YIELD_TO_MATURITY,
                 MeasureProto.MACAULAY_DURATION, MeasureProto.MODIFIED_DURATION, MeasureProto.CONVEXITY,
                 MeasureProto.PRESENT_VALUE_CASHFLOWS]
DV01_MEASURES = [MeasureProto.DV01]
SWEEP_MEASURES = [MeasureProto.YIELD_TO_MATURITY]
# The price/yield sweep: 60 to 110 in steps of 2.5.
SWEEP_PRICES = ["60", "62.5", "65", "67.5", "70", "72.5", "75", "77.5", "80", "82.5",
                "85", "87.5", "90", "92.5", "95", "97.5", "100", "102.5", "105", "107.5", "110"]


def crwv():
    # Trade today in New York; valuation-service settles T+1 on its US_SIFMA calendar.
    trade_date = datetime.now(ZoneInfo("America/New_York")).date()
    settlement = ValuationRequests.settlement_convention(
        ProtoSerializationUtil.serialize(trade_date), 1, "US_SIFMA")

    # 1. The notes, from the security master by ISIN.
    isin = IdentifierProto(identifier_type=IdentifierTypeProto.ISIN, identifier_value=ISIN)
    request = QuerySecurityRequest.create_query_request({FieldProto.IDENTIFIER: isin})
    bonds = list(SecurityService().search(request))
    if not bonds:
        raise SystemExit(f"No security for ISIN {ISIN}")
    bond = bonds[0]
    service = ValuationService()

    def value(price, face, measures):
        # face of the notes at clean price, valued to maturity.
        position = Position(PositionProto(measures=[MeasureMapEntry(
            measure=MeasureProto.DIRECTED_QUANTITY,
            measure_decimal_value=ProtoSerializationUtil.serialize(Decimal(face)))]))
        clean = Price(PriceProto(price=ProtoSerializationUtil.serialize(Decimal(price))))
        return service.run_valuation(bond, position, clean, measures, datetime.now(),
                                     settlement_convention=settlement)

    # 2. The main valuation, 3. DV01, 4. the yield at each sweep price.
    return {
        "security": bond,
        "valuation": value(PRICE, CALC_FACE, CALC_MEASURES),
        "dv01": value(PRICE, DV01_FACE, DV01_MEASURES),
        "sweep": [value(price, CALC_FACE, SWEEP_MEASURES) for price in SWEEP_PRICES],
    }


def show(label, response):
    for entry in response.measure_results:
        print(label, MeasureProto.Name(entry.measure),
              ProtoSerializationUtil.deserialize(entry.measure_decimal_value))


if __name__ == "__main__":
    results = crwv()
    print("security", ISIN, results["security"].proto.description)
    show("valuation", results["valuation"])
    show("dv01", results["dv01"])
    for price, response in zip(SWEEP_PRICES, results["sweep"]):
        show(f"sweep {price}", response)
