/**
 * US-528: the issuer list in security search is cached per signed-in key.
 *
 * Two keys whose ledgers return different issuers each get only their own
 * list, a miss for one key never falls back to another key's list, and the
 * 5-minute expiry is unchanged on both sides of the boundary. No key ever
 * appears in logs or returned values.
 *
 * Entry point is FetchSecurity with no filters, the only caller of the
 * issuer cache (the no-filter fan-out in src/lib/security.ts).
 *
 * @vitest-environment node
 */
import fs from "fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const K1 = "sentinel-us528-key-one";
const K2 = "sentinel-us528-key-two";
const TTL_MS = 5 * 60 * 1000;

const mocks = vi.hoisted(() => ({
  serviceConnectionKeys: [] as (string | undefined)[],
  /** One entry per getFieldValues call, tagged with the connection used. */
  fieldValuesCalls: [] as { tag: string }[],
  /** One entry per search call: connection tag + serialized request body. */
  searches: [] as { tag: string; body: string }[],
  /** Per-tag getFieldValues script: issuers to return, or "fail". */
  scripts: {} as Record<string, string[] | "fail">,
}));

vi.mock("$lib/grpc-auth", () => ({
  // NOTE: sentinel literals are inlined — vi.mock factories cannot close
  // over top-level variables.
  getServiceConnection: vi.fn((apiKey?: string) => {
    mocks.serviceConnectionKeys.push(apiKey);
    const tag =
      apiKey === "sentinel-us528-key-one"
        ? "tag-1"
        : apiKey === "sentinel-us528-key-two"
        ? "tag-2"
        : "tag-other";
    return {
      url: `mock://${tag}`,
      credentials: {},
      interceptors: [],
      clientOptions: {},
    };
  }),
}));

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    const { StringValue } = await import(
      "google-protobuf/google/protobuf/wrappers_pb.js"
    );
    const Any = await import("google-protobuf/google/protobuf/any_pb.js");
    return {
      SecurityClient: vi.fn().mockImplementation((url: string) => {
        const tag = String(url).replace("mock://", "");
        return {
          getFieldValues: (_req: any, cb: any) => {
            mocks.fieldValuesCalls.push({ tag });
            const script = mocks.scripts[tag];
            if (script === "fail" || script === undefined) {
              cb(new Error("us528 neutral getFieldValues failure"));
              return;
            }
            const values = script.map((name) => {
              const sv = new StringValue();
              sv.setValue(name);
              const packed = new Any.Any();
              packed.pack(sv.serializeBinary(), "google.protobuf.StringValue");
              return packed;
            });
            cb(null, { getValuesList: () => values });
          },
          search: (request: any) => {
            mocks.searches.push({
              tag,
              body: Buffer.from(request.serializeBinary()).toString("latin1"),
            });
            const stream = new EventEmitter();
            setTimeout(() => stream.emit("end"), 0);
            return stream;
          },
        };
      }),
    };
  }
);

type FetchSecurityFn = (
  assetClass: string | null,
  issuerName: string | null,
  identifier?: string,
  identifierType?: string,
  issueDate?: string,
  issueDateOperator?: string,
  apiKey?: string,
  productType?: string,
  instrumentType?: string
) => Promise<unknown[]>;

let FetchSecurity: FetchSecurityFn;

const searchesFor = (tag: string) =>
  mocks.searches.filter((s) => s.tag === tag).map((s) => s.body);

/** The no-filter path: the only caller of the issuer cache. */
const noFilterSearch = (key?: string) =>
  FetchSecurity(null, null, undefined, undefined, undefined, undefined, key);

const CONSOLE_METHODS = ["log", "info", "debug", "warn", "error"] as const;

let consoleSpies: ReturnType<typeof vi.spyOn>[] = [];

beforeEach(async () => {
  // Fresh module = fresh per-key cache, with no new export (Option A).
  vi.resetModules();
  mocks.serviceConnectionKeys = [];
  mocks.fieldValuesCalls = [];
  mocks.searches = [];
  mocks.scripts = {};
  consoleSpies = CONSOLE_METHODS.map((m) =>
    vi.spyOn(console, m).mockImplementation(() => {})
  );
  ({ FetchSecurity } = await import("$lib/security"));
});

afterEach(() => {
  // R4: no key in any console output, across every test (including the
  // failure case, whose neutral error message is logged by the catch).
  for (const m of CONSOLE_METHODS) {
    for (const call of (console[m] as any).mock.calls) {
      const text = call.map(String).join(" ");
      expect(text).not.toContain(K1);
      expect(text).not.toContain(K2);
    }
  }
  // Restore only the console spies: vi.restoreAllMocks() would also wipe
  // the vi.mock factory implementations shared across tests.
  for (const s of consoleSpies) s.mockRestore();
  consoleSpies = [];
  vi.useRealTimers();
});

describe("US-528 per-key issuer cache", () => {
  test("metric 1: two keys each get only their own list; repeats are cached", async () => {
    mocks.scripts = { "tag-1": ["Issuer X"], "tag-2": ["Issuer Y"] };

    const r1 = await noFilterSearch(K1);
    const r2 = await noFilterSearch(K2);

    // Each key's fan-out searched only its own issuer.
    expect(searchesFor("tag-1")).toHaveLength(1);
    expect(searchesFor("tag-1")[0]).toContain("Issuer X");
    expect(searchesFor("tag-1")[0]).not.toContain("Issuer Y");
    expect(searchesFor("tag-2")).toHaveLength(1);
    expect(searchesFor("tag-2")[0]).toContain("Issuer Y");
    expect(searchesFor("tag-2")[0]).not.toContain("Issuer X");
    expect(mocks.fieldValuesCalls).toHaveLength(2);

    // R3: every request went out on the caller's own connection, and the
    // exact key was passed through to getServiceConnection.
    expect(new Set(mocks.serviceConnectionKeys)).toEqual(new Set([K1, K2]));
    expect(mocks.fieldValuesCalls.map((c) => c.tag).sort()).toEqual([
      "tag-1",
      "tag-2",
    ]);

    // R4: returned values hold neither key.
    expect(JSON.stringify(r1)).not.toContain(K1);
    expect(JSON.stringify(r1)).not.toContain(K2);
    expect(JSON.stringify(r2)).not.toContain(K1);
    expect(JSON.stringify(r2)).not.toContain(K2);

    // A second call per key makes no new issuer request.
    await noFilterSearch(K1);
    await noFilterSearch(K2);
    expect(mocks.fieldValuesCalls).toHaveLength(2);
  });

  test.each([{ mode: "fail" }, { mode: "empty" }] as const)(
    "metric 2 + no-fallback guardrail: K2 cached first, then K1 $mode",
    async ({ mode }) => {
      mocks.scripts = {
        "tag-2": ["Issuer Y"],
        "tag-1": mode === "fail" ? "fail" : [],
      };

      // K2's list is already cached when K1 misses.
      await noFilterSearch(K2);
      expect(searchesFor("tag-2")).toHaveLength(1);
      expect(searchesFor("tag-2")[0]).toContain("Issuer Y");
      const cachedCalls = mocks.fieldValuesCalls.length;

      // K1 misses and gets [], never K2's list.
      const r1 = await noFilterSearch(K1);
      expect(r1).toEqual([]);
      expect(searchesFor("tag-1")).toHaveLength(0);
      expect(searchesFor("tag-1").some((b) => b.includes("Issuer Y"))).toBe(
        false
      );
      expect(JSON.stringify(r1)).not.toContain(K1);
      expect(JSON.stringify(r1)).not.toContain(K2);

      // K2 still gets its own list, with no new request.
      await noFilterSearch(K2);
      expect(mocks.fieldValuesCalls).toHaveLength(cachedCalls + 1);
      const k2Searches = searchesFor("tag-2");
      expect(k2Searches[k2Searches.length - 1]).toContain("Issuer Y");

      // Failures are never cached (today's rule), so K1 retries; an empty
      // success is cached, so it does not.
      await noFilterSearch(K1);
      expect(mocks.fieldValuesCalls).toHaveLength(
        cachedCalls + 1 + (mode === "fail" ? 1 : 0)
      );
    }
  );

  test("metric 3: past the 5-minute expiry the same key refetches once", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mocks.scripts = { "tag-1": ["Issuer X"] };

    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(1);
    vi.advanceTimersByTime(TTL_MS + 1);
    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(2);
    // The refetch is cached again.
    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(2);

    // The expiry value itself is unchanged (whitespace-tolerant: Prettier
    // reformats must not break this check).
    const src = fs.readFileSync(
      new URL("../lib/security.ts", import.meta.url),
      "utf-8"
    );
    expect(src).toMatch(/ISSUER_NAMES_TTL_MS\s*=\s*5\s*\*\s*60\s*\*\s*1000/);
  });

  test("R1: just under the expiry there is no refetch; 2 ms later there is", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mocks.scripts = { "tag-1": ["Issuer X"] };

    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(1);
    vi.advanceTimersByTime(TTL_MS - 1);
    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(1);
    vi.advanceTimersByTime(2);
    await noFilterSearch(K1);
    expect(mocks.fieldValuesCalls).toHaveLength(2);
  });
});
