import os
from datetime import date, datetime, timezone

from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.security.identifier.identifier_pb2 import IdentifierProto
from fintekkers.models.security.identifier.identifier_type_pb2 import EXCH_TICKER
from fintekkers.wrappers.requests.security import QuerySecurityRequest
from fintekkers.wrappers.services.security import SecurityService
from fintekkers.wrappers.services.security_metric import SecurityMetricService

# Your free API key (Pro register/login): the wrappers send it on every call.
if not os.environ.get("FINTEKKERS_API_KEY"):
    raise SystemExit("Set FINTEKKERS_API_KEY to your API key")


def tqqq_metric_points():
    # TQQQ, found by its exchange ticker.
    request = QuerySecurityRequest.create_query_request(
        {FieldProto.IDENTIFIER: IdentifierProto(identifier_type=EXCH_TICKER, identifier_value="TQQQ")}
    )
    tqqq = next(SecurityService().search(request)).get_id()

    # Each daily series from TQQQ's launch to today (UTC).
    service = SecurityMetricService()
    launch = date.fromisoformat("2010-02-09")
    today = datetime.now(timezone.utc).date()
    points = {}
    for metric in ("SHARES_OUTSTANDING", "NAV_PER_SHARE", "TOTAL_NET_ASSETS"):
        points[metric] = service.get_history(metric, tqqq, launch, today).points

    # EXPENSE_RATIO from the first TOTAL_NET_ASSETS day, plus the ratio in force
    # that day: the latest point on or before it.
    if points["TOTAL_NET_ASSETS"]:
        aum_start = points["TOTAL_NET_ASSETS"][0].date
        points["EXPENSE_RATIO"] = service.get_history("EXPENSE_RATIO", tqqq, aum_start, today).points
        in_force = service.get("EXPENSE_RATIO", [tqqq], aum_start)[tqqq]
        if in_force and in_force.date < aum_start:
            points["EXPENSE_RATIO"].insert(0, in_force)
    return points


if __name__ == "__main__":
    for metric, series in tqqq_metric_points().items():
        for point in series:
            print(metric, point.date.isoformat(), point.value)
