/**
 * US-396 guardrail 2: the shared GetPriceSeries reader
 * ($lib/server/price-series). It asks for PRICE_RETURN and TOTAL_RETURN
 * in one call through the broker, passes each value through as
 * Valuation.RunPriceSeries computed it (sorted, never adjusted here),
 * throws PriceSeriesError on a response that breaks its contract, and
 * gives empty series for an unknown ticker. Plus the per-request memo the
 * /free/sigma-moves route shares between its two panels.
 */
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  BROKER: { url: "broker.sentinel:8085", credentials: { broker: true } },
  FetchSecurity: vi.fn(),
  SecurityClient: vi.fn(),
  getServiceConnection: vi.fn(),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock("$lib/security", () => ({ FetchSecurity: mocks.FetchSecurity }));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({ SecurityClient: mocks.SecurityClient })
);

import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import object_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/object_type_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { toDecimalProto } from "$lib/decimal";
import {
  FULL_HISTORY_START,
  PriceSeriesError,
  fetchCloseSeries,
  fetchPriceSeries,
  parseCloseView,
  getPriceSeries,
  memoPriceSeries,
  type GetPriceSeries,
} from "$lib/server/price-series";
import type { ByBasis } from "$lib/free/basis";
import type { Close } from "$lib/free/techVsSp500";

const { PriceSeriesBasisProto, PriceSeriesProto, PriceSeriesPointProto } =
  price_series_pkg;
const { ObjectTypeProto } = object_type_pkg;

const KEY = "sentinel-price-series-key";
const SPY_ID = "0a10c0ff-ee00-4000-8000-000000000005";
const RANGE = { start: "2016-12-01", end: "2026-12-18" };

const point = (date: string, value: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(value));
};

/** A response with one series per [basis, points]. */
function response(
  ...series: [number, ReturnType<typeof point>[]][]
): PriceSeriesResponseProto {
  const out = new PriceSeriesResponseProto();
  for (const [basis, points] of series) {
    out.addSeries(new PriceSeriesProto().setBasis(basis).setPointsList(points));
  }
  return out;
}

// RunPriceSeries' output, out of date order, with a dividend in the total.
const PRICE = [
  point("2026-12-18", "727.390015"),
  point("2026-12-16", "720.5"),
  point("2026-12-17", "724.125"),
];
const TOTAL = [
  point("2026-12-17", "1327.9277889173622"),
  point("2026-12-16", "1321.1"),
  point("2026-12-18", "1333.9277889173622"),
];
const BOTH = response(
  [PriceSeriesBasisProto.PRICE_RETURN, PRICE],
  [PriceSeriesBasisProto.TOTAL_RETURN, TOTAL]
);

const idOf = vi.fn(async (ticker: string) =>
  ticker === "SPY" ? SPY_ID : null
);

describe("fetchPriceSeries (guardrail 2)", () => {
  test("one call asks for PRICE_RETURN and TOTAL_RETURN of the security over the range", async () => {
    const call = vi.fn<Parameters<GetPriceSeries>, ReturnType<GetPriceSeries>>(
      async () => BOTH
    );
    await fetchPriceSeries("SPY", KEY, RANGE, call, idOf);
    expect(call).toHaveBeenCalledTimes(1);
    const [request, key] = call.mock.calls[0] as [
      PriceSeriesRequestProto,
      string
    ];
    expect(key).toBe(KEY);
    expect(request.getObjectType()).toBe(
      ObjectTypeProto.OBJECT_TYPE_PRICE_SERIES_REQUEST
    );
    expect(UUID.fromUUIDProto(request.getSecurityId()!)?.toString()).toBe(
      SPY_ID
    );
    const iso = (d: LocalDateProto | undefined) =>
      [d?.getYear(), d?.getMonth(), d?.getDay()].join("-");
    expect(iso(request.getStartDate())).toBe("2016-12-1");
    expect(iso(request.getEndDate())).toBe("2026-12-18");
    // Price is the split-adjusted series, never RAW.
    expect(request.getBasesList()).toEqual([
      PriceSeriesBasisProto.PRICE_RETURN,
      PriceSeriesBasisProto.TOTAL_RETURN,
    ]);
  });

  test("each basis's values pass through unchanged, oldest first", async () => {
    const series = await fetchPriceSeries(
      "SPY",
      KEY,
      RANGE,
      async () => BOTH,
      idOf
    );
    expect(series).toEqual({
      price: [
        { date: "2026-12-16", close: 720.5 },
        { date: "2026-12-17", close: 724.125 },
        { date: "2026-12-18", close: 727.390015 },
      ],
      total: [
        { date: "2026-12-16", close: 1321.1 },
        { date: "2026-12-17", close: 1327.9277889173622 },
        { date: "2026-12-18", close: 1333.9277889173622 },
      ],
    });
  });

  test("no range: the whole history, FULL_HISTORY_START to today", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    try {
      const call = vi.fn(async () => BOTH);
      await fetchPriceSeries("SPY", KEY, undefined, call, idOf);
      const request = (
        call.mock.calls[0] as unknown[]
      )[0] as PriceSeriesRequestProto;
      const d = request.getStartDate()!;
      expect(
        `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(
          d.getDay()
        ).padStart(2, "0")}`
      ).toBe(FULL_HISTORY_START);
      expect(request.getEndDate()?.getDay()).toBe(21);
    } finally {
      vi.useRealTimers();
    }
  });

  test("an unknown ticker gives empty series and makes no call", async () => {
    const call = vi.fn(async () => BOTH);
    expect(await fetchPriceSeries("NOPE", KEY, RANGE, call, idOf)).toEqual({
      price: [],
      total: [],
    });
    expect(call).not.toHaveBeenCalled();
  });

  test("a requested basis missing from the response throws PriceSeriesError", async () => {
    const onlyPrice = response([PriceSeriesBasisProto.PRICE_RETURN, PRICE]);
    await expect(
      fetchPriceSeries("SPY", KEY, RANGE, async () => onlyPrice, idOf)
    ).rejects.toThrow(PriceSeriesError);
    await expect(
      fetchPriceSeries("SPY", KEY, RANGE, async () => onlyPrice, idOf)
    ).rejects.toThrow("GetPriceSeries returned no total series for SPY");
  });

  test("RAW is never read as price", async () => {
    const raw = response(
      [PriceSeriesBasisProto.RAW, PRICE],
      [PriceSeriesBasisProto.TOTAL_RETURN, TOTAL]
    );
    await expect(
      fetchPriceSeries("SPY", KEY, RANGE, async () => raw, idOf)
    ).rejects.toThrow("GetPriceSeries returned no price series for SPY");
  });

  test("a point with no value throws PriceSeriesError", async () => {
    const bad = response(
      [
        PriceSeriesBasisProto.PRICE_RETURN,
        [...PRICE, new PriceSeriesPointProto()],
      ],
      [PriceSeriesBasisProto.TOTAL_RETURN, TOTAL]
    );
    await expect(
      fetchPriceSeries("SPY", KEY, RANGE, async () => bad, idOf)
    ).rejects.toThrow(PriceSeriesError);
  });

  test("a gRPC error propagates", async () => {
    await expect(
      fetchPriceSeries(
        "SPY",
        KEY,
        RANGE,
        async () => {
          throw new Error("5 NOT_FOUND: security");
        },
        idOf
      )
    ).rejects.toThrow("5 NOT_FOUND: security");
  });
});

describe("seriesOf, one close per date (US-450)", () => {
  test("two price points on one date throw PriceSeriesError", async () => {
    const twice = response(
      [
        PriceSeriesBasisProto.PRICE_RETURN,
        [...PRICE, point("2026-12-17", "723")],
      ],
      [PriceSeriesBasisProto.TOTAL_RETURN, TOTAL]
    );
    await expect(
      fetchPriceSeries("SPY", KEY, RANGE, async () => twice, idOf)
    ).rejects.toThrow(
      new PriceSeriesError(
        "GetPriceSeries returned two price points for SPY on 2026-12-17"
      )
    );
  });
});

describe("fetchCloseSeries (US-450)", () => {
  const AAPL_ID = "0a10c0ff-ee00-4000-8000-000000000001";
  // AAPL around its 4-for-1 split, ex-date 2020-08-31, out of date order.
  const ADJUSTED = [
    point("2020-08-31", "129.039993"),
    point("2020-08-28", "124.80750275"),
  ];
  const RAW = [
    point("2020-08-31", "129.039993"),
    point("2020-08-28", "499.230011"),
  ];

  test.each([
    ["split-adjusted", PriceSeriesBasisProto.PRICE_RETURN],
    ["as-traded", PriceSeriesBasisProto.RAW],
  ] as const)(
    "%s: one call for that basis only, over the range",
    async (view, basis) => {
      const call = vi.fn<
        Parameters<GetPriceSeries>,
        ReturnType<GetPriceSeries>
      >(async () => response([basis, ADJUSTED]));
      await fetchCloseSeries(AAPL_ID, view, KEY, RANGE, call);
      expect(call).toHaveBeenCalledTimes(1);
      const [request, key] = call.mock.calls[0];
      expect(key).toBe(KEY);
      expect(UUID.fromUUIDProto(request.getSecurityId()!)?.toString()).toBe(
        AAPL_ID
      );
      expect(request.getStartDate()?.getYear()).toBe(2016);
      expect(request.getBasesList()).toEqual([basis]);
    }
  );

  test("values pass through unchanged, oldest first: no split maths", async () => {
    const both = response(
      [PriceSeriesBasisProto.PRICE_RETURN, ADJUSTED],
      [PriceSeriesBasisProto.RAW, RAW]
    );
    expect(
      await fetchCloseSeries(
        AAPL_ID,
        "split-adjusted",
        KEY,
        RANGE,
        async () => both
      )
    ).toEqual([
      { date: "2020-08-28", close: 124.80750275 },
      { date: "2020-08-31", close: 129.039993 },
    ]);
    expect(
      await fetchCloseSeries(AAPL_ID, "as-traded", KEY, RANGE, async () => both)
    ).toEqual([
      { date: "2020-08-28", close: 499.230011 },
      { date: "2020-08-31", close: 129.039993 },
    ]);
  });

  test("no range: the whole history, FULL_HISTORY_START to today", async () => {
    const call = vi.fn<Parameters<GetPriceSeries>, ReturnType<GetPriceSeries>>(
      async () => response([PriceSeriesBasisProto.PRICE_RETURN, ADJUSTED])
    );
    await fetchCloseSeries(AAPL_ID, "split-adjusted", KEY, undefined, call);
    const start = call.mock.calls[0][0].getStartDate()!;
    expect(start.getYear()).toBe(Number(FULL_HISTORY_START.slice(0, 4)));
  });

  test("two points on one date throw PriceSeriesError", async () => {
    const twice = response([
      PriceSeriesBasisProto.PRICE_RETURN,
      [...ADJUSTED, point("2020-08-31", "129.04")],
    ]);
    await expect(
      fetchCloseSeries(AAPL_ID, "split-adjusted", KEY, RANGE, async () => twice)
    ).rejects.toThrow(
      new PriceSeriesError(
        `GetPriceSeries returned two split-adjusted points for ${AAPL_ID} on 2020-08-31`
      )
    );
  });

  test("the requested basis missing from the response throws PriceSeriesError", async () => {
    const onlyAdjusted = response([
      PriceSeriesBasisProto.PRICE_RETURN,
      ADJUSTED,
    ]);
    await expect(
      fetchCloseSeries(
        AAPL_ID,
        "as-traded",
        KEY,
        RANGE,
        async () => onlyAdjusted
      )
    ).rejects.toThrow(PriceSeriesError);
  });

  test("a gRPC error propagates", async () => {
    await expect(
      fetchCloseSeries(AAPL_ID, "split-adjusted", KEY, RANGE, async () => {
        throw new Error("14 UNAVAILABLE");
      })
    ).rejects.toThrow("14 UNAVAILABLE");
  });

  test.each([
    ["as-traded", "as-traded"],
    [null, "split-adjusted"],
    ["", "split-adjusted"],
    ["AS-TRADED", "split-adjusted"],
    ["junk", "split-adjusted"],
  ] as const)("parseCloseView(%j) is %s", (raw, view) => {
    expect(parseCloseView(raw)).toBe(view);
  });
});

describe("getPriceSeries", () => {
  test("calls Security.GetPriceSeries through the broker with the caller's key", async () => {
    const conn = {
      ...mocks.BROKER,
      interceptors: ["auth"],
      clientOptions: { "grpc.max_receive_message_length": 1 },
    };
    mocks.getServiceConnection.mockReturnValue(conn);
    const client = {
      getPriceSeries: vi.fn(
        (_r: unknown, cb: (e: unknown, r: unknown) => void) => cb(null, BOTH)
      ),
    };
    mocks.SecurityClient.mockImplementation(() => client);
    const request = {} as PriceSeriesRequestProto;
    expect(await getPriceSeries(request, KEY)).toBe(BOTH);
    expect(mocks.getServiceConnection).toHaveBeenCalledWith(KEY);
    expect(mocks.SecurityClient).toHaveBeenCalledWith(
      mocks.BROKER.url,
      mocks.BROKER.credentials,
      { interceptors: ["auth"], "grpc.max_receive_message_length": 1 }
    );
    expect(client.getPriceSeries.mock.calls[0][0]).toBe(request);
  });

  test("rejects with the call's error", async () => {
    mocks.getServiceConnection.mockReturnValue(mocks.BROKER);
    mocks.SecurityClient.mockImplementation(() => ({
      getPriceSeries: (_r: unknown, cb: (e: unknown) => void) =>
        cb(new Error("12 UNIMPLEMENTED")),
    }));
    await expect(
      getPriceSeries({} as PriceSeriesRequestProto, KEY)
    ).rejects.toThrow("12 UNIMPLEMENTED");
  });
});

describe("memoPriceSeries", () => {
  const rows: ByBasis<Close[]> = {
    price: [{ date: "2026-11-27", close: 1 }],
    total: [{ date: "2026-11-27", close: 2 }],
  };

  test("one underlying read per ticker and range; every caller shares it", async () => {
    const fetch = vi.fn(async () => rows);
    const memo = memoPriceSeries(fetch);
    const [a, b, c, d] = await Promise.all([
      memo("SPY", "k"),
      memo("SPY", "k"),
      memo("TQQQ", "k"),
      memo("SPY", "k", RANGE),
    ]);
    for (const r of [a, b, c, d]) expect(r).toBe(rows);
    expect(fetch.mock.calls).toEqual([
      ["SPY", "k", undefined],
      ["TQQQ", "k", undefined],
      ["SPY", "k", RANGE],
    ]);
  });

  test("a rejected read is shared too, never retried", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("broker down");
    });
    const memo = memoPriceSeries(fetch);
    const first = memo("SPY", "k");
    const second = memo("SPY", "k");
    await expect(first).rejects.toThrow("broker down");
    await expect(second).rejects.toThrow("broker down");
    expect(second).toBe(first);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
