/**
 * US-488 metric 1, the Python samples: tips.py, soma.py and soma-pnl.py
 * build their as-of from a date with ledger-models' end_of_day (LM-707).
 * Each sample's own as-of statements are run under python3 for 24 Dec
 * 2026, with the real ledger-models Python package at the version the
 * lock file resolves, and must send exactly what the TypeScript endOfDay
 * gives: seconds, nanos and the America/New_York label. The SOMA samples'
 * TRADE_DATE filter must still read 24 Dec.
 *
 * The statements are taken from the sample's search (or tips) function by
 * Python's ast, so a change to the sample's as-of is what runs here. Only
 * protobuf, pytz and ledger-models are installed (pip --target, under
 * node_modules/.cache): no gRPC call is made. An install that fails fails
 * the test.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { nyEndOfDay } from "./helpers/nyEndOfDay";

const ROOT = path.resolve(__dirname, "../..");
const SAMPLES = path.join(ROOT, "src/lib/free/samples");
const DATE = "2026-12-24";

const LOCKED: string = JSON.parse(
  readFileSync(path.join(ROOT, "package-lock.json"), "utf8")
).packages["node_modules/@fintekkers/ledger-models"].version;
const SITE = path.join(ROOT, `node_modules/.cache/us488-py-lm-${LOCKED}`);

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

const python = spawnSync("python3", ["--version"]).status === 0;

/** ledger-models' Python package, protobuf and pytz in SITE. */
function install(): void {
  if (existsSync(path.join(SITE, "fintekkers"))) return;
  mkdirSync(path.dirname(SITE), { recursive: true });
  const run = spawnSync(
    "python3",
    [
      "-m",
      "pip",
      "install",
      "--quiet",
      "--disable-pip-version-check",
      "--no-deps",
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

  // soma.py's dates are datetime.date; soma-pnl.py's are ISO text.
  test.each([
    ["soma.py", "date"],
    ["soma-pnl.py", "str"],
  ] as const)(
    "%s searches as of endOfDay('2026-12-24', 'America/New_York'), trades up to 24 Dec",
    (sample, kind) => {
      install();
      const got = runAsOf(sample, "search", "as_of", kind);
      expect(got.statements).toHaveLength(2);
      const { statements: _s, tradeDate, ...stamp } = got;
      expect(stamp).toEqual(nyEndOfDay(DATE));
      expect(tradeDate).toBe(DATE);
    }
  );
});
