/**
 * US-424: /free/corporate-bond/crwv-2030's Python sample
 * (src/lib/free/samples/crwv.py) makes the page's calls, so it must name the
 * values src/lib/free/requests/crwv.ts holds: the security search by ISIN
 * and the valuation wrapper's service and method, both faces, each call's
 * measures, the sweep prices, the example price, T+1 on US_SIFMA, the New
 * York trade date and $FINTEKKERS_API_KEY. The check reads values (string
 * and number literals, enum names, bracketed lists) with comments dropped,
 * never layout or quote style, so a reformat can't break it. It also allows
 * no write call and no gRPC import: the wrappers make every call.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  CALC_FACE,
  CALC_MEASURE_NAMES,
  CRWV_IDENTIFIER_TYPE,
  CRWV_ISIN,
  CRWV_SETTLEMENT,
  DEFAULT_CLEAN_PRICE,
  DV01_FACE,
  DV01_MEASURE_NAMES,
  SWEEP_MEASURE_NAMES,
  SWEEP_PRICES,
  TRADE_DATE_TIME_ZONE,
} from "$lib/free/requests/crwv";

const SAMPLE = path.resolve("src/lib/free/samples/crwv.py");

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

/** The module's lists, as the sample must hold them. */
const MEASURE_LISTS = [
  CALC_MEASURE_NAMES,
  DV01_MEASURE_NAMES,
  SWEEP_MEASURE_NAMES,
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
      JSON.stringify(["SecurityService", "ValuationService"]),
    `services ${services.join(", ")}`
  );
  need(
    /SecurityService\(\)\s*\.search\s*\(/.test(code),
    "SecurityService().search("
  );
  need(/\.run_valuation\s*\(/.test(code), ".run_valuation(");

  // The search: the ISIN, as an ISIN identifier.
  need(strings.includes(CRWV_ISIN), CRWV_ISIN);
  need(
    code.includes(`IdentifierTypeProto.${CRWV_IDENTIFIER_TYPE}`),
    `IdentifierTypeProto.${CRWV_IDENTIFIER_TYPE}`
  );
  need(code.includes("FieldProto.IDENTIFIER"), "FieldProto.IDENTIFIER");

  // The valuations: price, faces, measures and the sweep.
  need(strings.includes(DEFAULT_CLEAN_PRICE), `price ${DEFAULT_CLEAN_PRICE}`);
  need(strings.includes(CALC_FACE), `face ${CALC_FACE}`);
  need(strings.includes(DV01_FACE), `face ${DV01_FACE}`);
  const lists = measureLists(code);
  need(
    JSON.stringify(lists) === JSON.stringify(MEASURE_LISTS),
    `measure lists ${MEASURE_LISTS.join(" | ")}`
  );
  const sweep = /SWEEP_PRICES\s*=\s*\[([^\]]*)\]/.exec(source)?.[1] ?? "";
  const prices = lex(sweep).strings;
  need(
    JSON.stringify(prices) === JSON.stringify(SWEEP_PRICES),
    `sweep prices ${SWEEP_PRICES.join(",")}`
  );

  // The dates: today in New York, settled T+1 on US_SIFMA.
  need(strings.includes(TRADE_DATE_TIME_ZONE), TRADE_DATE_TIME_ZONE);
  need(
    strings.includes(CRWV_SETTLEMENT.calendarId),
    CRWV_SETTLEMENT.calendarId
  );
  need(
    new RegExp(
      `settlement_convention\\([^()]*(?:\\([^()]*\\)[^()]*)*,\\s*${CRWV_SETTLEMENT.lagBusinessDays}\\s*,\\s*""\\s*\\)`
    ).test(code),
    `settlement lag ${CRWV_SETTLEMENT.lagBusinessDays}`
  );
  need(/settlement_convention\s*=\s*settlement/.test(code), "settlement sent");

  // The key, from the environment only.
  need(strings.includes("FINTEKKERS_API_KEY"), "FINTEKKERS_API_KEY");
  need(!/\bgrpc\b|_pb2_grpc|credentials/.test(code), "no gRPC");
  const writes = writeCalls(code);
  need(writes.length === 0, `no write calls (${writes.join(", ")})`);
  return out;
}

const source = readFileSync(SAMPLE, "utf8");

describe("CRWV Python sample (samples/crwv.py)", () => {
  test("names the request module's values, reads $FINTEKKERS_API_KEY and writes nothing", () => {
    expect(problems(source)).toEqual([]);
  });

  test("still passes reformatted: other quotes, wrapped lists, trailing commas", () => {
    // As black's magic trailing comma would lay the lists out.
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
    const broken = source.replace("MeasureProto.CONVEXITY,", "");
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([
      expect.stringMatching(/^measure lists /),
    ]);
  });

  test("fails when a sweep price changes (negative control)", () => {
    const broken = source.replace('"82.5"', '"82.25"');
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([expect.stringMatching(/^sweep prices /)]);
  });

  test("fails on T+2 (negative control)", () => {
    const broken = source.replace(', 1, "US_SIFMA"', ', 2, "US_SIFMA"');
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual(["settlement lag 1"]);
  });

  test("fails on a write call (negative control)", () => {
    const broken = `${source}\nSecurityService().create_or_update(request)\n`;
    expect(problems(broken)).toEqual(["no write calls (create_or_update)"]);
  });

  test("fails when a value is only in a comment (negative control)", () => {
    const broken = source.replace(
      '"FINTEKKERS_API_KEY"',
      '"API_KEY"  # FINTEKKERS_API_KEY'
    );
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual(["FINTEKKERS_API_KEY"]);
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
