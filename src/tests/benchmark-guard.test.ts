/**
 * US-386 guardrails: /benchmark is a public page that only reads the
 * published leaderboard.json. Its route, components and lib code have one
 * server file (the route's load), one fetch (src/lib/server/benchmark.ts),
 * no {@html}, no <form>, no env reads (process.env, $env) and no imports
 * outside an allow-list, so no broker client, $lib/valuation, ledger-models
 * service or mail path can creep in.
 *
 * Files are read with node:fs, not `?raw`, as free-mock-guard.test.ts does.
 *
 * US-532 guardrails 2 and 4: no version number or task count is written
 * into the /benchmark page code (the current set comes only from
 * leaderboard.json's top-level version, read in parseLeaderboard), and the
 * test-set grouping code is gone, not hidden.
 */
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const ROOTS = [
  "src/routes/benchmark",
  "src/components/benchmark",
  "src/lib/benchmark",
];
const SERVER_MODULE = "src/lib/server/benchmark.ts";
const LOAD = "src/routes/benchmark/+page.server.ts";

const SERVER_FILE = /^\+(page\.server|layout\.server|server)\.(ts|js)$/;
const SOURCE_FILE = /\.(ts|js|svelte)$/;

// Relative imports may resolve into the roots or the public shell.
const RELATIVE_DIRS = [...ROOTS, "src/components/free"];

function walk(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function isInside(file: string, dir: string): boolean {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function importsOf(source: string): string[] {
  const out: string[] = [];
  for (const m of source.matchAll(
    /\b(?:import|export)\s+(?:type\s+)?[^;"'`]*?\bfrom\s*["']([^"']+)["']/g
  )) {
    out.push(m[1]);
  }
  for (const m of source.matchAll(/\bimport\s*["']([^"']+)["']/g)) {
    out.push(m[1]);
  }
  for (const m of source.matchAll(
    /\b(?:import|require)\s*\(\s*(["'`]?)([^"'`)]*)/g
  )) {
    out.push(m[1] ? m[2] : "<dynamic>");
  }
  return out;
}

function isAllowedImport(
  specifier: string,
  rel: string,
  file: string,
  repoRoot: string
): boolean {
  if (specifier === "svelte" || specifier.startsWith("svelte/")) return true;
  if (specifier.startsWith("$app/")) return true;
  if (specifier.startsWith("$lib/benchmark/")) return true;
  if (specifier === "$lib/server/benchmark") return rel === LOAD;
  if (specifier.startsWith("$lib/styles/")) return true;
  if (specifier.startsWith(".")) {
    const target = path.resolve(path.dirname(file), specifier);
    return RELATIVE_DIRS.some((dir) =>
      isInside(target, path.join(repoRoot, dir))
    );
  }
  return false;
}

/** Every rule break in repoRoot's /benchmark code, as readable lines. */
function scan(repoRoot: string): string[] {
  const violations: string[] = [];
  const files = [
    ...ROOTS.flatMap((root) => walk(path.join(repoRoot, root))),
    path.join(repoRoot, SERVER_MODULE),
  ];
  for (const file of files) {
    const rel = path.relative(repoRoot, file).split(path.sep).join("/");
    if (SERVER_FILE.test(path.basename(file)) && rel !== LOAD) {
      violations.push(`${rel}: server file`);
    }
    if (!SOURCE_FILE.test(file)) continue;
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    if (source.includes("{@html")) violations.push(`${rel}: {@html`);
    if (/<form\b/i.test(source)) violations.push(`${rel}: <form`);
    if (/\bfetch\s*\(/.test(source) && rel !== SERVER_MODULE) {
      violations.push(`${rel}: fetch(`);
    }
    if (/\bprocess\.env\b/.test(source)) violations.push(`${rel}: process.env`);
    if (/["']\$env\//.test(source)) violations.push(`${rel}: $env`);
    for (const specifier of importsOf(source)) {
      if (rel === SERVER_MODULE) {
        if (specifier !== "$lib/benchmark/leaderboard") {
          violations.push(`${rel}: imports ${specifier}`);
        }
      } else if (!isAllowedImport(specifier, rel, file, repoRoot)) {
        violations.push(`${rel}: imports ${specifier}`);
      }
    }
  }
  return violations;
}

describe("/benchmark stays a read-only public page", () => {
  test("the real tree has no violations", () => {
    expect(scan(process.cwd())).toEqual([]);
  });

  describe("fixtures", () => {
    let repoRoot = "";

    function tree(files: Record<string, string>): string[] {
      repoRoot = mkdtempSync(path.join(os.tmpdir(), "benchmark-guard-"));
      for (const [rel, content] of Object.entries(files)) {
        const file = path.join(repoRoot, rel);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      return scan(repoRoot);
    }

    afterEach(() => {
      if (repoRoot) rmSync(repoRoot, { recursive: true, force: true });
      repoRoot = "";
    });

    test.each([
      ["src/components/benchmark/X.svelte", "<p>{@html label}</p>", "{@html"],
      [
        "src/routes/benchmark/+page.svelte",
        '<form method="POST"></form>',
        "<form",
      ],
      ["src/lib/benchmark/x.ts", "await fetch('/api')", "fetch("],
      ["src/lib/benchmark/x.ts", "const k = process.env.KEY;", "process.env"],
      [
        "src/routes/benchmark/+page.server.ts",
        'import { KEY } from "$env/static/private";',
        "$env",
      ],
      [
        "src/routes/benchmark/+page.svelte",
        'import { getValuation } from "$lib/valuation";',
        "imports $lib/valuation",
      ],
      [
        "src/lib/benchmark/x.ts",
        'import { PortfolioService } from "@fintekkers/ledger-models/node/wrappers/services/portfolio-service/PortfolioService";',
        "imports @fintekkers/ledger-models",
      ],
      [
        "src/routes/benchmark/+server.ts",
        "export const GET = 1;",
        "server file",
      ],
      [
        "src/lib/server/benchmark.ts",
        'import { send } from "$lib/server/gmail";',
        "imports $lib/server/gmail",
      ],
    ])("%s with %s is a violation", (rel, content, expected) => {
      const found = tree({ [rel]: content });
      expect(found.some((v) => v.startsWith(rel) && v.includes(expected))).toBe(
        true
      );
    });

    test("the route load may import the server module; a component may not", () => {
      expect(
        tree({
          [LOAD]: 'import { loadLeaderboard } from "$lib/server/benchmark";',
          "src/components/benchmark/X.svelte":
            '<script>import { loadLeaderboard } from "$lib/server/benchmark";</script>',
        })
      ).toEqual([
        "src/components/benchmark/X.svelte: imports $lib/server/benchmark",
      ]);
    });
  });
});

const PAGE_ROOTS = ["src/components/benchmark", "src/routes/benchmark"];

// A version number or task count written into page code: a quoted "0.x"
// literal, a v0.x label, or a task count. Bare numbers (CSS 0.1, a task
// count from the file) do not match.
const VERSION_LITERAL = /["']0\.\d+(?:\.\d+)?["']|\bv\d+\.\d+|403 tasks/;

/** Every version-shaped string in the /benchmark page code, as readable lines. */
function versionLiterals(repoRoot: string): string[] {
  const hits: string[] = [];
  for (const root of PAGE_ROOTS) {
    for (const file of walk(path.join(repoRoot, root))) {
      if (!SOURCE_FILE.test(file)) continue;
      let source: string;
      try {
        source = readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const rel = path.relative(repoRoot, file).split(path.sep).join("/");
      source.split("\n").forEach((line, i) => {
        if (VERSION_LITERAL.test(line)) {
          hits.push(`${rel}:${i + 1}: ${line.trim()}`);
        }
      });
    }
  }
  return hits;
}

describe("no hard-coded version or task count in the /benchmark page code", () => {
  test("the real tree has no version-shaped string", () => {
    expect(versionLiterals(process.cwd())).toEqual([]);
  });

  test("a planted version-shaped string is caught", () => {
    const repoRoot = mkdtempSync(path.join(os.tmpdir(), "benchmark-guard-"));
    try {
      for (const [rel, content] of Object.entries({
        "src/components/benchmark/X.svelte":
          '<p>{version === "0.1" ? a : b} v0.3</p>',
        "src/routes/benchmark/+page.svelte": "<p>403 tasks</p>",
      })) {
        const file = path.join(repoRoot, rel);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, content);
      }
      const hits = versionLiterals(repoRoot);
      expect(hits).toHaveLength(2);
      expect(hits.join("\n")).toContain("src/components/benchmark/X.svelte");
      expect(hits.join("\n")).toContain("src/routes/benchmark/+page.svelte");
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });

  test("CSS values like opacity 0.1 do not trip it", () => {
    const repoRoot = mkdtempSync(path.join(os.tmpdir(), "benchmark-guard-"));
    try {
      const file = path.join(repoRoot, "src/components/benchmark/X.svelte");
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(
        file,
        "<style>\n  .toggle { opacity: 0.1; margin: 0.1rem; }\n</style>"
      );
      expect(versionLiterals(repoRoot)).toEqual([]);
    } finally {
      rmSync(repoRoot, { recursive: true, force: true });
    }
  });
});

// The US-466 test-set grouping code, deleted by US-532.
const REMOVED =
  /\b(testSet|setsOf|testSetsOn|testSetLabel|formatTestSet|TestSet)\b/;

/** Every use of the removed test-set symbols under src/, as readable lines. */
function removedSymbols(repoRoot: string): string[] {
  const hits: string[] = [];
  for (const file of walk(path.join(repoRoot, "src"))) {
    if (!SOURCE_FILE.test(file)) continue;
    // This file names the symbols to ban them.
    if (file.endsWith("benchmark-guard.test.ts")) continue;
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = path.relative(repoRoot, file).split(path.sep).join("/");
    source.split("\n").forEach((line, i) => {
      if (REMOVED.test(line)) {
        hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    });
  }
  return hits;
}

describe("the test-set grouping code is gone", () => {
  test("no testSet, setsOf, testSetsOn, testSetLabel, formatTestSet or TestSet under src/", () => {
    expect(removedSymbols(process.cwd())).toEqual([]);
  });
});
