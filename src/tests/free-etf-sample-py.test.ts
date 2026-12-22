/**
 * US-421: /free/etf/spy's and /free/etf/tqqq's Python samples
 * (src/lib/free/samples/etf-spy.py and etf-tqqq.py) make the loader's
 * requests, so each must name the values src/lib/server/requests/etf.ts
 * holds: the services and methods, the ticker and its identifier type,
 * every metric, the fund's start date, the as-of date (today, UTC), the
 * EXPENSE_RATIO start (the first TOTAL_NET_ASSETS day) and
 * $FINTEKKERS_API_KEY. The check reads string literals and code with
 * comments dropped, never layout or quote style.
 *
 * It also holds the guardrails CI can't run: the samples import only the
 * ledger-models wrappers and protos (no hand-written gRPC), make no write
 * call, and stop before the flows, fees and AUM maths.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { findEtf, type EtfFund } from "$lib/free/etf/funds";
import {
  ETF_METRICS,
  ETF_RATIO_METRIC,
  etfHistoryRequests,
  etfSecuritySearch,
} from "$lib/server/requests/etf";

// Any date: the samples' requests don't depend on which.
const AS_OF = "2026-12-19";

/** Python source split into its string literals' contents and its code,
 * with strings blanked and comments dropped. Enough for these files: no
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

/** The module each import line imports from. */
function importedModules(code: string): string[] {
  return code
    .split("\n")
    .map((line) => line.trim())
    .flatMap((line) => {
      const from = /^from\s+([\w.]+)\s+import\b/.exec(line);
      if (from) return [from[1]];
      const plain = /^import\s+([\w.,\s]+)$/.exec(line);
      return plain ? plain[1].split(",").map((m) => m.trim()) : [];
    });
}

const ALLOWED_STDLIB = ["os", "datetime"];

describe.each(["spy", "tqqq"])("/free/etf/%s Python sample", (slug) => {
  const fund = findEtf(slug) as EtfFund;
  const source = readFileSync(
    path.resolve(`src/lib/free/samples/etf-${slug}.py`),
    "utf8"
  );
  const { strings, code } = lex(source);

  test("names the request module's service, methods, ticker, metrics and dates", () => {
    // The security search: SecurityService by the fund's identifier.
    const search = etfSecuritySearch(fund);
    const typeName = Object.entries(IdentifierTypeProto).find(
      ([, v]) => v === search.identifierType
    )?.[0];
    expect(typeName).toBe("EXCH_TICKER");
    expect(code).toMatch(/\bSecurityService\(\)\.search\(/);
    expect(code).toMatch(/\bFieldProto\.IDENTIFIER\b/);
    expect(code).toMatch(new RegExp(`identifier_type\\s*=\\s*${typeName}\\b`));
    expect(strings).toContain(search.value);

    // The three histories from the fund's start to today, UTC (etfAsOf).
    expect(code).toMatch(/\bSecurityMetricService\(\)/);
    for (const request of etfHistoryRequests(fund, AS_OF)) {
      expect(strings).toContain(request.metric);
      expect(strings).toContain(request.from);
    }
    expect(code).toMatch(/datetime\.now\(timezone\.utc\)\.date\(\)/);
    expect(code).toMatch(/\.get_history\(metric,\s*\w+,\s*launch,\s*today\)/);

    // EXPENSE_RATIO's history from the first TOTAL_NET_ASSETS day, and its
    // latest point on or before that day.
    expect(strings).toContain(ETF_RATIO_METRIC);
    expect(code).toMatch(/aum_start = points\[""\]\[0\]\.date/);
    expect(code).toMatch(/\.get_history\("",\s*\w+,\s*aum_start,\s*today\)/);
    expect(code).toMatch(/\.get\("",\s*\[\w+\],\s*aum_start\)/);

    // The key from $FINTEKKERS_API_KEY, which the wrappers send (LM-637).
    expect(strings).toContain("FINTEKKERS_API_KEY");
    expect(code).toMatch(/os\.environ\.get\(""\)/);
  });

  test("names no other fund's ticker or start date", () => {
    for (const other of ["spy", "tqqq"].filter((s) => s !== slug)) {
      const them = findEtf(other) as EtfFund;
      expect(strings).not.toContain(them.ticker);
      expect(strings).not.toContain(them.searchFrom);
    }
  });

  test("imports only ledger-models and the standard library: no hand-written gRPC", () => {
    const modules = importedModules(code);
    expect(modules.length).toBeGreaterThan(0);
    for (const module of modules) {
      expect(
        ALLOWED_STDLIB.includes(module) || module.startsWith("fintekkers."),
        module
      ).toBe(true);
    }
    expect(source).not.toMatch(/grpc/i);
    expect(source).not.toMatch(/_pb2_grpc|Stub\b|insecure_channel/);
  });

  test("makes no write call and stops before the flows, fees and AUM maths", () => {
    expect(code).not.toMatch(/\.(record|create_or_update)\(/);
    expect(source).not.toMatch(/flow|fee|revenue|365|Decimal/i);
    // No arithmetic on the values: no * / + - between operands.
    expect(code).not.toMatch(/\w\s*[*/+]\s*\w|\w\s+-\s+\w/);
  });
});
