/**
 * US-444: /free/soma-pnl's server load (src/lib/server/free-soma-pnl.ts)
 * with searchPositions mocked.
 *
 * - Metric 2: exactly 17 searches, one per date (31 December 2010 to 2025
 *   and the latest week, from a fixed clock), each asking for the four
 *   parts, MARKET_VALUE and ACCRUED_INTEREST in /free/soma's position type
 *   and view, with PRODUCT_TYPE NOT_EQUALS MORTGAGE_BACKED.
 * - Rows: an unset or absent measure is null, a true 0 stays 0, and each
 *   warning keeps its ErrorCode and measure names.
 * - Failures: a failed search makes its date alone `ok: false`; no key
 *   makes every date `ok: false` with no call.
 * - Cache: a load with a failed date is not cached, so the next view
 *   searches again; a full load is served from the cache.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ searchPositions: vi.fn() }));
vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import util_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import decimal_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/decimal_value_pb.js";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { toDecimalProto } from "$lib/decimal";
import { somaWeek } from "$lib/free/soma";
import {
  cachedSomaPnl,
  loadFreeSomaPnl,
  resetSomaPnlCache,
  somaPnlRowOf,
} from "$lib/server/free-soma-pnl";
import { SOMA_POSITION_TYPE, SOMA_VIEW } from "$lib/server/requests/soma";
import { somaPnlRequest } from "$lib/server/requests/somaPnl";
import { captureRequests, plainRequest } from "./helpers/captureRequests";
import { dateIn } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionProto } = position_pkg;
const { FieldMapEntry, MeasureMapEntry, PositionFilterOperator } = util_pkg;
const { ErrorCode, WarningProto } = error_pkg;
const { DecimalValueProto } = decimal_pkg;

const KEY = "sentinel-homepage-key-444";
// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-12-17T15:00:00Z");
const LATEST = somaWeek(null, "2026-12-17");

const YEAR_ENDS = Array.from({ length: 16 }, (_, i) => `${2010 + i}-12-31`);

/** A Treasury position, a note unless `productType` says otherwise, with
 * the given measures ("" is an unset decimal; a measure left out is
 * absent). */
function position(
  measures: Partial<Record<keyof typeof MeasureProto, string>>,
  warnings: [number, number][] = [],
  productType = "TREASURY_NOTE"
): Position {
  const proto = new PositionProto();
  proto.addFields(
    new FieldMapEntry()
      .setField(FieldProto.PRODUCT_TYPE)
      .setStringValue(productType)
  );
  for (const [name, value] of Object.entries(measures)) {
    proto.addMeasures(
      new MeasureMapEntry()
        .setMeasure(MeasureProto[name as keyof typeof MeasureProto])
        .setMeasureDecimalValue(
          value === "" ? new DecimalValueProto() : toDecimalProto(value!)
        )
    );
  }
  for (const [code, measure] of warnings) {
    proto.addWarnings(new WarningProto().setCode(code).setMeasure(measure));
  }
  return new Position(proto);
}

/** The ISO date a captured request values positions at, read in its own
 * zone (LM-707). */
function asOfOf(request: QueryPositionRequestProto): string {
  return dateIn(request.getAsOf()!);
}

beforeEach(() => {
  mocks.searchPositions.mockReset();
  resetSomaPnlCache();
});

afterEach(() => resetSomaPnlCache());

describe("the 17 searches (metric 2)", () => {
  test("one per date: 31 Dec 2010 to 2025 and the latest week", async () => {
    expect(LATEST).toBe("2026-12-16");
    const protos: QueryPositionRequestProto[] = [];
    const calls = captureRequests(
      mocks.searchPositions,
      (request: QueryPositionRequestProto) => {
        protos.push(request);
        return [];
      }
    );

    const data = await loadFreeSomaPnl(KEY, NOW);

    expect(calls).toHaveLength(17);
    expect(calls.every((c) => c.apiKey === KEY)).toBe(true);
    const dates = protos.map(asOfOf);
    expect(dates).toEqual([...YEAR_ENDS, LATEST]);
    expect(new Set(dates).size).toBe(17);
    expect(data.latestWeek).toBe(LATEST);
    expect(data.dates.map((d) => d.asOf)).toEqual(dates);
    // Each is exactly the request module's search for its date.
    expect(calls.map((c) => c.request)).toEqual(
      dates.map((d) => plainRequest(somaPnlRequest(d)))
    );
  });

  test("each asks for the four parts, MARKET_VALUE and ACCRUED_INTEREST, by type, leaving out MBS", async () => {
    const protos: QueryPositionRequestProto[] = [];
    captureRequests(mocks.searchPositions, (r: QueryPositionRequestProto) => {
      protos.push(r);
      return [];
    });
    await loadFreeSomaPnl(KEY, NOW);

    for (const request of protos) {
      expect(request.getPositionType()).toBe(SOMA_POSITION_TYPE);
      expect(request.getPositionView()).toBe(SOMA_VIEW);
      expect(request.getFieldsList()).toEqual([FieldProto.PRODUCT_TYPE]);
      expect(request.getMeasuresList()).toEqual(
        expect.arrayContaining([
          MeasureProto.COUPON_INCOME,
          MeasureProto.MATURITY_PROFIT_LOSS,
          MeasureProto.REALIZED_PROFIT_LOSS,
          MeasureProto.PROFIT_LOSS,
          MeasureProto.MARKET_VALUE,
          MeasureProto.ACCRUED_INTEREST,
        ])
      );
      const filters = request.getFilterFields()!.getFiltersList();
      const type = filters.filter(
        (f) => f.getField() === FieldProto.PRODUCT_TYPE
      );
      expect(
        type.map((f) => [f.getOperator(), f.getStringValue(), f.getEnumValue()])
      ).toEqual([[PositionFilterOperator.NOT_EQUALS, "MORTGAGE_BACKED", 0]]);
      // /free/soma's portfolio and trade-date filters, unchanged.
      expect(filters.map((f) => f.getField())).toEqual([
        FieldProto.PORTFOLIO_NAME,
        FieldProto.TRADE_DATE,
        FieldProto.PRODUCT_TYPE,
      ]);
    }
  });
});

describe("a position as a row", () => {
  test("a true 0 stays 0; an unset or absent measure is null; warnings keep their names", () => {
    const row = somaPnlRowOf(
      position(
        {
          COUPON_INCOME: "",
          MATURITY_PROFIT_LOSS: "0",
          REALIZED_PROFIT_LOSS: "-2.50",
          PROFIT_LOSS: "1234.56",
          DIRECTED_QUANTITY: "1000000",
        },
        [
          [ErrorCode.LOT_INCOMPLETE, MeasureProto.COUPON_INCOME],
          [ErrorCode.STALE_PRICE, 0],
        ]
      )
    );
    expect(row).toEqual({
      productType: "TREASURY_NOTE",
      measures: {
        COUPON_INCOME: null,
        MATURITY_PROFIT_LOSS: 0,
        REALIZED_PROFIT_LOSS: -2.5,
        PROFIT_LOSS: 1234.56,
        MARKET_VALUE: null,
        ACCRUED_INTEREST: null,
        DIRECTED_QUANTITY: 1000000,
      },
      warnings: [
        { code: "LOT_INCOMPLETE", measure: "COUPON_INCOME" },
        { code: "STALE_PRICE", measure: "" },
      ],
    });
  });

  test('US-457: a closed bills position\'s "0" measures stay 0, never null', () => {
    const row = somaPnlRowOf(
      position(
        {
          DIRECTED_QUANTITY: "0",
          MARKET_VALUE: "0",
          ACCRUED_INTEREST: "0",
          PROFIT_LOSS: "0",
        },
        [],
        "TBILL"
      )
    );
    expect(row.productType).toBe("TBILL");
    expect(row.measures).toMatchObject({
      DIRECTED_QUANTITY: 0,
      MARKET_VALUE: 0,
      ACCRUED_INTEREST: 0,
      PROFIT_LOSS: 0,
    });
  });
});

describe("failures", () => {
  test("a failed search makes its date alone not ok", async () => {
    captureRequests(mocks.searchPositions, (r: QueryPositionRequestProto) => {
      if (asOfOf(r) === "2014-12-31") throw new Error("UNAVAILABLE");
      return [position({ DIRECTED_QUANTITY: "1" })];
    });
    const data = await loadFreeSomaPnl(KEY, NOW);
    expect(data.dates.filter((d) => !d.ok).map((d) => d.asOf)).toEqual([
      "2014-12-31",
    ]);
    expect(data.dates.filter((d) => d.ok)).toHaveLength(16);
  });

  test("no key: every date not ok and no call made", async () => {
    const data = await loadFreeSomaPnl(undefined, NOW);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(data.dates).toHaveLength(17);
    expect(data.dates.every((d) => !d.ok)).toBe(true);
  });
});

describe("the week's cache", () => {
  test("a load with a failed date is not cached: the next view searches again", async () => {
    let fail = true;
    const calls = captureRequests(
      mocks.searchPositions,
      (r: QueryPositionRequestProto) => {
        if (fail && asOfOf(r) === "2014-12-31") throw new Error("UNAVAILABLE");
        return [];
      }
    );

    const first = await cachedSomaPnl(KEY, NOW);
    expect(first.dates.find((d) => d.asOf === "2014-12-31")?.ok).toBe(false);
    expect(calls).toHaveLength(17);

    fail = false;
    const second = await cachedSomaPnl(KEY, NOW);
    expect(calls).toHaveLength(34);
    expect(second.dates.every((d) => d.ok)).toBe(true);

    // Now held: the next view makes no search.
    const third = await cachedSomaPnl(KEY, NOW);
    expect(calls).toHaveLength(34);
    expect(third).toBe(second);
  });
});
