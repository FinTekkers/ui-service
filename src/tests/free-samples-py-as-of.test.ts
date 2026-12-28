/**
 * US-488 metric 1, the Python samples: tips.py, soma.py and soma-pnl.py
 * build their as-of from a date with ledger-models' end_of_day (LM-707).
 * Each sample runs under python3, with the real ledger-models Python
 * package at the version the lock file resolves, and must send exactly
 * what the TypeScript endOfDay gives: seconds, nanos and the
 * America/New_York label. tips.py's as-of statements run for 24 Dec 2026.
 * The SOMA samples' TRADE_DATE filter must read each search's date.
 *
 * tips.py's statements are taken from its tips function by Python's ast,
 * so a change to the sample's as-of is what runs here.
 *
 * US-495: soma.py and soma-pnl.py call the public PositionService.search,
 * which builds the request itself (LM-712 stamps an aware as-of with its
 * true moment, whatever the host zone). Each sample's own function runs
 * with the real PortfolioService search swapped for one SOMA portfolio and
 * only the real PositionService's gRPC stub replaced. The stub records the
 * request it receives and returns no rows; the channel points at
 * 127.0.0.1:1, so nothing reaches a broker. The clock is held at
 * 24 Dec 2026, 12:00 UTC, so the week is 23 Dec. Every search's as-of must
 * be the end of its date in New York under TZ=UTC and TZ=Asia/Tokyo.
 *
 * ledger-models and its dependencies (grpcio, protobuf, pytz, ...) are
 * installed with pip --target under node_modules/.cache. An install that
 * fails fails the test.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { nyEndOfDay } from "./helpers/nyEndOfDay";

const ROOT = path.resolve(__dirname, "../..");
const SAMPLES = path.join(ROOT, "src/lib/free/samples");
const DATE = "2026-12-24";

const LOCKED: string = JSON.parse(
  readFileSync(path.join(ROOT, "package-lock.json"), "utf8")
).packages["node_modules/@fintekkers/ledger-models"].version;
const SITE = path.join(ROOT, `node_modules/.cache/us495-py-lm-${LOCKED}`);

/** Runs the as-of statements of `fn` in `sample`, with `arg` bound to the
 * date (a datetime.date, or its ISO text when `kind` is "str"), and prints the stamp it sends (and the horizon's date, if any). */
const HARNESS = `
import ast, json, sys
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
import pytz
from fintekkers.wrappers.models.util.local_timestamp import end_of_day, from_instant
from fintekkers.requests.position.query_position_request_pb2 import QueryPositionRequestProto

sample, fn, arg, value, kind = sys.argv[1:6]
tree = ast.parse(open(sample).read())
func = next(n for n in ast.walk(tree) if isinstance(n, ast.FunctionDef) and n.name == fn)

def wanted(node):
    if isinstance(node, ast.Assign):
        return any(isinstance(t, ast.Name) and t.id in ("horizon", "valuation_as_of") for t in node.targets)
    return isinstance(node, ast.Expr) and "as_of.CopyFrom" in ast.unparse(node)

body = [n for n in func.body if wanted(n)]
scope = {"date": date, "datetime": datetime, "timedelta": timedelta, "timezone": timezone,
         "pytz": pytz, "end_of_day": end_of_day, "from_instant": from_instant,
         "request": SimpleNamespace(proto=QueryPositionRequestProto()),
         arg: value if kind == "str" else date.fromisoformat(value)}
exec(compile(ast.Module(body=body, type_ignores=[]), sample, "exec"), scope)
stamp = scope["valuation_as_of"] if "valuation_as_of" in scope else scope["request"].proto.as_of
horizon = scope.get("horizon")
print(json.dumps({
    "statements": [ast.unparse(n) for n in body],
    "seconds": stamp.timestamp.seconds,
    "nanos": stamp.timestamp.nanos,
    "timeZone": stamp.time_zone,
    "tradeDate": horizon.date().isoformat() if horizon is not None else None,
}))
`;

/** Runs `fn` in `sample` with the clock at `now`: PortfolioService.search
 * yields one portfolio, and the real PositionService.search runs against a
 * stub that records each request. Prints, per search, the as-of sent and
 * the TRADE_DATE filter's date, and how many calls came through the public
 * PositionService.search. */
const SEARCH_HARNESS = `
import importlib.util, json, sys, uuid
from datetime import date, datetime
from fintekkers.models.portfolio.portfolio_pb2 import PortfolioProto
from fintekkers.models.position.field_pb2 import FieldProto
from fintekkers.models.util.local_date_pb2 import LocalDateProto
from fintekkers.models.util.uuid_pb2 import UUIDProto
from fintekkers.wrappers.models.portfolio import Portfolio
from fintekkers.wrappers.services.portfolio import PortfolioService
from fintekkers.wrappers.services.position import PositionService

sample, fn, now = sys.argv[1:4]
NOW = datetime.fromisoformat(now)

class Clock(datetime):
    @classmethod
    def now(cls, tz=None):
        return NOW.astimezone(tz) if tz is not None else NOW.replace(tzinfo=None)

SOMA = Portfolio(PortfolioProto(uuid=UUIDProto(raw_uuid=uuid.uuid4().bytes),
                                portfolio_name="Federal Reserve SOMA Holdings"))
PortfolioService.search = lambda self, request: iter([SOMA])

sent = []

class Responses:
    def __iter__(self):
        return iter(())
    def cancel(self):
        pass

class Stub:
    def Search(self, request):
        trade_date = None
        for entry in request.filter_fields.filters:
            if entry.field == FieldProto.TRADE_DATE:
                day = LocalDateProto()
                entry.field_value_packed.Unpack(day)
                trade_date = date(day.year, day.month, day.day).isoformat()
        sent.append({"seconds": request.as_of.timestamp.seconds,
                     "nanos": request.as_of.timestamp.nanos,
                     "timeZone": request.as_of.time_zone,
                     "tradeDate": trade_date})
        return Responses()

PositionService().stub = Stub()

public = []
search = PositionService.search
def counted(self, *args, **kwargs):
    public.append(1)
    return search(self, *args, **kwargs)
PositionService.search = counted

spec = importlib.util.spec_from_file_location("sample", sample)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
module.datetime = Clock
getattr(module, fn)()
print(json.dumps({"sent": sent, "public": len(public)}))
`;

const NOW = "2026-12-24T12:00:00+00:00";
const WEEK = "2026-12-23";

const python = spawnSync("python3", ["--version"]).status === 0;

/** ledger-models' Python package and its dependencies in SITE. */
function install(): void {
  if (
    existsSync(path.join(SITE, "fintekkers")) &&
    existsSync(path.join(SITE, "grpc"))
  )
    return;
  mkdirSync(path.dirname(SITE), { recursive: true });
  const run = spawnSync(
    "python3",
    [
      "-m",
      "pip",
      "install",
      "--quiet",
      "--disable-pip-version-check",
      "--no-cache-dir",
      "--target",
      SITE,
      `fintekkers-ledger-models==${LOCKED}`,
      "protobuf>=6.31.1",
      "pytz",
    ],
    { encoding: "utf8", timeout: 180_000 }
  );
  if (run.status !== 0) {
    throw new Error(`pip install failed: ${run.stderr || run.error}`);
  }
}

function runAsOf(
  sample: string,
  fn: string,
  arg: string,
  kind: "date" | "str"
) {
  const run = spawnSync(
    "python3",
    ["-c", HARNESS, path.join(SAMPLES, sample), fn, arg, DATE, kind],
    { encoding: "utf8", env: { ...process.env, PYTHONPATH: SITE } }
  );
  expect(run.stderr).toBe("");
  expect(run.status).toBe(0);
  return JSON.parse(run.stdout) as {
    statements: string[];
    seconds: number;
    nanos: number;
    timeZone: string;
    tradeDate: string | null;
  };
}

describe.skipIf(!python)("Python samples' as-of for 24 Dec 2026", () => {
  test("ledger-models' Python package installs", () => {
    install();
    expect(existsSync(path.join(SITE, "fintekkers"))).toBe(true);
  }, 200_000);

  test("tips.py values as of endOfDay('2026-12-24', 'America/New_York')", () => {
    install();
    const got = runAsOf("tips.py", "tips", "price_date", "date");
    expect(got.statements).toHaveLength(1);
    expect(got.statements[0]).toContain("end_of_day(");
    const { statements: _s, tradeDate: _t, ...stamp } = got;
    expect(stamp).toEqual(nyEndOfDay(DATE));
  });
});

function runSearches(sample: string, fn: string, tz: string) {
  const run = spawnSync(
    "python3",
    ["-c", SEARCH_HARNESS, path.join(SAMPLES, sample), fn, NOW],
    {
      encoding: "utf8",
      cwd: tmpdir(),
      env: {
        PATH: process.env.PATH,
        PYTHONPATH: SITE,
        TZ: tz,
        FINTEKKERS_API_KEY: "test-key",
        BROKER_HOST: "127.0.0.1:1",
      },
    }
  );
  expect(run.status, run.stderr).toBe(0);
  // The services print where they connect; the result is the last line.
  const lines = run.stdout.trim().split("\n");
  return JSON.parse(lines[lines.length - 1]) as {
    sent: {
      seconds: number;
      nanos: number;
      timeZone: string;
      tradeDate: string;
    }[];
    public: number;
  };
}

// The year-ago week is 364 days back; soma-pnl.py also asks for each 31 Dec.
// US-505: soma.py is back to four searches; soma-coupon.py makes one.
const SEARCHES = {
  "soma.py": ["soma_positions", [WEEK, "2025-12-24", WEEK, WEEK]],
  "soma-coupon.py": ["soma_coupon_positions", [WEEK]],
  "soma-pnl.py": [
    "soma_pnl_positions",
    [...Array.from({ length: 16 }, (_, i) => `${2010 + i}-12-31`), WEEK],
  ],
} as const;

describe.skipIf(!python)(
  "SOMA Python samples' PositionService.search as-of, week of 23 Dec 2026",
  () => {
    test.each([
      ["soma.py", "UTC"],
      ["soma.py", "Asia/Tokyo"],
      ["soma-coupon.py", "UTC"],
      ["soma-coupon.py", "Asia/Tokyo"],
      ["soma-pnl.py", "UTC"],
      ["soma-pnl.py", "Asia/Tokyo"],
    ] as const)(
      "%s under TZ=%s sends each search as of the end of its date in New York",
      (sample, tz) => {
        install();
        const [fn, dates] = SEARCHES[sample];
        const got = runSearches(sample, fn, tz);
        expect(got.public).toBe(dates.length);
        expect(got.sent).toEqual(
          dates.map((d) => ({ ...nyEndOfDay(d), tradeDate: d }))
        );
      },
      200_000
    );
  }
);
