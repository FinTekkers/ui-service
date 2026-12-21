/**
 * US-396 metric 3 and guardrails 3 and 4. /free/btc-vs-spy,
 * /free/tech-vs-sp500 and /free/sigma-moves (its chop panel too) load
 * every series through the one GetPriceSeries reader
 * ($lib/server/price-series): no page module imports fetchClosesByTicker
 * or $lib/server/closes, or calls Price.Search, so no page computes
 * returns from raw closes. ledger-models is a minimum version only, at
 * least the first release with LM-592. /free/etf and the AAPL homepage
 * chart stay off the new reader until the owner rules (open question 4).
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

describe("guardrail 4: /free/etf and the AAPL homepage chart are unchanged", () => {
  test.each(["src/lib/server/free-etf.ts", "src/lib/server/homepage-chart.ts"])(
    "%s does not use the GetPriceSeries reader",
    (file) => {
      expect(source(file)).not.toMatch(/price-series/);
    }
  );

  test("the homepage chart still reads its closes with fetchClosesByTicker", () => {
    expect(source("src/lib/server/homepage-chart.ts")).toMatch(
      /\bfetchClosesByTicker\b/
    );
  });
});
