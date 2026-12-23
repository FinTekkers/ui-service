/**
 * US-347: closes.ts reads every stored close, not just the price service's
 * default 1,000. The fake Search in helpers/fakePriceSearch.ts mirrors
 * price-service-rust's grpc.rs and fails every call whose limit is unset
 * (the service's silent 1,000-row default), 0 or over 10,000.
 */
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  BROKER: { url: "broker.sentinel:8085", credentials: { broker: true } },
  FetchSecurity: vi.fn(),
  PriceClient: vi.fn(),
  getServiceConnection: vi.fn(),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock("$lib/security", () => ({ FetchSecurity: mocks.FetchSecurity }));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  () => ({ PriceClient: mocks.PriceClient })
);

import type { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { QueryPriceRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js";
import { PositionFilterProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_filter_pb.js";
import {
  MAX_SEARCH_RESULTS,
  readAllPrices,
  type PriceSearch,
} from "$lib/server/closes";
import {
  DAY_S,
  dailyRows,
  fakeSearch,
  row,
  warning,
  type Row,
} from "./helpers/fakePriceSearch";

const NOW = new Date("2026-11-25T15:00:00Z");

/** 8,500 closes from 1993-01-29 to Nov 2026, as SPY holds after MDI-162. */
function spyRows(): Row[] {
  const span = (Date.parse("2026-11-24") - Date.parse("1993-01-29")) / 1000;
  return dailyRows("1993-01-29", 8_500, span / DAY_S / 8_500);
}

function sortedSeconds(protos: PriceProto[]): number[] {
  return protos
    .map((p) => p.getAsOf()!.getTimestamp()!.getSeconds())
    .sort((a, b) => a - b);
}

function expectExactly(protos: PriceProto[], rows: Row[]) {
  const got = sortedSeconds(protos);
  expect(new Set(got).size, "no duplicates").toBe(got.length);
  expect(got).toEqual(rows.map((r) => r.seconds).sort((a, b) => a - b));
}

const FILTER = new PositionFilterProto();

/** Each request's date_range as [start, end] seconds, or null when unset. */
function recordRanges(search: PriceSearch) {
  const ranges: ([number, number] | null)[] = [];
  const recorded: PriceSearch = (request) => {
    const range = request.getDateRange();
    ranges.push(
      range
        ? [
            range.getStart()!.getTimestamp()!.getSeconds(),
            range.getEnd()!.getTimestamp()!.getSeconds(),
          ]
        : null
    );
    return search(request);
  };
  return { ranges, search: recorded };
}

describe("readAllPrices", () => {
  test("the fake refuses a request with no limit, 0 or over 10,000", async () => {
    const fake = fakeSearch(spyRows());
    for (const limit of [undefined, 0, MAX_SEARCH_RESULTS + 1]) {
      const request = new QueryPriceRequestProto();
      if (limit !== undefined) request.setLimit(limit);
      await expect(fake.search(request), `limit ${limit}`).rejects.toThrow(
        /request limit/
      );
    }
  });

  test("8,500 closes at 1,000 rows a request: windows split, every close once", async () => {
    const rows = spyRows();
    const fake = fakeSearch(rows);

    const prices = await readAllPrices(fake.search, FILTER, NOW, 1_000);

    expectExactly(prices, rows);
    expect(fake.calls.length).toBeGreaterThan(9);
    expect(fake.calls.every((c) => c.limit === 1_000)).toBe(true);
  });

  test("exactly maxRows closes: the full first batch keeps reading, then stops", async () => {
    const rows = dailyRows("2023-01-03", 1_000);
    const fake = fakeSearch(rows);

    const prices = await readAllPrices(fake.search, FILTER, NOW, 1_000);

    expectExactly(prices, rows);
    expect(fake.calls.length).toBeGreaterThan(1);
  });

  test("27,800 closes from 1950: none before 1993 is lost", async () => {
    const rows = dailyRows("1950-01-03", 27_800);
    const fake = fakeSearch(rows);

    const prices = await readAllPrices(fake.search, FILTER, NOW);

    expectExactly(prices, rows);
    const first = new Date(sortedSeconds(prices)[0] * 1000);
    expect(first.toISOString().slice(0, 10)).toBe("1950-01-03");
    expect(fake.calls.length).toBeGreaterThan(1);
  });

  test("a warning on a later request rejects; gathered rows are not returned", async () => {
    const fake = fakeSearch(dailyRows("1950-01-03", 27_800), {
      summaryOnCall: {
        call: 3,
        summary: warning("Results limited to 1000 records"),
      },
    });
    let prices: unknown = "not returned";
    await expect(
      readAllPrices(fake.search, FILTER, NOW, 1_000).then((p) => (prices = p))
    ).rejects.toThrow(/Results limited to 1000 records/);
    expect(prices, "no partial rows").toBe("not returned");
    expect(fake.calls).toHaveLength(3);
  });

  test("oldest-first server order: still every close once", async () => {
    const rows = spyRows();
    const fake = fakeSearch(rows, { oldestFirst: true });

    expectExactly(await readAllPrices(fake.search, FILTER, NOW, 1_000), rows);
  });

  test("US-373: no floor sends no date_range on the open read, as before", async () => {
    const rows = dailyRows("2023-01-03", 1_000);
    const fake = fakeSearch(rows);
    const recorded = recordRanges(fake.search);

    expectExactly(
      await readAllPrices(recorded.search, FILTER, NOW, 1_000),
      rows
    );
    expect(recorded.ranges[0]).toBeNull();
    // Each window that follows a full open read is [upper − span, upper].
    expect(recorded.ranges.filter((r) => r === null).length).toBeGreaterThan(1);
  });

  test("US-373: a floor inside a full batch still ends, with nothing before it", async () => {
    const rows = dailyRows("2010-01-04", 6_000);
    const floor = new Date("2016-12-06T00:00:00Z");
    const floorS = floor.getTime() / 1000;
    const fake = fakeSearch(rows);
    const recorded = recordRanges(fake.search);

    const prices = await readAllPrices(
      recorded.search,
      FILTER,
      NOW,
      1_000,
      floor
    );

    expectExactly(
      prices,
      rows.filter((r) => r.seconds >= floorS)
    );
    expect(recorded.ranges.length).toBeGreaterThan(1);
    expect(recorded.ranges.length).toBeLessThan(100);
    for (const r of recorded.ranges) {
      expect(r, "every request has a date_range").not.toBeNull();
      expect(r![0]).toBeGreaterThanOrEqual(floorS);
    }
  });

  test("US-458: priceKinds sets price_kinds on every request", async () => {
    const rows = dailyRows("2010-01-04", 2_500);
    const fake = fakeSearch(rows);
    const kinds: number[][] = [];
    const recorded: PriceSearch = (request) => {
      kinds.push(request.getPriceKindsList());
      return fake.search(request);
    };

    await readAllPrices(recorded, FILTER, NOW, 1_000, undefined, [3]);

    expect(kinds.length).toBeGreaterThan(1);
    for (const k of kinds) expect(k).toEqual([3]);
  });

  test("US-458: no priceKinds, or an empty list, sends byte-identical requests as before", async () => {
    const rows = dailyRows("2010-01-04", 2_500);
    const floor = new Date("2012-01-02T00:00:00Z");
    const bytes = async (...extra: [Date?, number[]?]) => {
      const sent: string[] = [];
      const fake = fakeSearch(rows);
      await readAllPrices(
        (request) => {
          sent.push(Buffer.from(request.serializeBinary()).toString("hex"));
          expect(request.getPriceKindsList()).toEqual([]);
          return fake.search(request);
        },
        FILTER,
        NOW,
        1_000,
        ...extra
      );
      return sent;
    };
    expect(await bytes(undefined, [])).toEqual(await bytes());
    expect(await bytes(floor, [])).toEqual(await bytes(floor));
  });

  test("more rows on one timestamp than a request can hold rejects", async () => {
    const at = Date.parse("2026-11-24T20:00:00Z") / 1000;
    const rows = Array.from({ length: 30 }, (_, i) => row(at, "1", i + 1));
    await expect(
      readAllPrices(fakeSearch(rows).search, FILTER, NOW, 10)
    ).rejects.toThrow(/too dense/);
  });
});
