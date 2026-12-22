/**
 * US-424: /free/corporate-bond/crwv-2030 shows src/lib/free/samples/crwv.ts
 * verbatim, so that file must compile against the installed @fintekkers/ledger-models and use
 * only real method names. It reuses the compiler options of the homepage
 * sample's tsconfig (src/tests/tsconfig.first-call.json).
 */
import { spawnSync } from "child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { join, resolve } from "path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const ROOT = resolve(__dirname, "../..");
const SAMPLE = join(ROOT, "src/lib/free/samples/crwv.ts");
const TSCONFIG = join(ROOT, "src/tests/tsconfig.first-call.json");
const TSC = join(ROOT, "node_modules/typescript/bin/tsc");

function tsc(project: string) {
  const run = spawnSync(process.execPath, [TSC, "--noEmit", "-p", project], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

describe("CRWV TypeScript sample (samples/crwv.ts)", () => {
  let dir = "";

  // Under node_modules/ so the copy resolves the same packages.
  beforeEach(() => {
    const cache = join(ROOT, "node_modules/.cache");
    mkdirSync(cache, { recursive: true });
    dir = mkdtempSync(join(cache, "us424-crwv-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Writes `source` as crwv.ts next to a tsconfig with the shared options. */
  function project(source: string): string {
    writeFileSync(join(dir, "crwv.ts"), source);
    const config = JSON.parse(
      readFileSync(TSCONFIG, "utf8").replace(/^\s*\/\/.*$/gm, "")
    );
    config.files = ["crwv.ts"];
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config));
    return join(dir, "tsconfig.json");
  }

  it("compiles with tsc --noEmit against the installed ledger-models", () => {
    const { status, output } = tsc(project(readFileSync(SAMPLE, "utf8")));
    expect(output).toBe("");
    expect(status).toBe(0);
  }, 60_000);

  it("fails tsc when a method name is not real (negative control)", () => {
    const source = readFileSync(SAMPLE, "utf8");
    // LM-636: ValuationService.runValuation, the sample's valuation call.
    const broken = source.replace(
      "valuations.runValuation(",
      "valuations.runValuationX("
    );
    expect(broken).not.toBe(source);

    const { status, output } = tsc(project(broken));
    expect(status).not.toBe(0);
    expect(output).toContain("runValuationX");
  }, 60_000);
});
