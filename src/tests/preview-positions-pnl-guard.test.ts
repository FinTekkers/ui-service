/**
 * US-392 metric 2 and guardrail 1: /preview/positions-pnl is sample data
 * only. The route has no load or endpoint file (+page.server, +page.ts,
 * +layout.server, +layout.ts, +server), and nothing the page imports, followed
 * through every local import, uses PositionClient, imports $lib/positions
 * (by alias or relative path) or a gRPC module, or calls fetch(), including
 * window.fetch( and globalThis.fetch(. No /free route imports the preview
 * modules, so free-mock-guard.test.ts stays as it is.
 *
 * Files are read with node:fs, not `?raw`, as benchmark-guard.test.ts does.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";

const ROUTE = "src/routes/(authenticated)/preview/positions-pnl";
const PAGE = `${ROUTE}/+page.svelte`;
const FREE_ROOTS = ["src/routes/free", "src/routes/(free)"];
const PREVIEW_MODULE =
  /(\$lib\/preview\b|\/lib\/preview\b|positionWarnings|pnlTotals)/;

const LOAD_FILE = /^\+(page|layout)(\.server)?\.(ts|js)$|^\+server\.(ts|js)$/;
const SOURCE_FILE = /\.(ts|js|svelte)$/;
const EXTENSIONS = ["", ".ts", ".js", ".svelte", "/index.ts", "/index.js"];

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
    /\b(?:import|require)\s*\(\s*["'`]([^"'`]+)/g
  )) {
    out.push(m[1]);
  }
  return out;
}

/** The repo file a local specifier points at, or null for a package. */
function resolveLocal(
  specifier: string,
  from: string,
  repoRoot: string
): string | null {
  let base: string;
  if (specifier.startsWith("$lib/") || specifier === "$lib") {
    base = path.join(repoRoot, "src/lib", specifier.slice("$lib".length));
  } else if (specifier.startsWith(".")) {
    base = path.resolve(path.dirname(from), specifier);
  } else {
    return null;
  }
  for (const ext of EXTENSIONS) {
    const candidate = base + ext;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return base;
}

function isPositionsModule(file: string, repoRoot: string): boolean {
  const rel = path.relative(path.join(repoRoot, "src/lib"), file);
  return /^positions(\.(ts|js))?$/.test(rel.split(path.sep).join("/"));
}

/** Every rule break for the preview route in repoRoot, as readable lines. */
function scan(repoRoot: string): string[] {
  const violations: string[] = [];
  const relOf = (file: string) =>
    path.relative(repoRoot, file).split(path.sep).join("/");

  for (const file of walk(path.join(repoRoot, ROUTE))) {
    if (LOAD_FILE.test(path.basename(file))) {
      violations.push(`${relOf(file)}: load or endpoint file`);
    }
  }

  // The page and every local module it reaches.
  const seen = new Set<string>();
  const queue = [path.join(repoRoot, PAGE)];
  while (queue.length > 0) {
    const file = queue.shift() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    if (!SOURCE_FILE.test(file)) continue;
    let source: string;
    try {
      source = readFileSync(file, "utf8");
    } catch {
      continue;
    }
    const rel = relOf(file);
    if (/\bfetch\s*\(/.test(source)) violations.push(`${rel}: fetch(`);
    if (/\bPositionClient\b/.test(source)) {
      violations.push(`${rel}: PositionClient`);
    }
    for (const specifier of importsOf(source)) {
      if (/grpc/i.test(specifier)) {
        violations.push(`${rel}: imports ${specifier}`);
        continue;
      }
      const target = resolveLocal(specifier, file, repoRoot);
      if (target === null) continue;
      if (isPositionsModule(target, repoRoot)) {
        violations.push(`${rel}: imports ${specifier}`);
        continue;
      }
      queue.push(target);
    }
  }

  for (const root of FREE_ROOTS) {
    for (const file of walk(path.join(repoRoot, root))) {
      if (!SOURCE_FILE.test(file)) continue;
      const source = readFileSync(file, "utf8");
      for (const specifier of importsOf(source)) {
        if (PREVIEW_MODULE.test(specifier)) {
          violations.push(`${relOf(file)}: free route imports ${specifier}`);
        }
      }
    }
  }
  return violations;
}

describe("/preview/positions-pnl makes no backend calls", () => {
  test("the real tree has no violations", () => {
    expect(scan(process.cwd())).toEqual([]);
  });

  test("the scan reaches the fixtures, helpers and grid", () => {
    // A rule only guards what the walk reaches; the page's real imports
    // must be in it.
    const reached: string[] = [];
    const repoRoot = process.cwd();
    const source = readFileSync(path.join(repoRoot, PAGE), "utf8");
    for (const specifier of importsOf(source)) {
      const target = resolveLocal(
        specifier,
        path.join(repoRoot, PAGE),
        repoRoot
      );
      if (target) reached.push(path.relative(repoRoot, target));
    }
    expect(reached).toEqual(
      expect.arrayContaining([
        "src/components/widgets/PositionGrid.svelte",
        "src/lib/preview/positionsPnlFixtures.ts",
        "src/lib/positionWarnings.ts",
        "src/lib/pnlTotals.ts",
      ])
    );
  });

  describe("fixtures", () => {
    let repoRoot = "";

    function tree(files: Record<string, string>): string[] {
      repoRoot = mkdtempSync(path.join(os.tmpdir(), "preview-pnl-guard-"));
      const all: Record<string, string> = {
        [PAGE]:
          '<script>import { rows } from "$lib/preview/fixtures";</script>',
        "src/lib/preview/fixtures.ts": "export const rows = [];",
        ...files,
      };
      for (const [rel, content] of Object.entries(all)) {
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

    test("a clean tree has no violations", () => {
      expect(tree({})).toEqual([]);
    });

    test.each([
      [`${ROUTE}/+page.server.ts`, "export const load = () => ({});"],
      [`${ROUTE}/+page.ts`, "export const load = () => ({});"],
      [`${ROUTE}/+layout.server.ts`, "export const load = () => ({});"],
      [`${ROUTE}/+layout.ts`, "export const load = () => ({});"],
      [`${ROUTE}/+server.ts`, "export const GET = () => new Response();"],
    ])("%s is a violation", (rel, content) => {
      expect(tree({ [rel]: content })).toEqual([
        `${rel}: load or endpoint file`,
      ]);
    });

    test.each([
      ["await fetch('/api')", "fetch("],
      ["await window.fetch('/api')", "fetch("],
      ["await globalThis.fetch('/api')", "fetch("],
      ["const c = new PositionClient(url, creds);", "PositionClient"],
      [
        'import { PositionClient } from "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js";',
        "imports @fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js",
      ],
      [
        'import { searchPositions } from "$lib/positions";',
        "imports $lib/positions",
      ],
      [
        'import { searchPositions } from "$lib/positions.ts";',
        "imports $lib/positions.ts",
      ],
      [
        'import { searchPositions } from "../positions";',
        "imports ../positions",
      ],
      [
        'import { getServiceConnection } from "$lib/grpc-auth";',
        "imports $lib/grpc-auth",
      ],
    ])("a reached module with %s is a violation", (content, expected) => {
      const rel = "src/lib/preview/fixtures.ts";
      expect(tree({ [rel]: content })).toContain(`${rel}: ${expected}`);
    });

    test("a module two imports away is still checked", () => {
      expect(
        tree({
          "src/lib/preview/fixtures.ts": 'export * from "./rows";',
          "src/lib/preview/rows.ts": "await fetch('/api');",
        })
      ).toEqual(["src/lib/preview/rows.ts: fetch("]);
    });

    test("the page's own relative import of lib/positions is a violation", () => {
      expect(
        tree({
          [PAGE]:
            '<script>import { FetchPosition } from "../../../../lib/positions";</script>',
        })
      ).toEqual([`${PAGE}: imports ../../../../lib/positions`]);
    });

    test.each([
      ['import { rows } from "$lib/preview/positionsPnlFixtures";'],
      ['import { pnlTotals } from "$lib/pnlTotals";'],
      ['import { warningsByPosition } from "../../../lib/positionWarnings";'],
    ])("a /free route with %s is a violation", (content) => {
      const rel = "src/routes/free/soma/+page.svelte";
      const found = tree({ [rel]: `<script>${content}</script>` });
      expect(found).toHaveLength(1);
      expect(found[0]).toMatch(`${rel}: free route imports`);
    });
  });
});
