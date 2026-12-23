// @vitest-environment node
/**
 * US-436: the e2e harness's tenant wiring.
 * - scripts/checks/e2e-seed.sh runs the seed twice then --verify, as
 *   tenant `test`, through its own seed proxy, which is gone when it
 *   returns; a failing seed fails it at once (no further pass).
 * - scripts/checks/e2e.sh seeds before its server starts and stops on a
 *   failed seed, and points BROKER_HOST and FT_BROKER_URL at the main
 *   proxy only.
 * - No spec, fixture or seed file in the run dials a broker or backend
 *   port directly: every call goes through the proxy (metric 1).
 */
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

const ROOT = path.resolve(".");
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "e2e-tenant-harness-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A stand-in seed: records its arguments and environment, then exits
 * with FAKE_SEED_EXIT. */
function fakeSeed(): { script: string; record: string } {
  const record = path.join(dir, "passes.jsonl");
  const script = path.join(dir, "fake-seed.cjs");
  writeFileSync(
    script,
    `require("fs").appendFileSync(${JSON.stringify(record)}, JSON.stringify({
      args: process.argv.slice(2),
      tenant: process.env.FINTEKKERS_TENANT,
      url: process.env.FT_SEED_BROKER_URL,
      key: process.env.FT_SEED_API_KEY,
    }) + "\\n");
    process.exit(Number(process.env.FAKE_SEED_EXIT ?? 0));`
  );
  return { script, record };
}

function runSeedStep(env: Record<string, string>, script: string) {
  return spawnSync(
    "bash",
    [
      "scripts/checks/e2e-seed.sh",
      path.join(dir, "tenant.jsonl"),
      "node",
      script,
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        E2E_SEED_LOCK: path.join(dir, "seed.lock"),
        // Nothing listens there: the fake seed makes no call.
        E2E_SEED_UPSTREAM: "127.0.0.1:1",
        FT_SEED_API_KEY: "fake-key",
        ...env,
      },
      timeout: 60_000,
    }
  );
}

function passes(
  record: string
): { args: string[]; tenant: string; url: string; key: string }[] {
  try {
    return readFileSync(record, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  } catch {
    return [];
  }
}

function refuses(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => resolve(true));
  });
}

describe("scripts/checks/e2e-seed.sh", () => {
  test("runs the seed twice then --verify, as test, through a seed proxy it stops", async () => {
    const { script, record } = fakeSeed();
    const result = runSeedStep({}, script);
    expect(result.status, result.stderr).toBe(0);
    const runs = passes(record);
    expect(runs.map((r) => r.args)).toEqual([[], [], ["--verify"]]);
    for (const r of runs) {
      expect(r.tenant).toBe("test");
      expect(r.key).toBe("fake-key");
      expect(r.url).toMatch(/^127\.0\.0\.1:\d+$/);
      expect(r.url).not.toMatch(/:(80|8082|8085|8092)$/);
    }
    expect(await refuses(Number(runs[0].url.split(":")[1]))).toBe(true);
  });

  test("a failing seed fails the step at once and still stops the proxy", async () => {
    const { script, record } = fakeSeed();
    const result = runSeedStep({ FAKE_SEED_EXIT: "1" }, script);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("FAIL seed pass 1 of tenant test");
    const runs = passes(record);
    expect(runs).toHaveLength(1);
    expect(await refuses(Number(runs[0].url.split(":")[1]))).toBe(true);
  });

  test("refuses to run with no API key", () => {
    const { script, record } = fakeSeed();
    const result = runSeedStep({ FT_SEED_API_KEY: "" }, script);
    expect(result.status).not.toBe(0);
    expect(passes(record)).toEqual([]);
  });
});

describe("scripts/checks/e2e.sh", () => {
  const src = readFileSync(path.join(ROOT, "scripts/checks/e2e.sh"), "utf8");
  const lineOf = (needle: string) =>
    src.split("\n").findIndex((line) => line.includes(needle));

  test("seeds before the server starts, and a failed seed stops the run", () => {
    const seed = lineOf("bash scripts/checks/e2e-seed.sh");
    const server = lineOf("node build/index.js");
    expect(seed).toBeGreaterThan(0);
    expect(seed).toBeLessThan(server);
    expect(src).toMatch(
      /if ! FT_SEED_API_KEY="\$FT_E2E_API_KEY" bash scripts\/checks\/e2e-seed\.sh \\\n\s+"\$TENANT_LOG" npm run --silent seed:e2e --; then\n[^\n]*\n\s+exit 1\nfi/
    );
  });

  test("the server, specs and probes reach the broker through the main proxy only", () => {
    const proxy = lineOf("tenant-proxy.mjs --role main");
    expect(proxy).toBeGreaterThan(lineOf("bash scripts/checks/e2e-seed.sh"));
    expect(proxy).toBeLessThan(lineOf("node build/index.js"));
    expect(src).toContain('export BROKER_HOST="127.0.0.1:$PROXY_PORT"');
    expect(src).toContain('export FT_BROKER_URL="127.0.0.1:$PROXY_PORT"');
    expect(src).toContain("export FINTEKKERS_TENANT=test");
    // Never inherited or defaulted to the broker itself.
    expect(src).not.toMatch(/BROKER_HOST:-/);
    expect(src).not.toMatch(/--role seed/);
  });

  test("the run's log is checked, with the wrapper searches required", () => {
    expect(src).toContain("--require seed,server,e2e");
    expect(src).toContain(
      "--require-methods e2e:Portfolio/Search,Security/Search,Position/Search"
    );
  });
});

describe("no bypass: nothing in the run dials the broker or a backend directly", () => {
  const PORTS = "(?:80|8080|8082|8083|8085|8090|8092)";
  const DIRECT = [
    new RegExp(`\\b(?:127\\.0\\.0\\.1|localhost|0\\.0\\.0\\.0):${PORTS}\\b`),
    new RegExp(`\\bport\\s*[:=]\\s*${PORTS}\\b`, "i"),
  ];
  // The one default: e2e.sh always sets FT_BROKER_URL to its proxy.
  const ALLOWED = new Set([
    'export const BROKER_URL = process.env.FT_BROKER_URL ?? "127.0.0.1:8085";',
  ]);

  /** The specs e2e.sh runs, its globs expanded. */
  function runSpecs(): string[] {
    const src = readFileSync(path.join(ROOT, "scripts/checks/e2e.sh"), "utf8");
    const patterns = [
      ...src.matchAll(/(?:^|\s|")(tests\/e2e\/[\w.*$/-]+\.spec\.ts)/gm),
    ].map((m) => m[1].replace("$JOURNEY", "sidebar-links-after-login.spec.ts"));
    const files = readdirSync(path.join(ROOT, "tests/e2e"));
    const out = new Set<string>();
    for (const pattern of patterns) {
      const re = new RegExp(
        `^${path.basename(pattern).replace(/\./g, "\\.").replace(/\*/g, ".*")}$`
      );
      for (const f of files) if (re.test(f)) out.add(`tests/e2e/${f}`);
    }
    return [...out].sort();
  }

  function walk(rel: string): string[] {
    const abs = path.join(ROOT, rel);
    if (statSync(abs).isFile()) return [rel];
    return readdirSync(abs).flatMap((f) => walk(path.join(rel, f)));
  }

  test("covers the run's specs", () => {
    const specs = runSpecs();
    expect(specs.length).toBeGreaterThan(30);
    expect(specs).toContain("tests/e2e/portfolios-show-all.spec.ts");
    expect(specs).toContain("tests/e2e/free-pages.spec.ts");
  });

  test("no literal broker or backend address in specs, fixtures, probes or the seed", () => {
    const files = [
      ...runSpecs(),
      ...walk("tests/e2e/fixtures"),
      "src/tests/probe-cleanup.ts",
      "scripts/seed-e2e-tenant.ts",
      "scripts/lib/seed-e2e-tenant.ts",
      "scripts/lib/seed-securities.ts",
      "scripts/lib/seed-broker.ts",
      "scripts/seed-tenant-securities.ts",
      "scripts/lib/seed-tenant-securities.ts",
      "playwright.config.ts",
    ];
    const hits: string[] = [];
    for (const file of files) {
      readFileSync(path.join(ROOT, file), "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (ALLOWED.has(line.trim())) return;
          // Prose in comments names the ports it avoids.
          if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
          if (DIRECT.some((re) => re.test(line))) {
            hits.push(`${file}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });
});
