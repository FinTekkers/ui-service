/**
 * US-421: every request /free/etf/spy's and /free/etf/tqqq's loader sends,
 * recorded through US-420's capture helper: the security search by
 * EXCH_TICKER, the three SecurityMetric histories, the EXPENSE_RATIO
 * history and the EXPENSE_RATIO latest-on-or-before-the-AUM-start lookup.
 * The fixture was recorded against the loader before its requests moved to
 * src/lib/server/requests/etf.ts, and must match it unchanged after: the
 * move changed no request.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(),
  connection: vi.fn(),
  search: vi.fn(),
  getLatest: vi.fn(),
}));

vi.mock("$lib/security", () => ({
  FetchSecurityProtoByIdentifier: mocks.lookup,
}));
vi.mock("$lib/grpc-auth", () => ({ getServiceConnection: mocks.connection }));
// The broker's SecurityMetric client: each call goes to the mocked search
// or getLatest with the key the connection was built with.
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-metric-service/security_metric_service_grpc_pb",
  async () => {
    const { EventEmitter } = await import("events");
    class SecurityMetricClient {
      private readonly key: string;
      constructor(_url: string, _credentials: unknown, options: any) {
        this.key = options["test.apiKey"];
      }
      getLatest(request: any, callback: (err: unknown, res?: any) => void) {
        Promise.resolve(mocks.getLatest(request, this.key)).then(
          (response) => callback(null, response),
          (err) => callback(err)
        );
      }
      search(request: any) {
        const stream = new EventEmitter();
        Promise.resolve(mocks.search(request, this.key)).then(
          (chunks: unknown[]) => {
            for (const chunk of chunks) stream.emit("data", chunk);
            stream.emit("end");
          },
          (err) => stream.emit("error", err)
        );
        return stream;
      }
      close() {}
    }
    return { SecurityMetricClient };
  }
);

import { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { loadFreeEtf } from "$lib/server/free-etf";
import { captureRequests, fixClock } from "./helpers/captureRequests";
import {
  ETF_FIXTURES,
  latestResponse,
  searchResponse,
} from "./fixtures/etf-metrics";

const SENTINEL = "sentinel-homepage-key-421";
// The page's as-of date: the loader reads every series up to it.
const NOW = new Date("2026-12-19T15:00:00Z");

let restoreClock: () => void;

beforeEach(() => {
  restoreClock = fixClock(NOW);
  mocks.connection.mockImplementation((apiKey: string) => ({
    url: "broker.test:80",
    credentials: {},
    interceptors: [],
    clientOptions: { "test.apiKey": apiKey },
  }));
});

afterEach(() => {
  restoreClock();
  for (const mock of Object.values(mocks)) mock.mockReset();
});

describe("/free/etf loader's security search and SecurityMetric requests", () => {
  test("match the recording made before the request module", async () => {
    const recorded: Record<string, unknown> = {};
    for (const slug of ["spy", "tqqq"] as const) {
      const fixture = ETF_FIXTURES[slug];
      const lookups: unknown[] = [];
      mocks.lookup.mockImplementation(
        async (identifierType: number, value: string, apiKey: string) => {
          lookups.push({ identifierType, value, apiKey });
          return new SecurityProto().setUuid(
            new UUID(UUID.fromString(fixture.uuid)).toUUIDProto()
          );
        }
      );
      const histories = captureRequests(mocks.search, searchResponse);
      const latest = captureRequests(mocks.getLatest, latestResponse);

      const page = await loadFreeEtf(slug, SENTINEL, NOW);
      // The fee section was built, so its two EXPENSE_RATIO calls ran.
      expect(page.fees.ok, slug).toBe(true);

      // 1 search, 3 histories, then the EXPENSE_RATIO history and the
      // latest on or before the AUM start (the first TOTAL_NET_ASSETS day).
      expect(lookups, slug).toHaveLength(1);
      expect(histories, slug).toHaveLength(4);
      expect(latest, slug).toHaveLength(1);
      const aumStart = fixture.series.TOTAL_NET_ASSETS[0][0];
      const [y, m, d] = aumStart.split("-").map(Number);
      expect((latest[0].request as any).date, slug).toMatchObject({
        year: y,
        month: m,
        day: d,
      });
      expect(
        [...histories, ...latest].every((call) => call.apiKey === SENTINEL),
        slug
      ).toBe(true);

      recorded[slug] = {
        securitySearch: lookups,
        histories: histories.map((call) => call.request),
        latest: latest.map((call) => call.request),
      };
    }
    // Formatted as the repo's Prettier would, so `npm run lint` passes it.
    // (A string specifier: prettier 2 ships no types, and svelte-check
    // would flag a typed import.)
    const prettier: { format(text: string, options: object): string } =
      await import("prettier" as string);
    await expect(
      prettier.format(JSON.stringify(recorded), { parser: "json" })
    ).toMatchFileSnapshot("./fixtures/etf-requests.json");
  });
});
