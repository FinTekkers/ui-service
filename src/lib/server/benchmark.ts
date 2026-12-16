/**
 * US-386: /benchmark's one outbound call. It reads the Valuation Bench
 * leaderboard the benchmark repo publishes (public, no token), server-side
 * only, and holds the last good copy in this process.
 *
 * - A request waits at most BENCHMARK_TIMEOUT_MS for the file.
 * - A good copy is served with no fetch for BENCHMARK_CACHE_MS.
 * - After that, each request fetches again; when that fails, the last good
 *   copy is served until it is BENCHMARK_STALE_MS old, then nothing.
 * - A failure (throw, timeout, non-2xx, a body over BENCHMARK_MAX_BYTES,
 *   not JSON, or not the schema) is never stored, and never thrown: the
 *   page shows "Results unavailable".
 * - Concurrent requests share one in-flight fetch.
 */
import {
  parseLeaderboard,
  type LeaderboardView,
} from "$lib/benchmark/leaderboard";

export const LEADERBOARD_URL =
  "https://raw.githubusercontent.com/FinTekkers/Valuation-bench/main/results/leaderboard.json";
export const BENCHMARK_TIMEOUT_MS = 3000;
export const BENCHMARK_CACHE_MS = 10 * 60_000;
export const BENCHMARK_STALE_MS = 24 * 60 * 60_000;
export const BENCHMARK_MAX_BYTES = 1_000_000;

type FetchImpl = (
  url: string,
  init: { signal: AbortSignal }
) => Promise<Response>;

let held: { view: LeaderboardView; at: number } | null = null;
let inflight: Promise<LeaderboardView | null> | null = null;

async function fetchLeaderboard(
  fetchImpl: FetchImpl
): Promise<LeaderboardView> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BENCHMARK_TIMEOUT_MS);
  try {
    const abort = new Promise<never>((_, reject) =>
      controller.signal.addEventListener("abort", () =>
        reject(new Error(`timed out after ${BENCHMARK_TIMEOUT_MS} ms`))
      )
    );
    const read = async () => {
      const res = await fetchImpl(LEADERBOARD_URL, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const length = Number(res.headers.get("content-length"));
      if (length > BENCHMARK_MAX_BYTES) throw new Error("body too large");
      const text = await res.text();
      if (text.length > BENCHMARK_MAX_BYTES) throw new Error("body too large");
      return text;
    };
    const text = await Promise.race([read(), abort]);
    const view = parseLeaderboard(JSON.parse(text));
    if (!view) throw new Error("does not match the leaderboard schema");
    return view;
  } finally {
    clearTimeout(timer);
  }
}

/** The leaderboard, or null when it can't be read. Never rejects. */
export function loadLeaderboard(
  fetchImpl: FetchImpl = fetch
): Promise<LeaderboardView | null> {
  if (held && Date.now() - held.at < BENCHMARK_CACHE_MS) {
    return Promise.resolve(held.view);
  }
  if (inflight) return inflight;
  inflight = fetchLeaderboard(fetchImpl)
    .then((view) => {
      held = { view, at: Date.now() };
      return view;
    })
    .catch((error) => {
      console.log(
        "benchmark leaderboard not loaded:",
        (error as Error)?.message
      );
      if (held && Date.now() - held.at < BENCHMARK_STALE_MS) return held.view;
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/** Empties the cache: for tests. */
export function resetLeaderboardCache(): void {
  held = null;
  inflight = null;
}
