/**
 * US-507: /free/treasury-book-yield's code samples, shown verbatim on the
 * page, make the loader's two Transaction searches.
 *
 * - TypeScript (samples/soma-coupon.ts): run with the ledger-models
 *   TransactionService mocked and a fixed clock, it sends exactly the
 *   as-of, filters and limit of src/lib/server/requests/soma.ts's
 *   somaTransactionRequests, with the key from $FINTEKKERS_API_KEY, and
 *   compiles against the installed ledger-models.
 * - Python (samples/soma-coupon.py): names the request module's values
 *   (the portfolio, the trade-date, transaction-type and product-type
 *   filters, the horizon, the end of the day in New York, the limit),
 *   reads $FINTEKKERS_API_KEY and parses.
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
  "@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService",
  () => ({
    TransactionService: class {
      constructor(apiKey?: string) {
        mocks.constructed.push(apiKey);
      }
      searchWithSecurityAndPortfolio = mocks.search;
    },
  })
);

import type { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb";
import type { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import {
  SOMA_BOOK_YIELD_EXCLUDED_TYPE,
  SOMA_PORTFOLIO_NAME,
  SOMA_TRANSACTIONS_LIMIT,
  somaTransactionRequests,
} from "$lib/server/requests/soma";
import { BUSINESS_ZONE } from "$lib/asOf";
import { somaWeek } from "$lib/free/soma";
import { fixClock } from "./helpers/captureRequests";

const ROOT = path.resolve(__dirname, "../..");
const TS_SAMPLE = path.join(ROOT, "src/lib/free/samples/soma-coupon.ts");
const PY_SAMPLE = path.join(ROOT, "src/lib/free/samples/soma-coupon.py");
const SAMPLE_KEY = "sentinel-sample-key-507";
const RUN_TIMEOUT_MS = 30_000;

let restoreClock = () => undefined as void;
const saved = process.env.FINTEKKERS_API_KEY;

beforeEach(() => {
  mocks.search.mockReset();
  mocks.search.mockResolvedValue([]);
  mocks.constructed.length = 0;
});

afterEach(() => {
  restoreClock();
  if (saved === undefined) delete process.env.FINTEKKERS_API_KEY;
  else process.env.FINTEKKERS_API_KEY = saved;
});

describe("TypeScript sample (samples/soma-coupon.ts)", () => {
  test(
    "sends the loader's two searches with $FINTEKKERS_API_KEY and returns its trades",
    async () => {
      // A Thursday: the latest week is the day before.
      restoreClock = fixClock(new Date("2026-11-05T15:00:00Z"));
      const week = somaWeek(null, "2026-11-05");
      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;

      vi.resetModules();
      const sample = await import("$lib/free/samples/soma-coupon");

      expect(mocks.constructed).toEqual([SAMPLE_KEY]);
      expect(mocks.search).toHaveBeenCalledTimes(2);
      const expected = somaTransactionRequests(week);
      for (let i = 0; i < 2; i++) {
        const [asOf, filter, maxResults] = mocks.search.mock.calls[i] as [
          LocalTimestampProto,
          PositionFilter,
          number
        ];
        expect(asOf.toObject()).toEqual(expected[i].getAsOf()!.toObject());
        expect(filter.toProto().toObject()).toEqual(
          expected[i].getSearchTransactionInput()!.toObject()
        );
        expect(maxResults).toBe(SOMA_TRANSACTIONS_LIMIT);
        expect(maxResults).toBe(expected[i].getLimit());
      }
      expect(Object.keys(sample.transactions)).toEqual(["bookYield"]);
    },
    RUN_TIMEOUT_MS
  );

  test("shows the filtered searches and prints each trade's type and face", () => {
    const source = readFileSync(TS_SAMPLE, "utf8");
    const missing = [
      "FieldProto.TRANSACTION_TYPE",
      "TransactionTypeProto",
      "FieldProto.PRODUCT_TYPE",
      "PositionFilterOperator.NOT_EQUALS",
      SOMA_BOOK_YIELD_EXCLUDED_TYPE,
      "getTransactionType",
      "getQuantity",
    ].filter((value) => !source.includes(value));
    expect(missing).toEqual([]);
    expect(source).not.toContain("billInvestmentYield");
  });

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
    const dir = mkdtempSync(path.join(cache, "us507-soma-coupon-"));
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
      `end_of_day(week, "${BUSINESS_ZONE}")`,
      '"FINTEKKERS_API_KEY"',
      "QueryTransactionRequestProto",
      "TransactionService",
      "search_with_security_and_portfolio",
      "PositionFilterOperator.LESS_THAN_OR_EQUALS",
      "PositionFilterOperator.NOT_EQUALS",
      "FieldProto.PORTFOLIO_NAME",
      "FieldProto.TRADE_DATE",
      "FieldProto.TRANSACTION_TYPE",
      "FieldProto.PRODUCT_TYPE",
      "TransactionTypeProto.BUY",
      "TransactionTypeProto.SELL",
      SOMA_BOOK_YIELD_EXCLUDED_TYPE,
      `limit=${SOMA_TRANSACTIONS_LIMIT}`,
      // PositionFilter refuses TRANSACTION_TYPE, so the sample appends it
      // to the proto directly.
      "FieldMapEntry",
      "proto.filters.append",
      "transaction_type",
      "t.quantity",
    ].filter((value) => !source.includes(value));
    expect(missing).toEqual([]);
    expect(source).not.toContain("bill_investment_yield");
    expect(source).not.toContain("import math");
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
