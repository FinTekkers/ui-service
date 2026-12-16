/**
 * US-386 metric 4 and guardrail 1: /benchmark reads leaderboard.json
 * server-side with a 3 s timeout and a 10-minute cache, serves the last
 * good copy for at most 24 h after a failed refresh, never caches a
 * failure, and its route load resolves { leaderboard: null } (never throws)
 * when the file can't be read, so the page still returns 200.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  BENCHMARK_CACHE_MS,
  BENCHMARK_MAX_BYTES,
  BENCHMARK_STALE_MS,
  BENCHMARK_TIMEOUT_MS,
  LEADERBOARD_URL,
  loadLeaderboard,
  resetLeaderboardCache,
} from "$lib/server/benchmark";
import { load } from "../routes/benchmark/+page.server";

const BODY = readFileSync(
  path.resolve("src/tests/fixtures/benchmark-leaderboard.json"),
  "utf8"
);

const ok = () =>
  vi.fn(
    async (_url: string, _init: { signal: AbortSignal }) =>
      new Response(BODY, { status: 200 })
  );
const failing = () =>
  vi.fn(async () => {
    throw new Error("getaddrinfo ENOTFOUND");
  });

beforeEach(() => {
  resetLeaderboardCache();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("loadLeaderboard", () => {
  test("fetches the published file and parses it", async () => {
    const fetchImpl = ok();
    const view = await loadLeaderboard(fetchImpl);
    expect(view?.rows).toHaveLength(8);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe(LEADERBOARD_URL);
  });

  test("gives up after the timeout, without waiting 3 s", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise<Response>((_, reject) =>
          init.signal.addEventListener("abort", () =>
            reject(new Error("aborted"))
          )
        )
    );
    const result = loadLeaderboard(fetchImpl);
    await vi.advanceTimersByTimeAsync(BENCHMARK_TIMEOUT_MS);
    await expect(result).resolves.toBeNull();
  });

  test.each([
    ["a 500", async () => new Response("oops", { status: 500 })],
    [
      "a body that isn't JSON",
      async () => new Response("<html>", { status: 200 }),
    ],
    [
      "JSON not in the schema",
      async () => new Response('{"rows": 3}', { status: 200 }),
    ],
    [
      "a body over the size cap",
      async () =>
        new Response("x".repeat(BENCHMARK_MAX_BYTES + 1), { status: 200 }),
    ],
  ])("is null on %s", async (_, impl) => {
    await expect(loadLeaderboard(vi.fn(impl))).resolves.toBeNull();
  });

  test("makes no fetch within 10 minutes, and fetches again after", async () => {
    vi.useFakeTimers();
    const fetchImpl = ok();
    await loadLeaderboard(fetchImpl);
    vi.advanceTimersByTime(BENCHMARK_CACHE_MS - 1);
    expect(await loadLeaderboard(fetchImpl)).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(await loadLeaderboard(fetchImpl)).not.toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  test("never caches a failure", async () => {
    const bad = failing();
    expect(await loadLeaderboard(bad)).toBeNull();
    const good = ok();
    expect(await loadLeaderboard(good)).not.toBeNull();
    expect(good).toHaveBeenCalledTimes(1);
  });

  test("serves the last good copy for up to 24 h after a failed refresh, then nothing", async () => {
    vi.useFakeTimers();
    const first = await loadLeaderboard(ok());
    const bad = failing();
    vi.advanceTimersByTime(BENCHMARK_STALE_MS - 1);
    expect(await loadLeaderboard(bad)).toBe(first);
    vi.advanceTimersByTime(1);
    expect(await loadLeaderboard(bad)).toBeNull();
    expect(bad).toHaveBeenCalledTimes(2);
  });

  test("concurrent requests share one fetch", async () => {
    const fetchImpl = ok();
    const [a, b] = await Promise.all([
      loadLeaderboard(fetchImpl),
      loadLeaderboard(fetchImpl),
    ]);
    expect(a).toBe(b);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("the /benchmark route load", () => {
  test.each([
    [
      "a failed request",
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
    ["a 500", async () => new Response("oops", { status: 500 })],
    ["a non-JSON body", async () => new Response("not json", { status: 200 })],
  ])("resolves { leaderboard: null } on %s", async (_, impl) => {
    vi.stubGlobal("fetch", vi.fn(impl));
    await expect(load()).resolves.toEqual({ leaderboard: null });
  });

  test("passes the parsed leaderboard to the page", async () => {
    vi.stubGlobal("fetch", ok());
    const { leaderboard } = await load();
    expect(leaderboard?.version).toBe("0.1.0");
  });
});
