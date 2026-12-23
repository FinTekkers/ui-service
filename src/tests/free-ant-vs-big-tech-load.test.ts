/**
 * US-458 metric 3 and guardrails 1 and 3: /free/ant-vs-big-tech's server
 * load with fake reads. Companies are read over exactly [base, SPY's
 * latest close]; intraday requests ask for INTRADAY and anything else that
 * comes back is dropped; the key is only ever sent to the reads; an unset
 * key, or a failed SPY read, says Unavailable; a failed company or
 * intraday read only loses that row or today's prices.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { ALL_COMPANIES, type Close } from "$lib/free/antVsBigTech";
import {
  loadFreeAntVsBigTech,
  readIntraday,
  type AntVsBigTechDeps,
} from "$lib/server/free-ant-vs-big-tech";
import type { CloseDateRange, PriceSearch } from "$lib/server/closes";
import { QueryPriceResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js";
import price_kind_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_kind_pb.js";
import { DEC_DAYS, MOVES, fixtureCloses } from "./helpers/antVsBigTech";
import { row } from "./helpers/fakePriceSearch";

const { PriceKindProto } = price_kind_pkg;

const KEY = "sk-us458-server-only";
const NOW = new Date("2026-12-23T19:00:00Z");
const AT = Date.parse("2026-12-23T18:14:10Z");

interface Calls {
  closes: { id: string; range: CloseDateRange; key: string }[];
  intraday: string[];
  keys: string[];
}

function fakeDeps(
  options: {
    intraday?: boolean;
    failIntraday?: string;
    failCloses?: string;
    closes?: Record<string, Close[]>;
  } = {}
): { deps: AntVsBigTechDeps; calls: Calls } {
  const all = options.closes ?? fixtureCloses(DEC_DAYS);
  const calls: Calls = { closes: [], intraday: [], keys: [] };
  const deps: AntVsBigTechDeps = {
    securityIdByTicker: async (ticker, key) => {
      calls.keys.push(key);
      return `id-${ticker}`;
    },
    fetchCloseSeries: async (id, view, key, range) => {
      expect(view).toBe("split-adjusted");
      calls.closes.push({ id, range, key });
      const ticker = id.slice(3);
      if (ticker === options.failCloses) throw new Error("read failed");
      return all[ticker].filter(
        (c) => c.date >= range.start && c.date <= range.end
      );
    },
    readIntraday: async (id, key) => {
      calls.keys.push(key);
      calls.intraday.push(id);
      const ticker = id.slice(3);
      if (ticker === options.failIntraday) throw new Error("search failed");
      if (!options.intraday) return [];
      const last = all[ticker][all[ticker].length - 1].close;
      return [
        { at: AT - 3_600_000, value: last },
        { at: AT, value: last * (1 - MOVES[ticker]) },
      ];
    },
  };
  return { deps, calls };
}

describe("loadFreeAntVsBigTech", () => {
  test("closes only: SPY a little longer, then each company over exactly [base, latest close]", async () => {
    const { deps, calls } = fakeDeps();
    const page = await loadFreeAntVsBigTech(KEY, null, deps, NOW);
    if (!page.ok) throw new Error(page.message);
    expect(page.today).toBeNull();
    expect(page.covered).toEqual({ from: "2026-12-15", to: "2026-12-22" });
    const spy = calls.closes.filter((c) => c.id === "id-SPY");
    expect(spy).toHaveLength(1);
    expect(spy[0].range.end).toBe("2026-12-23");
    expect(spy[0].range.start <= "2026-12-15").toBe(true);
    const others = calls.closes.filter((c) => c.id !== "id-SPY");
    expect(others.map((c) => c.id).sort()).toEqual(
      ALL_COMPANIES.filter((c) => c.ticker !== "SPY")
        .map((c) => `id-${c.ticker}`)
        .sort()
    );
    // Ending on the latest close anchors each split-adjusted series there.
    for (const c of others) {
      expect(c.range).toEqual({ start: "2026-12-15", end: "2026-12-22" });
    }
    expect(calls.intraday).toHaveLength(12);
  });

  test("with all twelve intraday prices: the last day is today's, labelled as of", async () => {
    const { deps, calls } = fakeDeps({ intraday: true });
    const page = await loadFreeAntVsBigTech(KEY, "1w", deps, NOW);
    if (!page.ok) throw new Error(page.message);
    expect(page.today).toEqual({
      date: "2026-12-23",
      time: "1:14 pm ET",
      label: "1:14 pm ET, 23 Dec",
    });
    expect(page.covered).toEqual({ from: "2026-12-16", to: "2026-12-23" });
    for (const c of calls.closes.filter((c) => c.id !== "id-SPY")) {
      expect(c.range).toEqual({ start: "2026-12-16", end: "2026-12-22" });
    }
    const ant = page.rows.find((r) => r.ticker === "ANT");
    expect(ant?.avgMove).toBeCloseTo(0.045, 12);
  });

  test("one failed intraday read: closes only, no as-of label", async () => {
    const { deps } = fakeDeps({ intraday: true, failIntraday: "MU" });
    const page = await loadFreeAntVsBigTech(KEY, "1w", deps, NOW);
    expect(page.ok && page.today).toBeNull();
  });

  test("one failed company read: only that row is Not available yet", async () => {
    const { deps } = fakeDeps({ failCloses: "AVGO" });
    const page = await loadFreeAntVsBigTech(KEY, "1w", deps, NOW);
    if (!page.ok) throw new Error(page.message);
    expect(page.rows.filter((r) => !r.available).map((r) => r.ticker)).toEqual([
      "AVGO",
    ]);
    expect(page.average).toBeCloseTo((0.25 - MOVES.AVGO) / 9, 12);
  });

  test("a failed SPY read, or too little SPY history, is Unavailable", async () => {
    const { deps } = fakeDeps({ failCloses: "SPY" });
    const page = await loadFreeAntVsBigTech(KEY, "1w", deps, NOW);
    expect(page).toEqual({
      ok: false,
      message:
        "Unavailable: the price service could not be read (read failed).",
      range: expect.objectContaining({ id: "1w" }),
    });
    const short = await loadFreeAntVsBigTech(KEY, "3m", fakeDeps().deps, NOW);
    expect(short.ok).toBe(false);
    expect(!short.ok && short.message).toBe(
      "Unavailable: not enough SPY history for the last 3 months."
    );
  });

  test("no key: Unavailable, with no read", async () => {
    const { deps, calls } = fakeDeps();
    for (const key of [undefined, ""]) {
      expect(await loadFreeAntVsBigTech(key, "ytd", deps, NOW)).toEqual({
        ok: false,
        message: "Unavailable: price data is not configured on this server.",
        range: expect.objectContaining({ id: "ytd" }),
      });
    }
    expect(calls.closes).toEqual([]);
    expect(calls.keys).toEqual([]);
  });

  test("the key goes to every read and never into the page data", async () => {
    const { deps, calls } = fakeDeps({ intraday: true });
    const page = await loadFreeAntVsBigTech(KEY, "1w", deps, NOW);
    expect(page.ok).toBe(true);
    expect(JSON.stringify(page)).not.toContain(KEY);
    expect(new Set([...calls.keys, ...calls.closes.map((c) => c.key)])).toEqual(
      new Set([KEY])
    );
  });

  test("a bad range is 1 week, not an error", async () => {
    const page = await loadFreeAntVsBigTech(KEY, "abc", fakeDeps().deps, NOW);
    expect(page.ok && page.range.id).toBe("1w");
  });
});

describe("readIntraday", () => {
  const UUID = "4f9b8c3e-1a2b-4c5d-8e9f-0a1b2c3d4e5f";

  function priceRow(at: number, value: string, kind: number, id: number) {
    const r = row(Math.floor(at / 1000), value, id);
    r.proto.setPriceKind(kind);
    return r.proto;
  }

  test("asks for INTRADAY over the last 7 days, and keeps only INTRADAY rows", async () => {
    const requests: {
      kinds: number[];
      start: number | undefined;
      limit: number;
    }[] = [];
    const search: PriceSearch = async (request) => {
      requests.push({
        kinds: request.getPriceKindsList(),
        start: request.getDateRange()?.getStart()?.getTimestamp()?.getSeconds(),
        limit: request.getLimit(),
      });
      // A service that ignores price_kinds: closes come back too.
      return [
        new QueryPriceResponseProto().setPriceResponseList([
          priceRow(AT, "151.66", PriceKindProto.INTRADAY, 1),
          priceRow(AT - 86_400_000, "148.5", PriceKindProto.CLOSE, 2),
          priceRow(AT - 60_000, "150", PriceKindProto.UNKNOWN_PRICE_KIND, 3),
          priceRow(AT - 120_000, "150.25", PriceKindProto.INTRADAY, 4),
        ]),
      ];
    };
    const rows = await readIntraday(search, UUID, NOW);
    expect(requests.length).toBeGreaterThanOrEqual(1);
    for (const r of requests) {
      expect(r.kinds).toEqual([PriceKindProto.INTRADAY]);
      expect(r.start).toBe(Math.floor(NOW.getTime() / 1000) - 7 * 86_400);
      expect(r.limit).toBeGreaterThan(0);
    }
    expect(rows.sort((a, b) => a.at - b.at)).toEqual([
      { at: AT - 120_000, value: 150.25 },
      { at: AT, value: 151.66 },
    ]);
  });
});

describe("guardrail 1: split-adjusted closes meet raw intraday prices", () => {
  // NVDA's 10-for-1 split on 10 Jun 2024, both views read once through
  // the broker (read-only). A series read to a date is anchored there:
  // its last split-adjusted close is the raw close, so a raw intraday
  // price after it is on the same basis.
  const fixture = JSON.parse(
    readFileSync("src/tests/fixtures/ant-vs-big-tech-nvda-split.json", "utf8")
  ) as Record<"split-adjusted" | "as-traded", [string, number][]>;

  test("the last split-adjusted close equals the raw close; before the split they differ", () => {
    const adjusted = fixture["split-adjusted"];
    const raw = fixture["as-traded"];
    expect(adjusted[adjusted.length - 1]).toEqual(raw[raw.length - 1]);
    expect(raw[0][1] / adjusted[0][1]).toBeCloseTo(10, 6);
  });
});
