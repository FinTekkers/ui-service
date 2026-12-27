/**
 * US-252: the artboard's Python sample called PositionService().search with
 * as_of= and filter= keywords and ZonedDateTime.of, none of which the
 * ledger-models 1.1.0 Python API has. src/lib/free/samples/soma.py, shown
 * verbatim on /free/soma, must not bring any of them back.
 *
 * US-420: soma.py makes the page's four data searches, so it must name the
 * values src/lib/server/requests/soma.ts holds: the service and method, the
 * portfolio, view, each search's fields and measures, the year-ago days,
 * the horizon (US-488: the end of the day in New York, from ledger-models'
 * end_of_day; US-495: passed to the public PositionService.search, which
 * stamps it) and $FINTEKKERS_API_KEY. The check reads values
 * (string and number literals, enum names, bracketed lists) with comments
 * dropped, never layout or quote style, so a reformat can't break it. It
 * also allows no write call. The Python PositionService searches by a
 * Portfolio, not a name, so the sample's one other call is the read-only
 * PortfolioService search that finds SOMA's.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import {
  PRIOR_WEEK_DAYS,
  SOMA_PORTFOLIO_NAME,
  SOMA_VIEW,
  somaSearches,
} from "$lib/server/requests/soma";
import { BUSINESS_ZONE } from "$lib/asOf";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionViewProto } = position_pkg;

const SAMPLE = path.resolve("src/lib/free/samples/soma.py");

const BANNED = ["search(as_of=", "filter=", "ZonedDateTime.of"];

/** The banned forms that `text` contains. */
function bannedForms(text: string): string[] {
  return BANNED.filter((form) => text.includes(form));
}

/** Python source split into its string literals' contents and its code,
 * with strings blanked and comments dropped. Enough for this file: no
 * triple-quoted strings. */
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

/** The enum value's name, e.g. FieldProto.IDENTIFIER for its number. */
function nameOf(enumObject: object, prefix: string, value: number): string {
  const entry = Object.entries(enumObject).find(([, v]) => v === value);
  if (!entry) throw new Error(`${prefix} has no value ${value}`);
  return `${prefix}.${entry[0]}`;
}

/** Each bracketed list's `prefix.NAME`s, joined; lists without one skipped. */
function listsOf(code: string, prefix: string): string[] {
  const out: string[] = [];
  const name = new RegExp(`\\b${prefix}\\.[A-Z_]+\\b`, "g");
  for (const [, inner] of code.matchAll(/\[([^[\]]*)\]/g)) {
    const names = inner.match(name);
    if (names) out.push(names.join(","));
  }
  return out.sort();
}

/** Calls whose name says they write. QueryPortfolioRequest's
 * create_query_request only builds a search. */
function writeCalls(code: string): string[] {
  return [...code.matchAll(/([A-Za-z_]\w*)\s*\(/g)]
    .map(([, name]) => name)
    .filter(
      (name) =>
        /^(create|update|delete|upsert|insert|remove)/i.test(name) &&
        name !== "create_query_request"
    );
}

/** What `source` gets wrong against the request module; [] when nothing. */
function problems(source: string): string[] {
  const { strings, code } = lex(source);
  const out: string[] = [];
  const need = (ok: boolean, what: string) => ok || out.push(what);

  need(/\bPositionService\b/.test(code), "PositionService");
  need(/\.search\s*\(/.test(code), ".search(");
  need(strings.includes(SOMA_PORTFOLIO_NAME), SOMA_PORTFOLIO_NAME);
  need(strings.includes("FINTEKKERS_API_KEY"), "FINTEKKERS_API_KEY");
  need(
    strings.includes(BUSINESS_ZONE) &&
      /\bend_of_day\s*\(/.test(code) &&
      /\bservice\.search\(/.test(code),
    `${BUSINESS_ZONE} end-of-day horizon`
  );
  const numbers: string[] = code.match(/\b\d+\b/g) ?? [];
  need(numbers.includes(String(PRIOR_WEEK_DAYS)), `${PRIOR_WEEK_DAYS} days`);
  const view = nameOf(PositionViewProto, "PositionViewProto", SOMA_VIEW);
  need(code.includes(view), view);
  need(code.includes("FieldProto.TRADE_DATE"), "TRADE_DATE filter");

  const searches = Object.values(somaSearches("2026-11-04", "2026-11-04"));
  const fields = searches
    .map((s) => s.fields.map((f) => nameOf(FieldProto, "FieldProto", f)))
    .map((names) => names.join(","))
    .sort();
  const measures = searches
    .map((s) => s.measures.map((m) => nameOf(MeasureProto, "MeasureProto", m)))
    .map((names) => names.join(","))
    .sort();
  need(
    JSON.stringify(listsOf(code, "FieldProto")) === JSON.stringify(fields),
    `field lists ${fields.join(" | ")}`
  );
  need(
    JSON.stringify(listsOf(code, "MeasureProto")) === JSON.stringify(measures),
    `measure lists ${measures.join(" | ")}`
  );

  const services = [...new Set(code.match(/\b\w+Service\b/g))].sort();
  need(
    JSON.stringify(services) ===
      JSON.stringify(["PortfolioService", "PositionService"]),
    `services ${services.join(", ")}`
  );
  const writes = writeCalls(code);
  need(writes.length === 0, `no write calls (${writes.join(", ")})`);
  return out;
}

const source = readFileSync(SAMPLE, "utf8");

describe("SOMA Python sample (samples/soma.py)", () => {
  test("uses none of the artboard's non-existent API forms", () => {
    expect(source.trim()).not.toBe("");
    expect(source).toContain("PositionService");
    expect(bannedForms(source)).toEqual([]);
  });

  test("the check fails on a filter= keyword (negative control)", () => {
    expect(bannedForms("x(filter=1)")).toEqual(["filter="]);
  });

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
          .map((item) => `    ${item.trim()},\n`)
          .join("")}]`
    );
    expect(reformatted).not.toBe(source);
    expect(problems(reformatted)).toEqual([]);
  });

  test("fails when a search drops a field (negative control)", () => {
    const broken = source.replace("FieldProto.IDENTIFIER, ", "");
    expect(broken).not.toBe(source);
    expect(problems(broken)).toEqual([expect.stringMatching(/^field lists /)]);
  });

  test("fails on a write call (negative control)", () => {
    const broken = `${source}\nservice.create_position(portfolio)\n`;
    expect(problems(broken)).toEqual(["no write calls (create_position)"]);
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
