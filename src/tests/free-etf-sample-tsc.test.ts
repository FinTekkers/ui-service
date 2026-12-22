/**
 * US-421: /free/etf/spy and /free/etf/tqqq show their TypeScript samples
 * (src/lib/free/samples/etf-spy.ts and etf-tqqq.ts) verbatim, so each must
 * compile against the installed @fintekkers/ledger-models and use only real
 * method names, among them LM-636's keyed SecurityMetricService({ apiKey }).
 * It reuses the compiler options of the homepage sample's tsconfig
 * (src/tests/tsconfig.first-call.json), as the SOMA sample's check does.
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

function tsc(project: string) {
  const run = spawnSync(process.execPath, [TSC, "--noEmit", "-p", project], {
    cwd: ROOT,
    encoding: "utf8",
  });
  return { status: run.status, output: `${run.stdout}${run.stderr}` };
}

describe.each(["etf-spy.ts", "etf-tqqq.ts"])(
  "ETF TypeScript sample (samples/%s)",
  (file) => {
    const SAMPLE = join(ROOT, "src/lib/free/samples", file);
    let dir = "";

    // Under node_modules/ so the copy resolves the same packages.
    beforeEach(() => {
      const cache = join(ROOT, "node_modules/.cache");
      mkdirSync(cache, { recursive: true });
      dir = mkdtempSync(join(cache, "us421-etf-"));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    /** Writes `source` as the sample next to a tsconfig with the shared
     * options. */
    function project(source: string): string {
      writeFileSync(join(dir, file), source);
      const config = JSON.parse(
        readFileSync(TSCONFIG, "utf8").replace(/^\s*\/\/.*$/gm, "")
      );
      config.files = [file];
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
      const broken = source.replace(
        "metrics.getHistory(",
        "metrics.getHistoryX("
      );
      expect(broken).not.toBe(source);

      const { status, output } = tsc(project(broken));
      expect(status).not.toBe(0);
      expect(output).toContain("getHistoryX");
    }, 60_000);
  }
);
