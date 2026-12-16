import { loadLeaderboard } from "$lib/server/benchmark";
import type { LeaderboardView } from "$lib/benchmark/leaderboard";

// US-386: the published Valuation Bench leaderboard, read server-side with
// a timeout and a short cache. Public: no key, no `locals`, no broker call.
// A failed read is null, and the page still renders (200) and says
// "Results unavailable".
export async function load(): Promise<{
  leaderboard: LeaderboardView | null;
}> {
  return { leaderboard: await loadLeaderboard() };
}
