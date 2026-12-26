/**
 * US-488 metric 1: every website caller that has only a date sends the end
 * of that day in New York, exactly ledger-models' endOfDay(date,
 * 'America/New_York') (LM-707) labelled America/New_York. Each site is
 * driven with 24 Dec 2026 and the stamp it sends is read back: seconds,
 * nanos and zone, since the same instant labelled UTC reads as 25 Dec.
 *
 * - settlementAsOf, through RunTipsValuation (the TIPS calculator, /free/tips)
 * - asOfTime, through getSecurityValuation (an option's ?asOf=)
 * - valuationAsOf, the /free/tips request module's plain-data copy
 * - buildCurveRequest, through /data/curves?asof=
 * - buildParYieldRequest, through runCurveParYieldsByTenor (/data/treasury_curve)
 * - somaRequest, the /free/soma and /free/soma-pnl Position.Search
 * - the soma.ts and soma-pnl.ts samples' captured requests, each against
 *   its own date (the samples pick the H.4.1 week, a Wednesday, from the
 *   clock). The tips.ts sample's 24 Dec run is in free-tips-sample-run.
 *
 * Guardrail 1: with no date, asOfTime still sends the current time.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  valuations: [] as any[],
  curves: [] as any[],
  securityValuations: [] as any[],
  positionSearches: [] as any[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:0", credentials: {} }),
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: function () {
      return {
        runValuation: (request: unknown, callback: Function) => {
          mocks.valuations.push(request);
          callback(null, {
            getMeasureResultsList: () => [],
            getCashflowsList: () => [],
          });
        },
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
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: function () {
      return {
        getValuation: (
          request: unknown,
          _metadata: unknown,
          _options: unknown,
          callback: Function
        ) => {
          mocks.securityValuations.push(request);
          callback(null, {});
        },
      };
    },
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/position-service/PositionService",
  () => ({
    PositionService: class {
      search(request: unknown) {
        mocks.positionSearches.push(request);
        return Promise.resolve([]);
      }
    },
  })
);
vi.mock("$lib/treasuryCurveData", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("$lib/treasuryCurveData")
  >();
  const { SecurityProto } = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js"
  );
  const constituent = (tenor: string, cleanPrice: number) => ({
    tenor,
    cusip: tenor,
    bond: { proto: new SecurityProto() },
    maturityDate: null,
    cleanPrice,
  });
  return {
    ...actual,
    loadTreasuryCurveBundle: async (isoDate: string) => ({
      asOf: isoDate,
      constituents: [constituent("2Y", 99.25), constituent("10Y", 101.5)],
      pricedCount: actual.EXPECTED_CONSTITUENT_COUNT,
      fullyPriced: true,
    }),
    findLatestBuildableDate: async () => ({
      date: null,
      bundle: null,
      scannedDays: 1,
    }),
  };
});

import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  endOfDay,
  fromInstant,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";
import { BUSINESS_ZONE, asOfFromDate } from "$lib/asOf";
import { RunTipsValuation, type TipsCalculatorInputs } from "$lib/valuation";
import { getSecurityValuation } from "$lib/server/option-valuation";
import { valuationAsOf } from "$lib/free/requests/tips";
import { runCurveParYieldsByTenor } from "$lib/runCurve";
import type { CurveConstituent } from "$lib/treasuryCurveData";
import { somaRequest } from "$lib/server/requests/soma";
import { load as curvesLoad } from "../routes/(authenticated)/data/curves/+page.server";
import { fixClock } from "./helpers/captureRequests";
import { NEW_YORK, nyEndOfDay, stampOf } from "./helpers/nyEndOfDay";

const { FieldProto } = field_pkg;

const DATE = "2026-12-24";
const EXPECTED = nyEndOfDay(DATE);
const OPTION_UUID = "0a10c0ff-ee00-4000-8000-000000000488";

const MANUAL_TIPS: TipsCalculatorInputs = {
  mode: "manual",
  price: "98.5",
  currentCpi: "314.175",
  settlementDate: DATE,
  faceValue: "1000",
  realCouponRate: "0.625",
  couponFrequency: "SEMIANNUALLY",
  referenceCpi: "256.394",
  maturityDate: "2030-01-15",
};

let restoreClock = () => undefined as void;
const savedKey = process.env.FINTEKKERS_API_KEY;

beforeEach(() => {
  mocks.valuations.length = 0;
  mocks.curves.length = 0;
  mocks.securityValuations.length = 0;
  mocks.positionSearches.length = 0;
});

afterEach(() => {
  restoreClock();
  restoreClock = () => undefined;
  if (savedKey === undefined) delete process.env.FINTEKKERS_API_KEY;
  else process.env.FINTEKKERS_API_KEY = savedKey;
});

/** The date a SOMA search's TRADE_DATE filter reads up to. */
function tradeDateOf(request: QueryPositionRequestProto): string {
  const filter = request
    .getFilterFields()!
    .getFiltersList()
    .find((f) => f.getField() === FieldProto.TRADE_DATE);
  const d = Position.unpackField(filter as never);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
}

describe("the expected stamp", () => {
  test("is LM endOfDay for 24 Dec 2026: 2026-12-25T04:59:59.999Z, labelled New York", () => {
    expect(EXPECTED).toEqual({
      seconds: Date.parse("2026-12-25T04:59:59Z") / 1000,
      nanos: 999_000_000,
      timeZone: NEW_YORK,
    });
    expect(BUSINESS_ZONE).toBe(NEW_YORK);
    expect(stampOf(asOfFromDate(DATE).toProto())).toEqual(EXPECTED);
  });

  test("the same instant labelled UTC does not match (negative control)", () => {
    const utc = fromInstant(endOfDay(DATE, NEW_YORK), "UTC");
    expect(stampOf(utc)).not.toEqual(EXPECTED);
  });

  test("the old forms do not match (negative control)", () => {
    for (const old of [
      `${DATE}T00:00:00Z`,
      `${DATE}T12:00:00Z`,
      `${DATE}T23:59:59Z`,
    ]) {
      expect(stampOf(ZonedDateTime.from(new Date(old)).toProto())).not.toEqual(
        EXPECTED
      );
    }
  });
});

describe("each site sends endOfDay('2026-12-24', 'America/New_York')", () => {
  test("settlementAsOf, via RunTipsValuation", async () => {
    await RunTipsValuation(MANUAL_TIPS);
    expect(mocks.valuations).toHaveLength(1);
    expect(stampOf(mocks.valuations[0].getAsofDatetime())).toEqual(EXPECTED);
  });

  test("asOfTime, via getSecurityValuation with ?asOf=", async () => {
    await getSecurityValuation(OPTION_UUID, [], "key", DATE);
    expect(mocks.securityValuations).toHaveLength(1);
    expect(stampOf(mocks.securityValuations[0].getAsofDatetime())).toEqual(
      EXPECTED
    );
  });

  test("valuationAsOf, /free/tips's plain-data copy", () => {
    const { date, timeZone } = valuationAsOf(DATE);
    expect(stampOf(fromInstant(endOfDay(date, timeZone), timeZone))).toEqual(
      EXPECTED
    );
  });

  test("buildCurveRequest, via /data/curves?asof=", async () => {
    const data = await curvesLoad({
      url: new URL(`http://localhost/data/curves?asof=${DATE}`),
      locals: {} as App.Locals,
    });
    expect(data.curveDate).toBe(DATE);
    expect(mocks.curves).toHaveLength(1);
    expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(EXPECTED);
  });

  test("buildParYieldRequest, via runCurveParYieldsByTenor", async () => {
    const { SecurityProto } = await import(
      "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js"
    );
    const constituent = (tenor: string, cleanPrice: number) =>
      ({
        tenor,
        bond: { proto: new SecurityProto() },
        maturityDate: null,
        cleanPrice,
      } as unknown as CurveConstituent);
    await runCurveParYieldsByTenor(
      [constituent("2Y", 99.25), constituent("10Y", 101.5)],
      DATE
    );
    expect(mocks.curves).toHaveLength(1);
    expect(stampOf(mocks.curves[0].getAsofDatetime())).toEqual(EXPECTED);
  });

  test("somaRequest, the SOMA Position.Search", () => {
    const request = somaRequest(DATE).toProto();
    expect(stampOf(request.getAsOf())).toEqual(EXPECTED);
    expect(tradeDateOf(request)).toBe(DATE);
  });

  test.each(["soma", "soma-pnl"])(
    "the %s.ts sample: each search's as-of is the end of its date in New York",
    async (name) => {
      restoreClock = fixClock(new Date(`${DATE}T15:00:00Z`));
      process.env.FINTEKKERS_API_KEY = "sentinel-sample-key-488";
      vi.resetModules();
      await import(/* @vite-ignore */ `../lib/free/samples/${name}.ts`);
      const requests: QueryPositionRequestProto[] = mocks.positionSearches.map(
        (r) => r.toProto()
      );
      expect(requests.length).toBeGreaterThan(0);
      for (const request of requests) {
        const date = tradeDateOf(request);
        expect(stampOf(request.getAsOf())).toEqual(nyEndOfDay(date));
      }
      // The week the clock picks: Wednesday 23 Dec 2026.
      expect(requests.map(tradeDateOf)).toContain("2026-12-23");
    },
    30_000
  );
});

describe("guardrail 1: callers with no date still send the current time", () => {
  test("asOfTime with no ?asOf= sends now", async () => {
    const now = new Date("2026-12-24T15:30:00.250Z");
    restoreClock = fixClock(now);
    await getSecurityValuation(OPTION_UUID, [], "key");
    expect(stampOf(mocks.securityValuations[0].getAsofDatetime())).toEqual(
      stampOf(ZonedDateTime.from(now).toProto())
    );
  });
});
