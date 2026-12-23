/**
 * US-422: /free/btc-vs-spy, /free/tech-vs-sp500 and /free/sigma-moves show
 * src/lib/free/samples/<page>.ts verbatim, so each file must compile
 * against the installed @fintekkers/ledger-models and use only real method
 * names. It reuses the compiler options of the homepage sample's tsconfig
 * (src/tests/tsconfig.first-call.json).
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
const TSCONFIG = join(ROOT, "src/tests/tsconfig.first-call.json");
const TSC = join(ROOT, "node_modules/typescript/bin/tsc");
const PAGES = ["btc-vs-spy", "tech-vs-sp500", "sigma-moves", "ant-vs-big-tech"];

function tsc(project: string) {
  const run = spawnSync(process.execPath, [TSC, "--noEmit", "-p", project], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

describe.each(PAGES)("/free/%s TypeScript sample", (page) => {
  const sample = join(ROOT, `src/lib/free/samples/${page}.ts`);
  let dir = "";

  // Under node_modules/ so the copy resolves the same packages.
  beforeEach(() => {
    const cache = join(ROOT, "node_modules/.cache");
    mkdirSync(cache, { recursive: true });
    dir = mkdtempSync(join(cache, `us422-${page}-`));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  /** Writes `source` as sample.ts next to a tsconfig with the shared options. */
  function project(source: string): string {
    writeFileSync(join(dir, "sample.ts"), source);
    const config = JSON.parse(
      readFileSync(TSCONFIG, "utf8").replace(/^\s*\/\/.*$/gm, "")
    );
    config.files = ["sample.ts"];
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config));
    return join(dir, "tsconfig.json");
  }

  it("compiles with tsc --noEmit against the installed ledger-models", () => {
    const { status, output } = tsc(project(readFileSync(sample, "utf8")));
    expect(output).toBe("");
    expect(status).toBe(0);
  }, 60_000);

  it("fails tsc when a method name is not real (negative control)", () => {
    const source = readFileSync(sample, "utf8");
    // LM-636: SecurityService.getPriceSeries, the sample's series call.
    const broken = source.replace(
      "securities.getPriceSeries(",
      "securities.getPriceSeriesX("
    );
    expect(broken).not.toBe(source);

    const { status, output } = tsc(project(broken));
    expect(status).not.toBe(0);
    expect(output).toContain("getPriceSeriesX");
  }, 60_000);
});
