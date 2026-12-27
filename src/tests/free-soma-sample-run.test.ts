/**
 * US-420: /free/soma's TypeScript sample (src/lib/free/samples/soma.ts),
 * run with the ledger-models PositionService mocked, a fixed clock and the
 * recorded SOMA positions. It must make the page's five data searches from
 * src/lib/server/requests/soma.ts (the same requests the loader sends, and no
 * other call), with the key from $FINTEKKERS_API_KEY only, and export the
 * positions those searches return.
 *
 * TZ is pinned to New York: the trade-date filter is built with local-time
 * getters while the week is a UTC date, so a sample that read the week in
 * local time would drift from the loader on a Tuesday evening there.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => {
  process.env.TZ = "America/New_York";
  return {
    search: vi.fn(),
    searchPositions: vi.fn(),
    constructed: [] as (string | undefined)[],
  };
});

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
vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import type { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import {
  somaRequestOf,
  somaSearches,
  type SomaSearchName,
} from "$lib/server/requests/soma";
import { somaWeek } from "$lib/free/soma";
import { loadFreeSoma, resetSomaCaches } from "$lib/server/free-soma";
import {
  FINE_POSITIONS,
  HISTORY_POSITIONS,
  PRIOR_POSITIONS,
} from "./fixtures/soma-2026-11-04";
import { MIX_POSITIONS } from "./fixtures/soma-2026-11-18";
import {
  captureRequests,
  fixClock,
  plainRequest,
  stableSort,
} from "./helpers/captureRequests";

const { FieldProto } = field_pkg;

const SAMPLE_KEY = "sentinel-sample-key-420";
const OTHER_KEY = "sentinel-api-key-env-420";
const LOADER_KEY = "sentinel-homepage-key-420";
// Each run re-imports the sample and ledger-models in a child process,
// which can pass Vitest's 5 s default on a loaded host.
const RUN_TIMEOUT_MS = 30_000;
const NAMES: SomaSearchName[] = [
  "holdings",
  "priorWeek",
  "history",
  "mix",
  "notes",
];

/** The recorded positions for each search, by its grouping. */
function respond(request: QueryPositionRequestProto): Position[] {
  const fields = request.getFieldsList();
  if (fields[0] === FieldProto.IDENTIFIER) return FINE_POSITIONS;
  if (fields[0] === FieldProto.PRODUCT_TYPE) return PRIOR_POSITIONS;
  if (fields.includes(FieldProto.MATURITY_DATE)) return MIX_POSITIONS;
  if (fields.includes(FieldProto.SECURITY)) return [];
  return HISTORY_POSITIONS;
}

/** What each request (as JSON) was answered with. */
const answered = new Map<string, Position[]>();

function answer(request: QueryPositionRequestProto): Position[] {
  const positions = respond(request);
  answered.set(JSON.stringify(plainRequest(request)), positions);
  return positions;
}

/** The sample as a fresh module, so its top-level searches run again. */
async function runSample() {
  vi.resetModules();
  return import("$lib/free/samples/soma");
}

/** The loader's requests for a cold page view at `now`, without keys. */
async function loaderRequests(now: Date): Promise<unknown[]> {
  const calls = captureRequests(mocks.searchPositions, answer);
  const page = await loadFreeSoma(LOADER_KEY, null, now);
  await Promise.all([
    page.streamed.history,
    page.streamed.mix,
    page.streamed.notes,
  ]);
  return stableSort(calls).map((call) => call.request);
}

const saved = { ...process.env };
let restoreClock = () => undefined as void;

beforeEach(() => {
  mocks.search.mockReset();
  mocks.searchPositions.mockReset();
  mocks.constructed.length = 0;
  answered.clear();
  resetSomaCaches();
  delete process.env.API_KEY;
  delete process.env.FINTEKKERS_API_KEY;
});

afterEach(() => {
  restoreClock();
  resetSomaCaches();
  process.env.API_KEY = saved.API_KEY;
  process.env.FINTEKKERS_API_KEY = saved.FINTEKKERS_API_KEY;
  if (saved.API_KEY === undefined) delete process.env.API_KEY;
  if (saved.FINTEKKERS_API_KEY === undefined) {
    delete process.env.FINTEKKERS_API_KEY;
  }
});

describe("SOMA TypeScript sample, run (samples/soma.ts)", () => {
  test("runs in New York time", () => {
    expect(new Date(2026, 10, 4).getTimezoneOffset()).toBe(300);
  });

  test.each([
    // A Thursday: the latest week is the day before.
    ["Thursday", "2026-11-05T15:00:00Z"],
    // Wednesday in UTC, still Tuesday evening in New York.
    ["UTC Wednesday, New York Tuesday", "2026-11-04T02:00:00Z"],
  ])(
    "on a %s, sends the loader's five data searches with $FINTEKKERS_API_KEY and returns their positions",
    async (_, iso) => {
      const now = new Date(iso);
      restoreClock = fixClock(now);
      const week = somaWeek(null, iso.slice(0, 10));
      expect(week).toBe("2026-11-04");
      const searches = somaSearches(week, week);

      const loader = await loaderRequests(now);

      process.env.FINTEKKERS_API_KEY = SAMPLE_KEY;
      const sampleCalls = captureRequests(
        mocks.search,
        (request: QueryPositionRequest) => answer(request.toProto())
      );
      const sample = await runSample();

      // The key from $FINTEKKERS_API_KEY, once, and only the five searches.
      expect(mocks.constructed).toEqual([SAMPLE_KEY]);
      expect(mocks.search).toHaveBeenCalledTimes(5);

      // The request module's five searches, in order...
      const expected = NAMES.map((name) =>
        plainRequest(somaRequestOf(searches[name]))
      );
      expect(sampleCalls.map((call) => call.request)).toEqual(expected);
      // ...which are exactly the loader's.
      expect(stableSort(sampleCalls).map((call) => call.request)).toEqual(
        loader
      );

      // The positions those requests return, under the search's name.
      expect(Object.keys(sample.positions)).toEqual(NAMES);
      NAMES.forEach((name, i) => {
        const records = answered.get(JSON.stringify(expected[i]));
        expect(records).toBeDefined();
        expect(sample.positions[name]).toBe(records);
      });
    },
    RUN_TIMEOUT_MS
  );

  test(
    "with $FINTEKKERS_API_KEY unset, stops and never uses $API_KEY",
    async () => {
      restoreClock = fixClock(new Date("2026-11-05T15:00:00Z"));
      process.env.API_KEY = OTHER_KEY;

      await expect(runSample()).rejects.toThrow("FINTEKKERS_API_KEY");
      expect(mocks.constructed).not.toContain(OTHER_KEY);
      expect(mocks.search).not.toHaveBeenCalled();
    },
    RUN_TIMEOUT_MS
  );
});
