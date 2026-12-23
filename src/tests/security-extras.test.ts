/**
 * US-418: securityExtras ($lib/server/security-extras), the security
 * page's extra sections. Corporate actions only for equities and ETFs
 * (metric 4); price history from the existing getPriceSeries path only
 * when the series has points (metric 5); a failed read is "unavailable",
 * never empty or absent (guardrail 4). Both reads key on the hyphenated
 * uuidStr, never uuidHex.
 *
 * US-453: the dividends' shares held come from one Position/Search through
 * the injected searchPositions, filtered on SECURITY_ID (the security's
 * UUID, never its ticker), equities and ETFs only.
 */
import { describe, expect, test, vi } from "vitest";
import grpc from "@grpc/grpc-js";
import { QueryCorporateActionsResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_response_pb.js";
import type { QueryCorporateActionsRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_request_pb.js";
import { PriceSeriesResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_response_pb.js";
import type { PriceSeriesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/price_series_request_pb.js";
import price_series_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { MeasureMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { unpack } from "@fintekkers/ledger-models/node/wrappers/models/utils/serialization.util";
import { toDecimalProto } from "$lib/decimal";
import {
  securityExtras,
  type SecurityExtrasDeps,
} from "$lib/server/security-extras";
import { FULL_HISTORY_START } from "$lib/server/price-series";

const { PriceSeriesBasisProto, PriceSeriesProto, PriceSeriesPointProto } =
  price_series_pkg;
const { MeasureProto } = measure_pkg;
const { FieldProto } = field_pkg;

/** A shares-held row: DIRECTED_QUANTITY only. */
const sharesRow = (quantity: string) =>
  new Position(
    new PositionProto().setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(toDecimalProto(quantity)),
    ])
  );

const KEY = "sentinel-extras-key";
const UUID_STR = "41800000-0000-4000-8000-000000000418";
const AAPL = {
  uuidStr: UUID_STR,
  // The serialized UUIDProto bytes: never what a request is keyed on.
  uuidHex: "0a10418000000000400080000000000418",
  productType: "COMMON_STOCK",
  identifier: "AAPL",
};
const BOND = { ...AAPL, productType: "TREASURY_NOTE", identifier: "91282CJL6" };

const point = (iso: string, value: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new PriceSeriesPointProto()
    .setDate(new LocalDateProto().setYear(y).setMonth(m).setDay(d))
    .setValue(toDecimalProto(value));
};

function series(price: ReturnType<typeof point>[]) {
  return new PriceSeriesResponseProto().setSeriesList(
    [
      PriceSeriesBasisProto.PRICE_RETURN,
      PriceSeriesBasisProto.TOTAL_RETURN,
    ].map((basis) =>
      new PriceSeriesProto().setBasis(basis).setPointsList(price)
    )
  );
}

const grpcError = (code: number) =>
  Object.assign(new Error(`grpc ${code}`), { code, details: `code ${code}` });

// Plain functions, not vi.fn() rejections: Vitest 0.34 reports a spy's
// rejection as a failure even when the code under test catches it.
function deps(
  opts: {
    corporateActions?: () => Promise<QueryCorporateActionsResponseProto>;
    priceSeries?: () => Promise<PriceSeriesResponseProto>;
    shares?: () => Promise<Position[]>;
  } = {}
) {
  const caRequests: QueryCorporateActionsRequestProto[] = [];
  const priceRequests: PriceSeriesRequestProto[] = [];
  const sharesCalls: { request: any; apiKey?: string }[] = [];
  const d: SecurityExtrasDeps = {
    searchCorporateActions: (request) => {
      caRequests.push(request);
      return (
        opts.corporateActions ??
        (async () => new QueryCorporateActionsResponseProto())
      )();
    },
    getPriceSeries: (request) => {
      priceRequests.push(request);
      return (
        opts.priceSeries ?? (async () => series([point("2026-12-18", "1")]))
      )();
    },
    searchPositions: (request, apiKey) => {
      sharesCalls.push({ request, apiKey });
      return (opts.shares ?? (async () => [sharesRow("1000")]))();
    },
  };
  return { deps: d, caRequests, priceRequests, sharesCalls };
}

describe("securityExtras: which sections (metric 4)", () => {
  test("a TREASURY_NOTE has no corporateActions key and never calls SearchCorporateActions", async () => {
    const { deps: d, caRequests } = deps();
    const extras = await securityExtras(BOND, KEY, d);
    expect(extras).not.toHaveProperty("corporateActions");
    expect(caRequests).toHaveLength(0);
  });

  test.each(["COMMON_STOCK", "PREFERRED_STOCK", "ADR", "ETF"])(
    "%s calls SearchCorporateActions",
    async (productType) => {
      const { deps: d, caRequests } = deps();
      const extras = await securityExtras({ ...AAPL, productType }, KEY, d);
      expect(caRequests).toHaveLength(1);
      expect(extras.corporateActions?.status).toBe("ok");
    }
  );

  test("no uuidStr or no key makes no calls and shows no sections", async () => {
    const { deps: d, caRequests, priceRequests } = deps();
    expect(
      await securityExtras({ ...AAPL, uuidStr: undefined }, KEY, d)
    ).toEqual({});
    expect(await securityExtras(AAPL, undefined, d)).toEqual({});
    expect(caRequests).toHaveLength(0);
    expect(priceRequests).toHaveLength(0);
  });
});

describe("securityExtras: the ID sent", () => {
  test("both requests carry the hyphenated uuidStr, never uuidHex", async () => {
    const { deps: d, caRequests, priceRequests } = deps();
    await securityExtras(AAPL, KEY, d);
    expect(
      UUID.fromUUIDProto(caRequests[0].getSecurityIdsList()[0])?.toString()
    ).toBe(UUID_STR);
    expect(
      UUID.fromUUIDProto(priceRequests[0].getSecurityId()!)?.toString()
    ).toBe(UUID_STR);
    // The whole history: from FULL_HISTORY_START.
    const start = priceRequests[0].getStartDate()!;
    expect([start.getYear(), start.getMonth(), start.getDay()].join("-")).toBe(
      FULL_HISTORY_START.replace(/-0/g, "-")
    );
  });
});

describe("securityExtras: price history (metric 5)", () => {
  test("a series with points gives the section, oldest first", async () => {
    const { deps: d } = deps({
      priceSeries: async () =>
        series([point("2026-12-18", "254.5"), point("2026-12-17", "253.1")]),
    });
    const extras = await securityExtras(BOND, KEY, d);
    expect(extras.priceHistory).toEqual({
      status: "ok",
      data: [
        { date: "2026-12-17", close: 253.1 },
        { date: "2026-12-18", close: 254.5 },
      ],
    });
  });

  test("an empty series gives no section", async () => {
    const { deps: d } = deps({ priceSeries: async () => series([]) });
    expect(await securityExtras(BOND, KEY, d)).toEqual({});
  });

  test("NOT_FOUND (no stored closes) gives no section, not unavailable", async () => {
    const { deps: d } = deps({
      priceSeries: async () => {
        throw grpcError(grpc.status.NOT_FOUND);
      },
    });
    expect(await securityExtras(BOND, KEY, d)).toEqual({});
  });

  test("an OK response with no series at all gives no section", async () => {
    const { deps: d } = deps({
      priceSeries: async () => new PriceSeriesResponseProto(),
    });
    expect(await securityExtras(BOND, KEY, d)).toEqual({});
  });
});

describe("securityExtras: errors are never empty (guardrail 4)", () => {
  test("a rejected SearchCorporateActions is unavailable, not an empty list", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps({
      corporateActions: async () => {
        throw grpcError(grpc.status.UNAVAILABLE);
      },
    });
    const extras = await securityExtras(AAPL, KEY, d);
    expect(extras.corporateActions).toEqual({ status: "unavailable" });
    // The other section still loads.
    expect(extras.priceHistory?.status).toBe("ok");
  });

  test("a GetPriceSeries error other than NOT_FOUND is unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps({
      priceSeries: async () => {
        throw grpcError(grpc.status.INTERNAL);
      },
    });
    const extras = await securityExtras(AAPL, KEY, d);
    expect(extras.priceHistory).toEqual({ status: "unavailable" });
    expect(extras.corporateActions?.status).toBe("ok");
  });
});

describe("securityExtras: shares held for the tax split (US-453)", () => {
  test("one Position/Search through searchPositions, by SECURITY_ID", async () => {
    const { deps: d, sharesCalls } = deps();
    const extras = await securityExtras(AAPL, KEY, d);
    expect(sharesCalls).toHaveLength(1);
    expect(sharesCalls[0].apiKey).toBe(KEY);
    const request = sharesCalls[0].request;
    expect(request.getMeasuresList()).toEqual([MeasureProto.DIRECTED_QUANTITY]);
    const filters = request.getFilterFields().getFiltersList();
    expect(filters.map((f: any) => f.getField())).toEqual([
      FieldProto.SECURITY_ID,
    ]);
    expect(unpack(filters[0].getFieldValuePacked()).toString()).toBe(UUID_STR);
    expect(extras.corporateActions).toEqual({
      status: "ok",
      data: { dividends: [], splits: [], sharesHeld: "1000" },
    });
  });

  test("a bond makes no shares call", async () => {
    const { deps: d, sharesCalls } = deps();
    await securityExtras(BOND, KEY, d);
    expect(sharesCalls).toHaveLength(0);
  });

  test("a failed or ambiguous shares read leaves sharesHeld null, the section ok", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failed = deps({
      shares: async () => {
        throw grpcError(grpc.status.UNAVAILABLE);
      },
    });
    const two = deps({
      shares: async () => [sharesRow("1000"), sharesRow("1000")],
    });
    for (const { deps: d } of [failed, two]) {
      const extras = await securityExtras(AAPL, KEY, d);
      expect(extras.corporateActions).toEqual({
        status: "ok",
        data: { dividends: [], splits: [], sharesHeld: null },
      });
    }
  });
});
