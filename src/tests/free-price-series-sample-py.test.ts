/**
 * US-422 metric 4: the Python samples /free/btc-vs-spy, /free/tech-vs-sp500
 * and /free/sigma-moves show (src/lib/free/samples/<page>.py) make the
 * loaders' calls, so each must name Security.GetPriceSeries and its
 * service, the loader's tickers (one EXCH_TICKER search each), both bases
 * and the range priceSeriesRequest() is given: btc-vs-spy from
 * fetchRange(asOf).start, the others from FULL_HISTORY_START, both to
 * today in UTC. The check reads values (string literals, enum names, the
 * calls) with comments dropped, never layout or quote style, so a reformat
 * can't break it.
 *
 * Guardrails: the key comes from $FINTEKKERS_API_KEY only and no print
 * touches it; no write call and no gRPC import; and the sample stops at
 * the points, each basis's [(date, value)] by name, with no drawdown, σ,
 * chop, ratio or alignment.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { BTC_TICKER, SPY_TICKER, fetchRange } from "$lib/free/btcVsSpy";
import { MARKET_TICKER, TECH_TICKER } from "$lib/free/techVsSp500";
import { SIGMA_TICKERS } from "$lib/free/sigma";
import { BASIS_PROTO, FULL_HISTORY_START } from "$lib/server/price-series";
import { PriceSeriesBasisProto } from "./fixtures/price-series/samples";

/** Each page: the tickers its loader reads and the start of its range. */
const PAGES = {
  "btc-vs-spy": {
    tickers: [BTC_TICKER, SPY_TICKER],
    start: fetchRange("2026-12-22").start,
  },
  "tech-vs-sp500": {
    tickers: [TECH_TICKER, MARKET_TICKER],
    start: FULL_HISTORY_START,
  },
  "sigma-moves": {
    tickers: SIGMA_TICKERS.map((t) => t.ticker),
    start: FULL_HISTORY_START,
  },
} as const;

type Page = keyof typeof PAGES;

/** The bases priceSeriesRequest() asks for, as enum names. */
const BASIS_NAMES = [BASIS_PROTO.price, BASIS_PROTO.total].map(
  (value) =>
    Object.keys(PriceSeriesBasisProto).find(
      (name) =>
        PriceSeriesBasisProto[name as keyof typeof PriceSeriesBasisProto] ===
        value
    ) ?? String(value)
);

/** Python source split into its string literals' contents and its code,
 * with strings blanked and comments dropped. Enough for these files: no
 * triple-quoted strings. An f-string's text is kept as a string. */
function lex(source: string): { strings: string[]; code: string } {
  const strings: string[] = [];
  let code = "";
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "#") {
      while (i < source.length && source[i] !== "\n") i++;
      code += "\n";
    } else if (c === '"' || c === "'") {
      let text = "";
      for (i++; i < source.length && source[i] !== c; i++) {
        if (source[i] === "\\") i++;
        text += source[i];
      }
      strings.push(text);
      code += '""';
    } else {
      code += c;
    }
  }
  return { strings, code };
}

/** The text inside the brackets of `NAME = [...]`, or "". */
function listOf(source: string, name: string): string {
  return (
    new RegExp(`\\b${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(source)?.[1] ?? ""
  );
}

/** Each `print(...)` call's arguments, to one level of nesting. */
function printArgs(code: string): string[] {
  return [...code.matchAll(/\bprint\s*\(((?:[^()]|\([^()]*\))*)\)/g)].map(
    (m) => m[1]
  );
}

/** Calls whose name says they write. QuerySecurityRequest's
 * create_query_request only builds a search. */
function writeCalls(code: string): string[] {
  return [...code.matchAll(/([A-Za-z_]\w*)\s*\(/g)]
    .map(([, name]) => name)
    .filter(
      (name) =>
        /^(create|update|delete|upsert|insert|remove|validate)/i.test(name) &&
        name !== "create_query_request"
    );
}

/** What `source` gets wrong for `page`; [] when nothing. */
function problems(page: Page, source: string): string[] {
  const { tickers, start } = PAGES[page];
  const { strings, code } = lex(source);
  const out: string[] = [];
  const need = (ok: boolean, what: string) => ok || out.push(what);

  // The RPC and its service: one search per ticker, then GetPriceSeries.
  need(source.includes("Security.GetPriceSeries"), "Security.GetPriceSeries");
  const services = [...new Set(code.match(/\b\w+Service\b/g))].sort();
  need(
    JSON.stringify(services) === JSON.stringify(["SecurityService"]),
    `services ${services.join(", ")}`
  );
  need(/\.search\s*\(/.test(code), ".search(");
  need(/\.get_price_series\s*\(/.test(code), ".get_price_series(");
  need(
    code.includes("IdentifierTypeProto.EXCH_TICKER"),
    "IdentifierTypeProto.EXCH_TICKER"
  );
  need(code.includes("FieldProto.IDENTIFIER"), "FieldProto.IDENTIFIER");

  // The loader's tickers, in its order.
  const listed = lex(listOf(source, "TICKERS")).strings;
  need(
    JSON.stringify(listed) === JSON.stringify(tickers),
    `tickers ${tickers.join(",")}`
  );

  // Both bases, as priceSeriesRequest() asks.
  const bases = [
    ...listOf(code, "BASES").matchAll(/\bPriceSeriesBasisProto\.([A-Z_]+)\b/g),
  ].map((m) => m[1]);
  need(
    JSON.stringify(bases) === JSON.stringify(BASIS_NAMES),
    `bases ${BASIS_NAMES.join(",")}`
  );

  // The range: the loader's start, to today in UTC.
  need(
    lex(/\bSTART\s*=\s*(["'][^"']*["'])/.exec(source)?.[1] ?? "").strings[0] ===
      start,
    `start ${start}`
  );
  need(/date\.fromisoformat\(\s*START\s*\)/.test(code), "start sent");
  need(
    /datetime\.now\(\s*timezone\.utc\s*\)\.date\(\)/.test(code) &&
      !/date\.today\(|datetime\.now\(\s*\)|datetime\.today\(/.test(code),
    "end today in UTC"
  );

  // The points, by basis name, as (date, value) pairs.
  need(
    /PriceSeriesBasisProto\.Name\(\s*series\.basis\s*\)/.test(code),
    "points by basis name"
  );
  need(
    /deserialize\(\s*point\.date\s*\)\s*,\s*ProtoSerializationUtil\.deserialize\(\s*point\.value\s*\)/.test(
      code
    ),
    "(date, value) points"
  );

  // Stops at the points.
  need(
    !/drawdown|sigma|σ|chop|ratio|align|numpy|pandas|statistics|math/i.test(
      code
    ) && !/[^/]\/[^/]/.test(code),
    "stops at the points"
  );

  // The key, from the environment only, and never printed.
  need(
    /os\.environ\.get\(\s*["']FINTEKKERS_API_KEY["']\s*\)/.test(source) &&
      (code.match(/\benviron\b/g) ?? []).length === 1,
    "os.environ.get(FINTEKKERS_API_KEY) only"
  );
  need(strings.includes("FINTEKKERS_API_KEY"), "FINTEKKERS_API_KEY");
  need(
    printArgs(code).every((args) => !/environ|api_key|key\b/i.test(args)),
    "no print of the key"
  );
  need(!/\bgrpc\b|_pb2_grpc|credentials/.test(code), "no gRPC");
  const writes = writeCalls(code);
  need(writes.length === 0, `no write calls (${writes.join(", ")})`);
  return out;
}

describe.each(Object.keys(PAGES) as Page[])(
  "/free/%s Python sample",
  (page) => {
    const sample = path.resolve(`src/lib/free/samples/${page}.py`);
    const source = readFileSync(sample, "utf8");
    const { tickers, start } = PAGES[page];

    test("names GetPriceSeries, its service, the loader's tickers, bases and range; reads $FINTEKKERS_API_KEY and writes nothing", () => {
      expect(problems(page, source)).toEqual([]);
    });

    test("still passes reformatted: other quotes, wrapped lists, trailing commas", () => {
      const reformatted = source.replace(/"/g, "'").replace(
        /\[([^[\]]*)\]/g,
        (_, inner: string) =>
          `[\n${inner
            .split(/,\s*/)
            .filter((item) => item.trim())
            .map((item) => `    ${item.trim()},\n`)
            .join("")}]`
      );
      expect(reformatted).not.toBe(source);
      expect(problems(page, reformatted)).toEqual([]);
    });

    test("fails on another ticker order or ticker (negative control)", () => {
      const swapped = source.replace(
        `["${tickers[0]}", "${tickers[1]}"]`,
        `["${tickers[1]}", "${tickers[0]}"]`
      );
      expect(swapped).not.toBe(source);
      expect(problems(page, swapped)).toEqual([
        expect.stringMatching(/^tickers /),
      ]);
    });

    test("fails on another start date (negative control)", () => {
      const broken = source.replace(`"${start}"`, `"2000-01-01"`);
      expect(broken).not.toBe(source);
      expect(problems(page, broken)).toEqual([`start ${start}`]);
    });

    test("fails on today in local time (negative control)", () => {
      const broken = source.replace(
        "datetime.now(timezone.utc).date()",
        "date.today()"
      );
      expect(broken).not.toBe(source);
      expect(problems(page, broken)).toEqual(["end today in UTC"]);
    });

    test("fails on one basis only (negative control)", () => {
      const broken = source.replace(
        ", PriceSeriesBasisProto.TOTAL_RETURN]",
        "]"
      );
      expect(broken).not.toBe(source);
      expect(problems(page, broken)).toEqual([
        expect.stringMatching(/^bases /),
      ]);
    });

    test("fails when it computes past the points (negative control)", () => {
      const broken = `${source}\nratio = results["${tickers[0]}"] / results["${tickers[1]}"]\n`;
      expect(problems(page, broken)).toEqual(["stops at the points"]);
    });

    test("fails when it prints the key (negative control)", () => {
      const broken = `${source}\nprint(os.environ.get("FINTEKKERS_API_KEY"))\n`;
      expect(problems(page, broken)).toEqual([
        "os.environ.get(FINTEKKERS_API_KEY) only",
        "no print of the key",
      ]);
    });

    test("fails on a write call (negative control)", () => {
      const broken = `${source}\nSecurityService().create_or_update(request)\n`;
      expect(problems(page, broken)).toEqual([
        "no write calls (create_or_update)",
      ]);
    });

    test("fails when a value is only in a comment (negative control)", () => {
      const broken = source.replace(
        '"FINTEKKERS_API_KEY"',
        '"API_KEY"  # FINTEKKERS_API_KEY'
      );
      expect(broken).not.toBe(source);
      expect(problems(page, broken)).toEqual([
        "os.environ.get(FINTEKKERS_API_KEY) only",
        "FINTEKKERS_API_KEY",
      ]);
    });

    const python = spawnSync("python3", ["--version"]).status === 0;
    test.skipIf(!python)("compiles as Python (no .pyc written)", () => {
      const run = spawnSync(
        "python3",
        [
          "-c",
          "import sys; compile(open(sys.argv[1]).read(), sys.argv[1], 'exec')",
          sample,
        ],
        { encoding: "utf8" }
      );
      expect(run.stderr).toBe("");
      expect(run.status).toBe(0);
    });
  }
);
