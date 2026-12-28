/**
 * US-413: the market-price rule (bid/ask mid, else one side, else `price`)
 * lives in ledger-models' marketPriceDecimal (LM-632). ui-service only
 * calls it, so no source file outside the allow-list reads a price proto's
 * price, bid or ask field directly. Matches the call by identifier, so a
 * reformat does not break it.
 */
import fs from "fs";
import path from "path";
import { describe, expect, test } from "vitest";

const SRC = path.resolve("src");

/** Reads of PriceProto.price/bid/ask: `.getPrice(`, `.getBid?.(` and so on. */
const RAW_READ = /\.\s*get(Price|Bid|Ask)\s*(\?\.)?\s*\(/;

/** Files that read `getPrice()` on purpose, and why they are not market prices. */
const ALLOWED: Record<string, string> = {
  "src/lib/transactions.ts": "a trade's own price, not a market price",
  "src/lib/server/free-soma-coupon.ts":
    "they read a trade's own price, not a market price",
  "src/lib/free/samples/soma-coupon.ts":
    "they read a trade's own price, not a market price",
  "src/lib/fixings.ts":
    "published reference-rate fixings (RATE prices), never quoted as bid/ask",
  "src/routes/(authenticated)/data/cpi_index/+page.server.ts":
    "published CPI index levels, never quoted as bid/ask",
  // Runs in the /preview/positions-pnl browser bundle, and ledger-models'
  // Price wrapper (marketPriceDecimal) imports Security and its gRPC
  // client, which cannot load in a browser (500 on that page).
  "src/lib/preview/positionsPnlFixtures.ts":
    "design-preview fixtures that set `price` only; browser bundle",
};

/** The readers US-413 routed through marketPriceDecimal. */
const MARKET_READERS = [
  "src/lib/curvePrices.ts",
  "src/lib/server/closes.ts",
  // Passes marketPriceDecimal to $lib/positionPrice's formatPrice.
  "src/lib/positions.ts",
];

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    if (e.isDirectory())
      return full === path.join(SRC, "tests") ? [] : walk(full);
    return /\.(ts|svelte)$/.test(e.name) ? [full] : [];
  });
}

const rel = (file: string) =>
  path.relative(process.cwd(), file).split(path.sep).join("/");

describe("market prices are read only through marketPriceDecimal", () => {
  test("the pattern catches the forms a copy of the rule would use", () => {
    expect(RAW_READ.test("fromDecimalProto(p.getPrice())")).toBe(true);
    expect(RAW_READ.test("price.getPrice?.()")).toBe(true);
    expect(RAW_READ.test("p\n  .getBid()")).toBe(true);
    expect(RAW_READ.test("proto.getAsk ()")).toBe(true);
    expect(RAW_READ.test("response.getPriceResponseList()")).toBe(false);
    expect(RAW_READ.test("request.getPriceInput()")).toBe(false);
  });

  test("no source file outside the allow-list reads price, bid or ask", () => {
    const offenders = walk(SRC)
      .filter((f) => RAW_READ.test(fs.readFileSync(f, "utf8")))
      .map(rel)
      .filter((f) => !Object.prototype.hasOwnProperty.call(ALLOWED, f));
    expect(offenders).toEqual([]);
  });

  test("every allow-listed file still exists and still needs its entry", () => {
    for (const file of Object.keys(ALLOWED)) {
      expect(RAW_READ.test(fs.readFileSync(file, "utf8")), file).toBe(true);
    }
  });

  test("the market-price readers use marketPriceDecimal", () => {
    for (const file of MARKET_READERS) {
      // A call, or the reader passed as an argument; not just the import.
      expect(fs.readFileSync(file, "utf8"), file).toMatch(
        /\bmarketPriceDecimal\s*[(),]/
      );
    }
  });
});
