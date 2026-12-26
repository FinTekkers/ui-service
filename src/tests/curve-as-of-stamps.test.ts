/**
 * US-488 metric 3: /data/curves and /data/treasury_curve for 24 Dec 2026
 * use the 24 Dec price whether it is stamped 2026-12-24T00:00:00Z or
 * 2026-12-24T21:00:00Z, now that the as-of they send is the end of 24 Dec
 * in New York (2026-12-25T04:59:59.999Z). Each case also stores a 25 Dec
 * row stamped 2026-12-25T00:00:00Z, inside that as-of, at another price:
 * the pages never use it. No filter is added here for it (hiding later
 * rows is price-service's rule, PSR-73); the curve loader reads prices as
 * of now and matches the picked date (US-413's priceOn), and that is what
 * this proves still holds.
 *
 * R7: with no ?asof= / ?date=, the latest-buildable scan's date is the
 * curve date, and with no date found (latest.date null) the page falls back
 * to today's UTC date. Either way the as-of sent is that date's New York
 * end of day.
 *
 * Only the index resolver, the security bodies, PriceClient.search and
 * ValuationClient.runCurve are stubbed: no live call.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  /** The price rows every constituent returns. */
  rows: [] as unknown[],
  /** The as-of each index-resolver call was given. */
  resolverAsOfs: [] as any[],
  /** The as-of each security-body call was given. */
  bodyAsOfs: [] as any[],
  curves: [] as any[],
  /** When set, findLatestBuildableDate answers with this instead. */
  latest: null as null | { date: null; bundle: null; scannedDays: number },
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));

vi.mock("$lib/indexLookthrough", async () => {
  const { securities } = await import("./fixtures/treasury-curve-constituents");
  return {
    TREASURY_CURVE_INDEX_UUID: "8a6dba91-832a-501c-8d78-dc887e3acb30",
    fetchIndexConstituentUuids: async (_index: string, asOf: unknown) => {
      mocks.resolverAsOfs.push(asOf);
      return securities().map((s) => s.getID().toString());
    },
    fetchSecuritiesByUuids: async (_uuids: string[], asOf: unknown) => {
      mocks.bodyAsOfs.push(asOf);
      return securities();
    },
  };
});

vi.mock("$lib/treasuryCurveData", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("$lib/treasuryCurveData")
  >();
  return {
    ...actual,
    findLatestBuildableDate: (
      ...args: Parameters<typeof actual.findLatestBuildableDate>
    ) =>
      mocks.latest
        ? Promise.resolve(mocks.latest)
        : actual.findLatestBuildableDate(...args),
  };
});

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    return {
      PriceClient: function () {
        return {
          search: () => {
            const stream = new EventEmitter();
            setTimeout(() => {
              stream.emit("data", { getPriceResponseList: () => mocks.rows });
              stream.emit("end");
            }, 0);
            return stream;
          },
        };
      },
    };
  }
);

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: function () {
      return {
        runCurve: (request: unknown, callback: Function) => {
          mocks.curves.push(request);
          callback(null, {
            getCurveResultsList: () => [],
            getSummary: () => undefined,
          });
        },
      };
    },
  })
);

import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { CONSTITUENTS } from "./fixtures/treasury-curve-constituents";
import { load as treasuryCurveLoad } from "../routes/(authenticated)/data/treasury_curve/+page.server";
import { load as curvesLoad } from "../routes/(authenticated)/data/curves/+page.server";
import { nyEndOfDay, stampOf } from "./helpers/nyEndOfDay";

const DATE = "2026-12-24";
const PRICE_24 = "99.24";
const PRICE_25 = "99.25";
const locals = { user: { apiKey: "key-488" } } as any;

/** A stored price, stamped at `instant` (labelled New York, as stored). */
function row(instant: string, price: string): PriceProto {
  return new PriceProto()
    .setAsOf(
      new LocalTimestampProto()
        .setTimestamp(new Timestamp().setSeconds(Date.parse(instant) / 1000))
        .setTimeZone("America/New_York")
    )
    .setPrice(toDecimalProto(price));
}

function treasuryCurve(search = "") {
  return treasuryCurveLoad({
    url: new URL(`https://example.test/data/treasury_curve${search}`),
    locals,
  });
}

function curves(search = "") {
  return curvesLoad({
    url: new URL(`https://example.test/data/curves${search}`),
    locals,
  });
}

/** The clean prices the page sent RunCurve. */
function sentPrices(): string[] {
  return mocks.curves[0]
    .getCurveInputsList()
    .map((input: any) => fromDecimalProto(input.getCleanPrice()));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-24T15:00:00Z"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
  mocks.rows = [];
  mocks.resolverAsOfs = [];
  mocks.bodyAsOfs = [];
  mocks.curves = [];
  mocks.latest = null;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each([["2026-12-24T00:00:00Z"], ["2026-12-24T21:00:00Z"]])(
  "the 24 Dec price stamped %s, a 25 Dec row at 00:00Z",
  (stamp) => {
    beforeEach(() => {
      mocks.rows = [
        row("2026-12-25T00:00:00Z", PRICE_25),
        row(stamp, PRICE_24),
      ];
    });

    test("/data/treasury_curve?date=2026-12-24 shows the 24 Dec price", async () => {
      const data = await treasuryCurve(`?date=${DATE}`);
      expect(data.selectedDate).toBe(DATE);
      expect(data.curveData).toHaveLength(CONSTITUENTS.length);
      for (const r of data.curveData)
        expect(r.cleanPrice).toBe(Number(PRICE_24));
      expect(stampOf(mocks.resolverAsOfs[0].toProto())).toEqual(
        nyEndOfDay(DATE)
      );
      expect(stampOf(mocks.bodyAsOfs[0].toProto())).toEqual(nyEndOfDay(DATE));
      expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(
        nyEndOfDay(DATE)
      );
      expect(sentPrices().every((p) => p === PRICE_24)).toBe(true);
    });

    test("/data/curves?asof=2026-12-24 builds the curve from the 24 Dec price", async () => {
      const data = await curves(`?asof=${DATE}`);
      expect(data.curveDate).toBe(DATE);
      expect(data.warnings).toEqual([]);
      expect(stampOf(mocks.resolverAsOfs[0].toProto())).toEqual(
        nyEndOfDay(DATE)
      );
      expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(
        nyEndOfDay(DATE)
      );
      expect(sentPrices()).toHaveLength(CONSTITUENTS.length);
      expect(sentPrices().every((p) => p === PRICE_24)).toBe(true);
    });
  }
);

describe("R7: no date picked", () => {
  beforeEach(() => {
    mocks.rows = [row("2026-12-24T21:00:00Z", PRICE_24)];
  });

  test("latest.date set: both pages use the scan's date and its New York end of day", async () => {
    const tc = await treasuryCurve();
    expect(tc.asofWasDefaulted).toBe(true);
    expect(tc.selectedDate).toBe(DATE);
    expect(tc.latestBuildableDate).toBe(DATE);
    expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(
      nyEndOfDay(DATE)
    );

    mocks.curves = [];
    const cv = await curves();
    expect(cv.asofWasDefaulted).toBe(true);
    expect(cv.curveDate).toBe(DATE);
    expect(cv.latestBuildableDate).toBe(DATE);
    expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(
      nyEndOfDay(DATE)
    );
  });

  test("latest.date null: both pages fall back to today's UTC date and its New York end of day", async () => {
    // 21:00 on 24 Dec in New York is already 25 Dec in UTC.
    vi.setSystemTime(new Date("2026-12-25T02:00:00Z"));
    mocks.latest = { date: null, bundle: null, scannedDays: 31 };
    const today = "2026-12-25";

    const tc = await treasuryCurve();
    expect(tc.selectedDate).toBe(today);
    expect(tc.latestBuildableDate).toBeNull();
    expect(stampOf(mocks.resolverAsOfs[0].toProto())).toEqual(
      nyEndOfDay(today)
    );

    mocks.resolverAsOfs = [];
    mocks.curves = [];
    const cv = await curves();
    expect(cv.curveDate).toBe(today);
    expect(cv.latestBuildableDate).toBeNull();
    expect(stampOf(mocks.resolverAsOfs[0].toProto())).toEqual(
      nyEndOfDay(today)
    );
  });
});
