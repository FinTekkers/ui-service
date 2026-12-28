/**
 * US-420: every Position.Search request /free/soma's loader sends, recorded
 * through the reusable capture helper. The fixture was recorded against the
 * loader before its searches moved to src/lib/server/requests/soma.ts, and
 * must match it unchanged after: the move changed no request. US-488 moved
 * each as_of to the end of its date in New York (was 23:59:59Z), and
 * changed nothing else in the recording. US-505 re-recorded it without the
 * average coupon's search, which moved to its own page.
 *
 * One cold load for the latest week (holdings, prior week, history, mix),
 * then, past the caches' check interval, a load for ?asOf=2026-10-14
 * (holdings and prior week for that week, and the caches' probe).
 */
import prettier from "prettier";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ searchPositions: vi.fn() }));
vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { loadFreeSoma, resetSomaCaches } from "$lib/server/free-soma";
import { SOMA_LATEST_PROBE_MS } from "$lib/server/soma-cache";
import {
  FINE_POSITIONS,
  HISTORY_POSITIONS,
  PRIOR_POSITIONS,
} from "./fixtures/soma-2026-11-04";
import { MIX_POSITIONS } from "./fixtures/soma-2026-11-18";
import { captureRequests, fixClock } from "./helpers/captureRequests";

const { FieldProto } = field_pkg;

const SENTINEL = "sentinel-homepage-key-420";
// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-11-05T15:00:00Z");

/** The recorded positions for each search, by its grouping. */
function respond(request: QueryPositionRequestProto) {
  const fields = request.getFieldsList();
  if (fields[0] === FieldProto.IDENTIFIER) return FINE_POSITIONS;
  if (fields[0] === FieldProto.PRODUCT_TYPE) return PRIOR_POSITIONS;
  if (fields.includes(FieldProto.MATURITY_DATE)) return MIX_POSITIONS;
  return HISTORY_POSITIONS;
}

let restoreClock: () => void;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.searchPositions.mockReset();
  resetSomaCaches();
});

afterEach(() => {
  restoreClock();
  resetSomaCaches();
});

describe("/free/soma loader's Position.Search requests", () => {
  test("match the recording made before the request module", async () => {
    const calls = captureRequests(mocks.searchPositions, respond);

    const cold = await loadFreeSoma(SENTINEL, null, NOW);
    await Promise.all([cold.streamed.history, cold.streamed.mix]);

    const later = new Date(NOW.getTime() + SOMA_LATEST_PROBE_MS + 60_000);
    vi.setSystemTime(later);
    const picked = await loadFreeSoma(SENTINEL, "2026-10-14", later);
    await Promise.all([picked.streamed.history, picked.streamed.mix]);

    // Cold: holdings, prior week, history, mix; picked: holdings, prior
    // week, and one probe shared by both caches.
    expect(calls).toHaveLength(7);
    expect(calls.every((call) => call.apiKey === SENTINEL)).toBe(true);
    // Formatted as the repo's Prettier would, so `npm run lint` passes it.
    await expect(
      prettier.format(JSON.stringify(calls), { parser: "json" })
    ).toMatchFileSnapshot("./fixtures/soma-search-requests.json");
  });
});
