/**
 * US-505: /free/soma-coupon's code samples, shown verbatim on the page,
 * make the loader's one search.
 *
 * - TypeScript (samples/soma-coupon.ts): run with the ledger-models
 *   PositionService mocked and a fixed clock, it sends exactly the
 *   request of src/lib/server/requests/soma.ts's somaCouponSearch, with
 *   the key from $FINTEKKERS_API_KEY, and compiles against the installed
 *   ledger-models.
 * - Python (samples/soma-coupon.py): names the request module's values
 *   (the portfolio, view, fields, measure, the horizon, the end of the
 *   day in New York), reads $FINTEKKERS_API_KEY and parses.
 */
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  search: vi.fn(),
  constructed: [] as (string | undefined)[],
}));

vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/position-service/PositionService",
  () => ({
    PositionService: class {
      constructor(apiKey?: string) {
        mocks.constructed.push(apiKey);
      }
      search = mocks.search;
    },
  })
);

import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { SOMA_PORTFOLIO_NAME, SOMA_VIEW } from "$lib/server/requests/soma";
import { BUSINESS_ZONE } from "$lib/asOf";
import {
  SOMA_COUPON_FIELDS,
  SOMA_COUPON_MEASURES,
  somaCouponSearch,
  somaRequestOf,
} from "$lib/server/requests/soma";
import { somaWeek } from "$lib/free/soma";
import {
  captureRequests,
  fixClock,
  plainRequest,
} from "./helpers/captureRequests";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionViewProto } = position_pkg;

const ROOT = path.resolve(__dirname, "../..");
const TS_SAMPLE = path.join(ROOT, "src/lib/free/samples/soma-coupon.ts");
const PY_SAMPLE = path.join(ROOT, "src/lib/free/samples/soma-coupon.py");
const SAMPLE_KEY = "sentinel-sample-key-505";
const RUN_TIMEOUT_MS = 30_000;

const nameOf = (enumObject: object, value: number) =>
  Object.entries(enumObject).find(([, v]) => v === value)![0];

let restoreClock = () => undefined as void;
const saved = process.env.FINTEKKERS_API_KEY;

beforeEach(() => {
  mocks.search.mockReset();
  mocks.constructed.length = 0;
});

afterEach(() => {
  restoreClock();
  if (saved === undefined) delete process.env.FINTEKKERS_API_KEY;
  else process.env.FINTEKKERS_API_KEY = saved;
});

describe("TypeScript sample (samples/soma-coupon.ts)", () => {
  test(
    "sends the loader's one search with $FINTEKKERS_API_KEY and returns its positions",
    async () => {
      // A Thursday: the latest week is the day before.
      restoreClock = fixClock(new Date("2026-11-05T15:00:00Z"));
      const week = somaWeek(null, "2026-11-05");
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const calls = captureRequests(mocks.search, () => []);

      vi.resetModules();
      const sample = await import("$lib/free/samples/soma-coupon");

      expect(mocks.constructed).toEqual([SAMPLE_KEY]);
      expect(mocks.search).toHaveBeenCalledTimes(1);
      expect(calls.map((c) => c.request)).toEqual([
        plainRequest(somaRequestOf(somaCouponSearch(week))),
      ]);
      expect(Object.keys(sample.positions)).toEqual(["coupon"]);
    },
    RUN_TIMEOUT_MS
  );

  test(
    "with $FINTEKKERS_API_KEY unset, stops before any search",
    async () => {
      delete process.env.FINTEKKERS_API_KEY;
      vi.resetModules();
      await expect(import("$lib/free/samples/soma-coupon")).rejects.toThrow(
        "FINTEKKERS_API_KEY"
      );
      expect(mocks.search).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT_MS
  );

  test("compiles with tsc --noEmit against the installed ledger-models", () => {
    // Under node_modules/ so the copy resolves the same packages.
    const cache = path.join(ROOT, "node_modules/.cache");
    mkdirSync(cache, { recursive: true });
    const dir = mkdtempSync(path.join(cache, "us505-soma-coupon-"));
    try {
      writeFileSync(
        path.join(dir, "soma-coupon.ts"),
        readFileSync(TS_SAMPLE, "utf8")
      );
      const config = JSON.parse(
        readFileSync(
          path.join(ROOT, "src/tests/tsconfig.first-call.json"),
          "utf8"
        ).replace(/^\s*\/\/.*$/gm, "")
      );
      config.files = ["soma-coupon.ts"];
      writeFileSync(path.join(dir, "tsconfig.json"), JSON.stringify(config));
      const run = spawnSync(
        process.execPath,
        [
          path.join(ROOT, "node_modules/typescript/bin/tsc"),
          "--noEmit",
          "-p",
          path.join(dir, "tsconfig.json"),
        ],
        { cwd: ROOT, encoding: "utf8" }
      );
      expect(`${run.stdout}${run.stderr}`).toBe("");
      expect(run.status).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe("Python sample (samples/soma-coupon.py)", () => {
  const source = readFileSync(PY_SAMPLE, "utf8");

  test("names the request module's values and reads $FINTEKKERS_API_KEY", () => {
    const missing = [
      SOMA_PORTFOLIO_NAME,
      `end_of_day(as_of, "${BUSINESS_ZONE}")`,
      '"FINTEKKERS_API_KEY"',
      `PositionViewProto.${nameOf(PositionViewProto, SOMA_VIEW)}`,
      ...SOMA_COUPON_FIELDS.map((f) => `FieldProto.${nameOf(FieldProto, f)}`),
      ...SOMA_COUPON_MEASURES.map(
        (m) => `MeasureProto.${nameOf(MeasureProto, m)}`
      ),
    ].filter((value) => !source.includes(value));
    expect(missing).toEqual([]);
    expect(FieldProto.PRODUCT_TYPE).toBeGreaterThan(0);
  });

  const python = spawnSync("python3", ["--version"]).status === 0;
  test.skipIf(!python)("parses as Python", () => {
    const run = spawnSync(
      "python3",
      ["-c", "import ast, sys; ast.parse(open(sys.argv[1]).read())", PY_SAMPLE],
      { encoding: "utf8" }
    );
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });
});
