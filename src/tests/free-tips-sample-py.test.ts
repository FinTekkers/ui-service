/**
 * US-423: /free/tips's Python sample (src/lib/free/samples/tips.py) makes
 * the page's calls, so it must name the values src/lib/free/requests/tips.ts
 * holds: the three services and their read methods, the CUSIP search, the
 * TIPS price read's limit (and a stop when it comes back full), the CPI-U
 * series, months m-3 and m-2, the month windows, the PRICE_HORIZON_MAX read
 * and Treasury's fill, each valuation's measures, the face and the
 * projection's assumed inflation rate, and $FINTEKKERS_API_KEY. The check
 * reads values (string and number literals, enum names, bracketed lists)
 * with comments dropped, never layout or quote style. It also allows no
 * write call, no gRPC import and no 7-day price pick.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  ACCRUAL_MEASURE_NAMES,
  CPI_CHANGE_HORIZON,
  CPI_READING_LAGS,
  CPI_SERIES_ASSET_CLASS,
  CPI_SERIES_IDENTIFIER_TYPE,
  CPI_SERIES_PRODUCT_TYPE,
  CPI_U_NSA_SERIES_ID,
  CPI_YEAR_AGO_FILLS,
  MAIN_MEASURE_NAMES,
  PRICE_SEARCH_LIMIT,
  PROJECTION_MEASURE_NAMES,
  TIPS_CUSIP,
  TIPS_IDENTIFIER_TYPE,
} from "$lib/free/requests/tips";

const SAMPLE = path.resolve("src/lib/free/samples/tips.py");

/** Python source split into its string literals' contents and its code,
 * with strings blanked and comments dropped. Enough for this file: no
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

/** Each `..._MEASURES = [...]` list's `MeasureProto.NAME`s, as names
 * joined by commas. (The position's DIRECTED_QUANTITY is not a request
 * measure.) */
function measureLists(code: string): string[] {
  const out: string[] = [];
  for (const [, inner] of code.matchAll(/\b\w*MEASURES\s*=\s*\[([^[\]]*)\]/g)) {
    const names = [...inner.matchAll(/\bMeasureProto\.([A-Z0-9_]+)\b/g)].map(
      (m) => m[1]
    );
    if (names.length) out.push(names.join(","));
  }
  return out.sort();
}

/** Calls whose name says they write. create_query_request and
 * create_search_request only build a search. */
function writeCalls(code: string): string[] {
  return [...code.matchAll(/([A-Za-z_]\w*)\s*\(/g)]
    .map(([, name]) => name)
    .filter(
      (name) =>
        /^(create|update|delete|upsert|insert|remove|validate)/i.test(name) &&
        !["create_query_request", "create_search_request"].includes(name)
    );
}

/** The module's lists, as the sample must hold them. */
const MEASURE_LISTS = [
  MAIN_MEASURE_NAMES,
  ACCRUAL_MEASURE_NAMES,
  PROJECTION_MEASURE_NAMES,
]
  .map((names) => names.join(","))
  .sort();

/** What `source` gets wrong against the request module; [] when nothing. */
function problems(source: string): string[] {
  const { strings, code } = lex(source);
  const out: string[] = [];
  const need = (ok: boolean, what: string) => ok || out.push(what);

  // The services and their read-only methods.
  const services = [...new Set(code.match(/\b\w+Service\b/g))].sort();
  need(
    JSON.stringify(services) ===
      JSON.stringify(["PriceService", "SecurityService", "ValuationService"]),
    `services ${services.join(", ")}`
  );
  need(
    /securities\.search\s*\(\s*QuerySecurityRequest\.create_query_request\(/.test(
      code
    ),
    "SecurityService search"
  );
  need(
    /prices\.search\s*\(\s*QueryPriceRequest\.create_search_request\(/.test(
      code
    ),
    "PriceService search"
  );
  need(
    /\.RunValuation\s*\(\s*ValuationRequests\.typed\(/.test(code),
    "RunValuation"
  );

  // The security search: the CUSIP, as a CUSIP identifier.
  need(strings.includes(TIPS_CUSIP), TIPS_CUSIP);
  need(
    code.includes(`IdentifierTypeProto.${TIPS_IDENTIFIER_TYPE}`),
    `IdentifierTypeProto.${TIPS_IDENTIFIER_TYPE}`
  );
  need(code.includes("FieldProto.IDENTIFIER"), "FieldProto.IDENTIFIER");

  // The TIPS price read: one read of PRICE_SEARCH_LIMIT rows, and a stop
  // when it comes back full.
  const limit = /\bPRICE_LIMIT\s*=\s*([\d_]+)/.exec(code)?.[1];
  need(
    Number(limit?.replace(/_/g, "")) === PRICE_SEARCH_LIMIT,
    `limit ${PRICE_SEARCH_LIMIT}`
  );
  need(/\blimit\s*=\s*PRICE_LIMIT\b/.test(code), "limit sent");
  need(/len\(\s*\w+\s*\)\s*>=\s*PRICE_LIMIT/.test(code), "full read stops");

  // CPI-U: the series, months m-3 and m-2 as date windows, every month
  // with PRICE_HORIZON_MAX, and Treasury's fill.
  need(strings.includes(CPI_U_NSA_SERIES_ID), CPI_U_NSA_SERIES_ID);
  need(strings.includes(CPI_SERIES_ASSET_CLASS), CPI_SERIES_ASSET_CLASS);
  need(code.includes("FieldProto.ASSET_CLASS"), "FieldProto.ASSET_CLASS");
  need(
    code.includes(`ProductTypeProto.${CPI_SERIES_PRODUCT_TYPE}`),
    `ProductTypeProto.${CPI_SERIES_PRODUCT_TYPE}`
  );
  need(
    code.includes(`IdentifierTypeProto.${CPI_SERIES_IDENTIFIER_TYPE}`),
    `IdentifierTypeProto.${CPI_SERIES_IDENTIFIER_TYPE}`
  );
  const lags = /\bCPI_LAGS\s*=\s*\[([^\]]*)\]/.exec(code)?.[1] ?? "";
  need(
    JSON.stringify(
      lags
        .split(",")
        .map((n) => Number(n.trim()))
        .filter(Boolean)
    ) === JSON.stringify([...CPI_READING_LAGS]),
    `lags ${CPI_READING_LAGS.join(",")}`
  );
  need(/\bdate_range\s*=\s*window\b/.test(code), "date_range sent");
  need(
    new RegExp(`\\bhorizon\\s*=\\s*${CPI_CHANGE_HORIZON}\\b`).test(code),
    `horizon ${CPI_CHANGE_HORIZON}`
  );
  const fills = /TREASURY_FILLS\s*=\s*\{([^}]*)\}/.exec(source)?.[1] ?? "";
  need(
    JSON.stringify(lex(fills).strings) ===
      JSON.stringify(Object.entries(CPI_YEAR_AGO_FILLS).flat()),
    "Treasury fills"
  );

  // The valuations: each call's measures, the face, the projection's rate.
  const lists = measureLists(code);
  need(
    JSON.stringify(lists) === JSON.stringify(MEASURE_LISTS),
    `measure lists ${MEASURE_LISTS.join(" | ")}`
  );
  need(code.includes("MeasureProto.DIRECTED_QUANTITY"), "DIRECTED_QUANTITY");
  need(
    /tips\.assumed_inflation_rate\.CopyFrom\(/.test(code) &&
      /value\(\s*PROJECTION_MEASURES\s*,\s*inflation_rate\s*\)/.test(code),
    "assumed inflation rate"
  );

  // The key, from the environment only; no 7-day pick.
  need(strings.includes("FINTEKKERS_API_KEY"), "FINTEKKERS_API_KEY");
  need(!/\bgrpc\b|_pb2_grpc|credentials/.test(code), "no gRPC");
  need(!/days\s*=\s*7\b|LOOKBACK/.test(code), "no 7-day pick");
  const writes = writeCalls(code);
  need(writes.length === 0, `no write calls (${writes.join(", ")})`);
  return out;
}

const source = readFileSync(SAMPLE, "utf8");

describe("TIPS Python sample (samples/tips.py)", () => {
  test("names the request module's values, reads $FINTEKKERS_API_KEY and writes nothing", () => {
    expect(problems(source)).toEqual([]);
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
    expect(problems(reformatted)).toEqual([]);
  });

  test("fails when a call drops a measure (negative control)", () => {
    const broken = source.replace("MeasureProto.MARKET_VALUE, ", "");
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([
      expect.stringMatching(/^measure lists /),
    ]);
  });

  test("fails when the CUSIP changes (negative control)", () => {
    const broken = source.replace('"91282CPU9"', '"91282CPU8"');
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([TIPS_CUSIP]);
  });

  test("fails when a CPI-U lag changes (negative control)", () => {
    const broken = source.replace("CPI_LAGS = [3, 2]", "CPI_LAGS = [3, 1]");
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual(["lags 3,2"]);
  });

  test("fails when a full price read does not stop (negative control)", () => {
    const broken = source.replace(">= PRICE_LIMIT", "> PRICE_LIMIT");
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual(["full read stops"]);
  });

  test("fails on a write call (negative control)", () => {
    const broken = `${source}\nPriceService().create_or_update(request)\n`;
    expect(problems(broken)).toEqual(["no write calls (create_or_update)"]);
  });

  test("fails when a value is only in a comment (negative control)", () => {
    const broken = source.replace(
      'CUSIP = "91282CPU9"',
      'CUSIP = "TIPS"  # "91282CPU9"'
    );
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([TIPS_CUSIP]);
  });

  const python = spawnSync("python3", ["--version"]).status === 0;
  test.skipIf(!python)("parses as Python", () => {
    const run = spawnSync(
      "python3",
      ["-c", "import ast, sys; ast.parse(open(sys.argv[1]).read())", SAMPLE],
      { encoding: "utf8" }
    );
    expect(run.stderr).toBe("");
    expect(run.status).toBe(0);
  });
});
