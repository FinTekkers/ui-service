/**
 * US-396 metric 3 and guardrails 3 and 4. /free/btc-vs-spy,
 * /free/tech-vs-sp500 and /free/sigma-moves (its chop panel too) load
 * every series through the one GetPriceSeries reader
 * ($lib/server/price-series): no page module imports fetchClosesByTicker
 * or $lib/server/closes, or calls Price.Search, so no page computes
 * returns from raw closes. ledger-models is a minimum version only, at
 * least the first release with LM-592. /free/etf stays off the new
 * reader; US-450 moved the AAPL homepage chart onto it.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const LOADERS = [
  "src/lib/server/free-btc-vs-spy.ts",
  "src/lib/server/free-tech-vs-sp500.ts",
  "src/lib/server/free-sigma.ts",
  "src/lib/server/free-chop.ts",
];
const PAGE_MODULES = [
  ...LOADERS,
  "src/routes/free/btc-vs-spy/+page.server.ts",
  "src/routes/free/tech-vs-sp500/+page.server.ts",
  "src/routes/free/sigma-moves/+page.server.ts",
  "src/routes/free/btc-vs-spy/+page.svelte",
  "src/routes/free/tech-vs-sp500/+page.svelte",
  "src/routes/free/sigma-moves/+page.svelte",
  "src/components/free/sigma/ChopPanel.svelte",
  "src/components/free/sigma/SigmaPanel.svelte",
  "src/components/free/btc/ReturnHistogram.svelte",
  "src/components/free/tech/DrawdownPanel.svelte",
];

/** Price.Search and the closes reader, by name: never a bare `.search(`. */
const BANNED: [string, RegExp][] = [
  ["fetchClosesByTicker", /\bfetchClosesByTicker\b/],
  ["$lib/server/closes", /["']\$lib\/server\/closes["']/],
  ["a relative closes import", /["'][^"']*\/closes(\.ts|\.js)?["']/],
  ["PriceClient", /\bPriceClient\b/],
  ["createPriceSearch", /\bcreatePriceSearch\b/],
  ["readAllPrices", /\breadAllPrices\b/],
  ["priceClient.search(", /\bpriceClient\.search\(/i],
  ["price_service_grpc_pb", /price_service_grpc_pb/],
];

const source = (file: string) => readFileSync(file, "utf8");

describe("metric 3: every series through the GetPriceSeries reader", () => {
  test.each(PAGE_MODULES)(
    "%s reads no closes and calls no Price.Search",
    (file) => {
      const text = source(file);
      for (const [name, pattern] of BANNED) {
        expect(text, `${file} uses ${name}`).not.toMatch(pattern);
      }
    }
  );

  test.each(LOADERS)("%s loads through $lib/server/price-series", (file) => {
    expect(source(file)).toMatch(
      /import \{[^}]*\bfetchPriceSeries\b[^}]*\} from "\$lib\/server\/price-series"/
    );
  });

  test("the sigma route shares one GetPriceSeries read between its panels", () => {
    expect(source("src/routes/free/sigma-moves/+page.server.ts")).toContain(
      "memoPriceSeries(fetchPriceSeries)"
    );
  });

  test("the reader itself calls Security.GetPriceSeries and no Price.Search", () => {
    const text = source("src/lib/server/price-series.ts");
    expect(text).toMatch(/\bgetPriceSeries\(/);
    for (const [name, pattern] of BANNED.filter(
      ([n]) => !n.includes("closes")
    )) {
      expect(text, name).not.toMatch(pattern);
    }
  });
});

describe("guardrail 3: ledger-models is a minimum version only", () => {
  const spec = (
    JSON.parse(source("package.json")) as {
      dependencies: Record<string, string>;
    }
  ).dependencies["@fintekkers/ledger-models"];

  test("starts with >=, with no upper bound, caret, tilde or exact version", () => {
    expect(spec).toMatch(/^>=\d+\.\d+\.\d+$/);
    expect(spec).not.toMatch(/[<^~]/);
  });

  test("the minimum carries LM-592 (first released in 1.1.105)", () => {
    const [major, minor, patch] = spec.slice(2).split(".").map(Number);
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(
      1 * 1e6 + 1 * 1e3 + 105
    );
  });
});

describe("guardrail 4: /free/etf is unchanged", () => {
  test("src/lib/server/free-etf.ts does not use the GetPriceSeries reader", () => {
    expect(source("src/lib/server/free-etf.ts")).not.toMatch(/price-series/);
  });
});

// US-450: the owner's ruling on open question 4. The AAPL homepage chart
// reads split-adjusted closes through the reader, never Price.Search.
describe("US-450: the AAPL homepage chart reads GetPriceSeries", () => {
  const chart = source("src/lib/server/homepage-chart.ts");

  test("it reads its closes with fetchCloseSeries, split-adjusted", () => {
    expect(chart).toMatch(/\bfetchCloseSeries\b/);
    expect(chart).toMatch(/["']\$lib\/server\/price-series["']/);
    expect(chart).toMatch(/"split-adjusted"/);
  });

  // It still imports securityIdByTicker from $lib/server/closes.
  const PRICE_SEARCH = BANNED.filter(([name]) => !/closes/.test(name));

  test.each(PRICE_SEARCH)("it never uses %s", (_, pattern) => {
    expect(chart).not.toMatch(pattern);
  });
});

// US-458: /free/ant-vs-big-tech reads its closes through the reader,
// split-adjusted, and Price.Search only for the owner's intraday prices
// (23 Dec 2026), never a close.
describe("US-458: /free/ant-vs-big-tech's closes come from GetPriceSeries", () => {
  const loader = source("src/lib/server/free-ant-vs-big-tech.ts");
  const route = source("src/routes/free/ant-vs-big-tech/+page.server.ts");
  const page = source("src/routes/free/ant-vs-big-tech/+page.svelte");

  test("closes only through fetchCloseSeries, split-adjusted", () => {
    expect(loader).toMatch(
      /import \{[^}]*\bfetchCloseSeries\b[^}]*\} from "\$lib\/server\/price-series"/
    );
    const views = [...loader.matchAll(/fetchCloseSeries\([^)]*?"([a-z-]+)"/g)];
    expect(views.length).toBeGreaterThanOrEqual(1);
    for (const [, view] of views) expect(view).toBe("split-adjusted");
    expect(loader).not.toMatch(/"as-traded"/);
  });

  test("readAllPrices is called only with PriceKindProto.INTRADAY, and only INTRADAY rows are kept", () => {
    const calls = [...loader.matchAll(/readAllPrices\(([\s\S]*?)\);/g)];
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatch(/\[PriceKindProto\.INTRADAY\]\s*$/);
    expect(loader).toMatch(
      /getPriceKind\(\) !== PriceKindProto\.INTRADAY\) continue/
    );
  });

  test("fetchClosesByTicker is never called, and the route and page read nothing themselves", () => {
    expect(loader).not.toMatch(/\bfetchClosesByTicker\b/);
    for (const text of [route, page]) {
      for (const [name, pattern] of BANNED) {
        expect(text, name).not.toMatch(pattern);
      }
    }
  });
});
