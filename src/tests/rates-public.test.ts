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
  RATES_PROJECTION_TIMEOUT_MS,
  RATES_STALE_MS,
  RATES_TIMEOUT_MS,
  fiscalDebtUrl,
  fredUrl,
  loadFedFundsTarget,
  loadGdpc1,
  loadM2sl,
  loadMarketableAvg,
  loadMspdFace,
  loadMspdMarketable,
  loadParCurve,
  loadT10yie,
  mspdFaceUrl,
  mspdMarketableUrl,
  nyfedEffrUrl,
  parCurveUrl,
  resetRatesCaches,
  splitCsv,
  type FetchImpl,
} from "$lib/server/rates-public";
import {
  somaBookYieldView,
  type SomaBookYieldWeeks,
} from "$lib/server/soma-book-yield";
import nyfed from "./fixtures/rates-nyfed-effr.json";
import fiscal from "./fixtures/rates-fiscal-debt.json";
import m2slCsv from "./fixtures/us-515/m2sl.csv?raw";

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
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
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
  delete process.env.FREE_RATES_TREASURY_URL;
  delete process.env.FREE_RATES_FRED_URL;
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
    expect(calls[0]).toBe(fiscalDebtUrl("2026-12-24"));
    expect(calls[0]).toContain("security_desc:eq:Total%20Marketable");
    expect(calls[0]).toContain("record_date:gte:2005-12-24");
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
    latestHoldings: null,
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

  test("the first chart still starts at 2019 when the series reaches further back", () => {
    const view = somaBookYieldView(
      WEEKS,
      "2026-12-23",
      [],
      [
        { date: "2006-11-30", pct: 4.9 },
        { date: "2018-12-31", pct: 2.6 },
        { date: "2019-01-31", pct: 2.572 },
        { date: "2026-11-30", pct: 3.63 },
      ]
    );
    expect(view?.marketable.map((p) => p.date)).toEqual([
      "2019-01-31",
      "2026-11-30",
    ]);
  });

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

/**
 * US-509: the two projection cards' sources, through the same cached
 * loader. Guardrail 4: every fetch is injected, so no test reaches the
 * outside sites.
 */
const MSPD_TABLE_3 = {
  data: [
    {
      record_date: "2026-10-31",
      security_class1_desc: "Notes",
      security_class2_desc: "912828ZQ6",
      issue_date: "2020-05-15",
      maturity_date: "2030-05-15",
      yield_pct: "0.7",
      issued_amt: "100",
      outstanding_amt: "400",
    },
    {
      record_date: "2026-11-30",
      security_class1_desc: "Notes",
      security_class2_desc: "912828ZQ6",
      issue_date: "2020-05-15",
      maturity_date: "2030-05-15",
      yield_pct: "0.7",
      issued_amt: "100",
      outstanding_amt: "500",
    },
  ],
  meta: { count: 2, "total-count": 2 },
};

const MSPD_TABLE_1 = {
  data: [
    {
      record_date: "2026-10-31",
      security_type_desc: "Marketable",
      security_class_desc: "Bills",
      total_mil_amt: "100.5",
    },
    {
      record_date: "2026-10-31",
      security_type_desc: "Marketable",
      security_class_desc: "Notes",
      total_mil_amt: "200",
    },
    {
      record_date: "2026-10-31",
      security_type_desc: "Marketable",
      security_class_desc: "Bonds",
      total_mil_amt: "300",
    },
    {
      record_date: "2026-11-30",
      security_type_desc: "Marketable",
      security_class_desc: "Bills",
      total_mil_amt: "100",
    },
    {
      record_date: "2026-11-30",
      security_type_desc: "Marketable",
      security_class_desc: "Notes",
      total_mil_amt: "200",
    },
  ],
  meta: { count: 5, "total-count": 5 },
};

const CURVE_CSV = [
  'Date,"1 Mo","1.5 Month","2 Mo","3 Mo","4 Mo","6 Mo","1 Yr","2 Yr","3 Yr","5 Yr","7 Yr","10 Yr","20 Yr","30 Yr"',
  "12/28/2026,4.36,4.45,4.49,4.50,4.57,4.64,4.75,4.85,4.85,,4.94,5.04,5.47,5.44",
  "12/24/2026,4.35,4.44,4.48,4.46,4.57,4.66,4.77,4.85,4.85,4.86,4.93,5.04,5.46,5.43",
].join("\n");

const T10YIE_CSV = [
  "observation_date,T10YIE",
  "2026-12-26,.",
  "2026-12-27,",
  "2026-12-28,2.17",
].join("\n");

const GDPC1_CSV = [
  "observation_date,GDPC1",
  "2025-07-01,24112.966",
  "2025-10-01,24125.479",
  "2026-01-01,24274.383",
  "2026-04-01,24408.011",
  "2026-07-01,24663.360",
].join("\n");

/** An injected fetch answering `bodies` by URL, with a status per URL. */
function stubFetchWithStatus(
  bodies: Record<string, { status: number; body: string }>
) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    const found = Object.entries(bodies).find(([key]) =>
      url.includes(key)
    )?.[1] ?? { status: 404, body: "no stub" };
    return {
      ok: found.status >= 200 && found.status < 300,
      status: found.status,
      headers: { get: () => null },
      text: async () => found.body,
    };
  }) as unknown as FetchImpl;
  return { calls, fetchImpl };
}

describe("loadMspdMarketable and loadMspdFace", () => {
  test("table_3 keeps only the latest record_date's rows", async () => {
    const { calls, fetchImpl } = stubFetch({
      mspd_table_3_market: JSON.stringify(MSPD_TABLE_3),
    });
    const mspd = await loadMspdMarketable(fetchImpl);
    expect(mspd?.recordDate).toBe("2026-11-30");
    expect(mspd?.rows).toHaveLength(1);
    expect(calls[0]).toBe(mspdMarketableUrl("2026-12-24"));
    expect(calls[0]).toContain("record_date:gte:2026-10-23");
  });

  test("table_1 sums Bills, Notes and Bonds per month, dropping a month without all three", async () => {
    const { calls, fetchImpl } = stubFetch({
      mspd_table_1: JSON.stringify(MSPD_TABLE_1),
    });
    expect(await loadMspdFace(fetchImpl)).toEqual([
      { month: "2026-10", face: 600.5e6 },
    ]);
    expect(calls[0]).toBe(mspdFaceUrl("2026-12-24"));
    expect(calls[0]).toContain("record_date:gte:2005-12-24");
  });

  test.each(["table_3", "table_1"])(
    "metric 3 (R10): a %s page cut short by paging is unavailable, never part of the data",
    async (table) => {
      const fixture = table === "table_3" ? MSPD_TABLE_3 : MSPD_TABLE_1;
      const cut = {
        ...fixture,
        meta: { count: fixture.data.length, "total-count": 99999 },
      };
      const { fetchImpl } = stubFetch({
        [`mspd_${table}`]: JSON.stringify(cut),
      });
      const load = table === "table_3" ? loadMspdMarketable : loadMspdFace;
      await expect(load(fetchImpl)).resolves.toBeNull();
    }
  );
});

describe("loadParCurve", () => {
  test("the newest row's yields map by header name; an empty cell is no yield, never 0", async () => {
    const { calls, fetchImpl } = stubFetch({
      "daily-treasury-rates.csv": CURVE_CSV,
    });
    const curve = await loadParCurve(fetchImpl);
    expect(curve?.date).toBe("2026-12-28");
    expect(curve?.yields["4w"]).toBe(4.36);
    expect(curve?.yields["6w"]).toBe(4.45);
    expect(curve?.yields["52w"]).toBe(4.75);
    expect(curve?.yields["10y"]).toBe(5.04);
    expect(curve?.yields).not.toHaveProperty("5y");
    expect(calls[0]).toBe(parCurveUrl(2026));
  });

  test("metric 3: on 2027-01-02 a 404 for 2027 reads 2026", async () => {
    vi.setSystemTime(new Date("2027-01-02T15:00:00Z"));
    const { calls, fetchImpl } = stubFetchWithStatus({
      "/2027/": { status: 404, body: "not found" },
      "/2026/": { status: 200, body: CURVE_CSV },
    });
    const curve = await loadParCurve(fetchImpl);
    expect(curve?.date).toBe("2026-12-28");
    expect(calls).toEqual([parCurveUrl(2027), parCurveUrl(2026)]);
  });

  test("metric 3 (R10): an empty 2027 file falls back, but a 5xx fails the load", async () => {
    vi.setSystemTime(new Date("2027-01-02T15:00:00Z"));
    const empty = stubFetchWithStatus({
      "/2027/": { status: 200, body: "  \n" },
      "/2026/": { status: 200, body: CURVE_CSV },
    });
    expect((await loadParCurve(empty.fetchImpl))?.date).toBe("2026-12-28");
    expect(empty.calls).toHaveLength(2);
    resetRatesCaches();
    const failing = stubFetchWithStatus({
      "/2027/": { status: 500, body: "error" },
      "/2026/": { status: 200, body: CURVE_CSV },
    });
    await expect(loadParCurve(failing.fetchImpl)).resolves.toBeNull();
    expect(failing.calls).toHaveLength(1);
  });
});

describe("loadT10yie and loadGdpc1", () => {
  const bodies = () => ({
    "id=T10YIE": T10YIE_CSV,
    "id=GDPC1": GDPC1_CSV,
  });

  test("the newest non-blank T10YIE value; a FRED '.' is never 0", async () => {
    const { calls, fetchImpl } = stubFetch(bodies());
    const series = await loadT10yie(fetchImpl);
    expect(series).toEqual([{ date: "2026-12-28", pct: 2.17 }]);
    expect(calls[0]).toBe(fredUrl("T10YIE"));
  });

  test("the quarterly GDPC1 values, oldest first", async () => {
    const { calls, fetchImpl } = stubFetch(bodies());
    const series = await loadGdpc1(fetchImpl);
    expect(series).toHaveLength(5);
    expect(series?.[0]).toEqual({ date: "2025-07-01", pct: 24112.966 });
    expect(series?.[4]).toEqual({ date: "2026-07-01", pct: 24663.36 });
    expect(calls[0]).toBe(fredUrl("GDPC1"));
  });
});

describe("loadM2sl", () => {
  test("US-515: the monthly M2 values, oldest first, in $ billions", async () => {
    const { calls, fetchImpl } = stubFetch({ "id=M2SL": m2slCsv });
    const series = await loadM2sl(fetchImpl);
    expect(series).toHaveLength(13);
    expect(series?.[0]).toEqual({ date: "2025-11-01", pct: 22253.2 });
    expect(series?.[12]).toEqual({ date: "2026-11-01", pct: 23623.4 });
    expect(calls[0]).toBe(fredUrl("M2SL"));
  });

  test("US-515: a failed read is null, never a throw", async () => {
    const fetchImpl = (async () => ({
      ok: false,
      status: 500,
      headers: { get: () => null },
      text: async () => "mock failure",
    })) as unknown as FetchImpl;
    await expect(loadM2sl(fetchImpl)).resolves.toBeNull();
  });
});

describe("splitCsv", () => {
  test("quotes, commas in quotes and CRLF", () => {
    expect(splitCsv('a,"b,c","d""e"\r\n1,2,3\n')).toEqual([
      ["a", "b,c", 'd"e'],
      ["1", "2", "3"],
    ]);
  });
});

describe("the projection timeout", () => {
  const hanging = () =>
    vi.fn(async () => new Promise(() => undefined)) as unknown as FetchImpl;

  test.each([
    [
      "loadMspdMarketable",
      () => loadMspdMarketable,
      "Fiscal Data MSPD table_3",
    ],
    ["loadMspdFace", () => loadMspdFace, "Fiscal Data MSPD table_1"],
    ["loadParCurve", () => loadParCurve, "Treasury par yield curve"],
    ["loadT10yie", () => loadT10yie, "FRED T10YIE"],
    ["loadGdpc1", () => loadGdpc1, "FRED GDPC1"],
    ["loadM2sl", () => loadM2sl, "FRED M2SL"],
  ])("%s waits 20 s, still pending at 5 s", async (_, get, name) => {
    const pending = get()(hanging());
    let settled = false;
    void pending.then(
      () => (settled = true),
      () => (settled = true)
    );
    await vi.advanceTimersByTimeAsync(RATES_TIMEOUT_MS);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(
      RATES_PROJECTION_TIMEOUT_MS - RATES_TIMEOUT_MS + 1
    );
    await expect(pending).resolves.toBeNull();
    expect(console.log).toHaveBeenCalledWith(
      `${name} not loaded:`,
      "timed out after 20000 ms"
    );
  });

  test.each([
    ["loadFedFundsTarget", () => loadFedFundsTarget, "NY Fed EFFR target"],
    [
      "loadMarketableAvg",
      () => loadMarketableAvg,
      "Fiscal Data Total Marketable",
    ],
  ])("%s still times out after 5 s", async (_, get, name) => {
    const pending = get()(hanging());
    await vi.advanceTimersByTimeAsync(RATES_TIMEOUT_MS + 1);
    await expect(pending).resolves.toBeNull();
    expect(console.log).toHaveBeenCalledWith(
      `${name} not loaded:`,
      "timed out after 5000 ms"
    );
  });
});

describe("guardrail 2: the new loaders share the cached loader", () => {
  const bodies = () => ({
    mspd_table_3_market: JSON.stringify(MSPD_TABLE_3),
    mspd_table_1: JSON.stringify(MSPD_TABLE_1),
    "daily-treasury-rates.csv": CURVE_CSV,
    "id=T10YIE": T10YIE_CSV,
    "id=GDPC1": GDPC1_CSV,
    "id=M2SL": m2slCsv,
  });

  test.each([
    ["loadMspdMarketable", () => loadMspdMarketable],
    ["loadMspdFace", () => loadMspdFace],
    ["loadParCurve", () => loadParCurve],
    ["loadT10yie", () => loadT10yie],
    ["loadGdpc1", () => loadGdpc1],
    ["loadM2sl", () => loadM2sl],
  ])("%s called twice makes one fetch", async (_, get) => {
    const { fetchImpl } = stubFetch(bodies());
    const counted = vi.fn(fetchImpl);
    const load = get();
    const first = await load(counted);
    expect(first).not.toBeNull();
    expect(await load(counted)).toBe(first);
    expect(counted).toHaveBeenCalledTimes(1);
  });

  test("a failed refetch serves the last good copy to 72 h, then nothing", async () => {
    const { fetchImpl } = stubFetch(bodies());
    const first = await loadParCurve(fetchImpl);
    expect(first).not.toBeNull();
    const failing = vi.fn(async () => {
      throw new Error("connection refused");
    }) as unknown as FetchImpl;
    vi.setSystemTime(NOW.getTime() + RATES_CACHE_MS + 1);
    expect(await loadParCurve(failing)).toBe(first);
    vi.setSystemTime(NOW.getTime() + RATES_STALE_MS + 1);
    await expect(loadParCurve(failing)).resolves.toBeNull();
  });

  test("FREE_RATES_TREASURY_URL and FREE_RATES_FRED_URL override the base, read when called", async () => {
    process.env.FREE_RATES_TREASURY_URL = "http://127.0.0.1:9/treasury/";
    process.env.FREE_RATES_FRED_URL = "http://127.0.0.1:9/fred/";
    const { calls, fetchImpl } = stubFetch({
      "/treasury/": CURVE_CSV,
      "/fred/": T10YIE_CSV,
    });
    expect(await loadParCurve(fetchImpl)).not.toBeNull();
    expect(await loadT10yie(fetchImpl)).not.toBeNull();
    expect(calls).toEqual([
      expect.stringMatching(
        /^http:\/\/127\.0\.0\.1:9\/treasury\/resource-center\//
      ),
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:9\/fred\/graph\//),
    ]);
  });
});
