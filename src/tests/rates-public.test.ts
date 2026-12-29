/**
 * US-500: the two public rate series (src/lib/server/rates-public.ts) on
 * small recorded copies (fixtures/rates-nyfed-effr.json and
 * rates-fiscal-debt.json). US-507 reads the Total Marketable row.
 * Guardrail 4: the fetch is always injected, so no test reaches the
 * outside sites.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  RATES_CACHE_MS,
  fiscalDebtUrl,
  loadFedFundsTarget,
  loadMarketableAvg,
  nyfedEffrUrl,
  resetRatesCaches,
  type FetchImpl,
} from "$lib/server/rates-public";
import {
  somaBookYieldView,
  type SomaBookYieldWeeks,
} from "$lib/server/soma-book-yield";
import nyfed from "./fixtures/rates-nyfed-effr.json";
import fiscal from "./fixtures/rates-fiscal-debt.json";

const NOW = new Date("2026-12-24T15:00:00Z");

/** An injected fetch answering `bodies` by URL, recording its calls. */
function stubFetch(bodies: Record<string, string> = {}) {
  const calls: string[] = [];
  const fetchImpl: FetchImpl = (async (url: string) => {
    calls.push(url);
    const body = Object.entries(bodies).find(([key]) => url.includes(key))?.[1];
    if (body === undefined) throw new Error(`no stub for ${url}`);
    return {
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () => body,
    };
  }) as unknown as FetchImpl;
  return { calls, fetchImpl };
}

const BODIES = {
  effr: JSON.stringify(nyfed),
  avg_interest_rates: JSON.stringify(fiscal),
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  resetRatesCaches();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  resetRatesCaches();
  delete process.env.FREE_RATES_NYFED_URL;
  delete process.env.FREE_RATES_FISCAL_URL;
});

describe("loadFedFundsTarget", () => {
  test("metric 3: parses the recorded EFFR targetRateTo rows, dropping the one that doesn't parse", async () => {
    const { calls, fetchImpl } = stubFetch(BODIES);
    expect(await loadFedFundsTarget(fetchImpl)).toEqual([
      { date: "2019-01-30", pct: 2.5 },
      { date: "2019-02-27", pct: 2.5 },
      { date: "2024-12-24", pct: 4.5 },
      { date: "2024-12-26", pct: 4.5 },
      { date: "2026-11-25", pct: 4.25 },
      { date: "2026-12-23", pct: 4.25 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe(nyfedEffrUrl("2026-12-24"));
    expect(calls[0]).toContain("startDate=2019-01-01");
  });

  test("a failed read is null and never cached: the next load fetches again", async () => {
    let fails = true;
    const { calls, fetchImpl } = stubFetch(BODIES);
    const flaky = (async (url: string, init: { signal: AbortSignal }) => {
      if (fails) throw new Error("connection refused");
      return fetchImpl(url, init);
    }) as FetchImpl;
    expect(await loadFedFundsTarget(flaky)).toBeNull();
    fails = false;
    expect(await loadFedFundsTarget(flaky)).not.toBeNull();
    expect(calls).toHaveLength(1);
  });

  test.each([
    ["a 500", { ok: false, status: 500, body: "{}" }],
    ["bad JSON", { ok: true, status: 200, body: "{" }],
    ["no usable row", { ok: true, status: 200, body: '{"refRates":[]}' }],
  ])("metric 3: %s is null, never a throw", async (_, { ok, status, body }) => {
    const fetchImpl = (async () => ({
      ok,
      status,
      headers: { get: () => null },
      text: async () => body,
    })) as unknown as FetchImpl;
    await expect(loadFedFundsTarget(fetchImpl)).resolves.toBeNull();
  });
});

describe("loadMarketableAvg", () => {
  test("metric 2: parses only the recorded Total Marketable rows, dropping the Total Interest-bearing Debt, Notes and Non-marketable rows and the rest", async () => {
    const { calls, fetchImpl } = stubFetch(BODIES);
    expect(await loadMarketableAvg(fetchImpl)).toEqual([
      { date: "2019-01-31", pct: 2.572 },
      { date: "2019-02-28", pct: 2.581 },
      { date: "2024-12-31", pct: 3.282 },
      { date: "2026-10-31", pct: 3.611 },
      { date: "2026-11-30", pct: 3.63 },
    ]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toBe(fiscalDebtUrl());
    expect(calls[0]).toContain("security_desc:eq:Total%20Marketable");
  });

  test("a failed read is null and never cached: the next load fetches again", async () => {
    const fail = (async () => {
      throw new Error("connection refused");
    }) as unknown as FetchImpl;
    const { calls, fetchImpl } = stubFetch(BODIES);
    expect(await loadMarketableAvg(fail)).toBeNull();
    expect(await loadMarketableAvg(fetchImpl)).not.toBeNull();
    expect(calls).toHaveLength(1);
  });

  // The view ends the monthly line at the last record on or before asOf.
  const WEEKS: SomaBookYieldWeeks = {
    badFrom: null,
    leftOutBadFrom: null,
    weeks: [
      {
        week: "2026-10-28",
        avgYieldPct: 2.1,
        face: "1000000000000",
        coveredPct: 100,
        leftOut: { tips: "0", frns: "0" },
      },
      {
        week: "2026-11-18",
        avgYieldPct: 2.12,
        face: "1000000000000",
        coveredPct: 100,
        leftOut: { tips: "0", frns: "0" },
      },
      {
        week: "2026-12-23",
        avgYieldPct: 2.15,
        face: "1000000000000",
        coveredPct: 100,
        leftOut: { tips: "0", frns: "0" },
      },
    ],
  };

  test.each([
    ["2026-11-18", "2026-10-31"],
    ["2026-12-23", "2026-11-30"],
  ])(
    "metric 2 (R3): with asOf %s the marketable line ends at %s",
    async (asOf, last) => {
      const { fetchImpl } = stubFetch(BODIES);
      const marketable = await loadMarketableAvg(fetchImpl);
      const view = somaBookYieldView(WEEKS, asOf, [], marketable);
      expect(view?.marketable.map((p) => p.date).at(-1)).toBe(last);
      expect(view?.marketable.every((p) => p.date <= asOf)).toBe(true);
      expect(view?.marketableNow?.date).toBe(last);
    }
  );
});

describe("the caches", () => {
  test("a good copy is served for 24 h with no fetch, then fetched again", async () => {
    const { calls, fetchImpl } = stubFetch(BODIES);
    const first = await loadFedFundsTarget(fetchImpl);
    const second = await loadMarketableAvg(fetchImpl);
    expect(calls).toHaveLength(2);
    vi.setSystemTime(NOW.getTime() + RATES_CACHE_MS - 1);
    expect(await loadFedFundsTarget(fetchImpl)).toBe(first);
    expect(await loadMarketableAvg(fetchImpl)).toBe(second);
    expect(calls).toHaveLength(2);
    vi.setSystemTime(NOW.getTime() + RATES_CACHE_MS + 1);
    expect(await loadFedFundsTarget(fetchImpl)).not.toBe(first);
    expect(calls).toHaveLength(3);
  });

  test("concurrent loads share one in-flight fetch", async () => {
    let release!: (body: string) => void;
    const gate = new Promise<string>((resolve) => (release = resolve));
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(url);
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: () => gate,
      };
    }) as unknown as FetchImpl;
    const [a, b] = [
      loadFedFundsTarget(fetchImpl),
      loadFedFundsTarget(fetchImpl),
    ];
    await Promise.resolve();
    expect(calls).toHaveLength(1);
    release(JSON.stringify(nyfed));
    expect(await a).toEqual(await b);
    expect(calls).toHaveLength(1);
  });

  test("FREE_RATES_NYFED_URL and FREE_RATES_FISCAL_URL override the base, read when called", async () => {
    process.env.FREE_RATES_NYFED_URL = "http://127.0.0.1:9/nyfed/";
    process.env.FREE_RATES_FISCAL_URL = "http://127.0.0.1:9/fiscal/";
    const { calls, fetchImpl } = stubFetch({
      "/nyfed/": JSON.stringify(nyfed),
      "/fiscal/": JSON.stringify(fiscal),
    });
    expect(await loadFedFundsTarget(fetchImpl)).not.toBeNull();
    expect(await loadMarketableAvg(fetchImpl)).not.toBeNull();
    expect(calls).toEqual([
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:9\/nyfed\/api\//),
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:9\/fiscal\/services\//),
    ]);
  });
});
