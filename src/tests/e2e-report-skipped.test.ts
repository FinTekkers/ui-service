// @vitest-environment node
/**
 * US-436 metric 3: no test newly skipped under tenant `test`.
 * scripts/checks/e2e-report.mjs writes each phase's skipped test ids: to
 * main's baseline for the workspace when main's e2e.sh (no
 * E2E_SKIPPED_FILE) calls it, to E2E_SKIPPED_FILE when the branch's does.
 * `--new-skips` diffs the two and fails on a test skipped only here.
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";

const SCRIPT = path.resolve("scripts/checks/e2e-report.mjs");
// Loaded by path, not a static import, so svelte-check (checkJs) does not
// type-check the untyped harness script.
const { baselinePath, newSkips, skippedIds } = await import(
  /* @vite-ignore */ SCRIPT
);
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "e2e-report-skipped-"));
});
afterEach(() => {
  rmSync(baselinePath(dir), { force: true });
  rmSync(dir, { recursive: true, force: true });
});

/** A Playwright JSON report: one spec per [file, title, status]. */
function report(tests: [string, string, string][]) {
  return {
    stats: { expected: 0, skipped: 0, unexpected: 0, flaky: 0 },
    suites: [
      {
        specs: tests.map(([file, title, status]) => ({
          file,
          title,
          tests: [{ status, results: [{ duration: 1 }], annotations: [] }],
        })),
      },
    ],
  };
}

/** Runs e2e-report.mjs in the workspace `dir`, as e2e.sh would. */
function run(args: string[], env: Record<string, string> = {}) {
  const childEnv: Record<string, string | undefined> = {
    ...process.env,
    ...env,
  };
  if (!("E2E_SKIPPED_FILE" in env)) delete childEnv.E2E_SKIPPED_FILE;
  return spawnSync("node", [SCRIPT, ...args], {
    cwd: dir,
    env: childEnv,
    encoding: "utf8",
  });
}

function phase(label: string, tests: [string, string, string][], env = {}) {
  const file = path.join(
    dir,
    `${label.replace(" ", "")}-${Math.random()}.json`
  );
  writeFileSync(file, JSON.stringify(report(tests)));
  return run([file, "--phase", label, "--expect"], env);
}

test("skippedIds lists only skipped tests, as `<file> > <title>`", () => {
  const ids = skippedIds(
    report([
      ["b.spec.ts", "shots", "skipped"],
      ["a.spec.ts", "runs", "expected"],
      ["a.spec.ts", "data gap", "skipped"],
    ])
  );
  expect(ids).toEqual(["a.spec.ts > data gap", "b.spec.ts > shots"]);
});

test("newSkips is what is skipped here and not on main", () => {
  expect(newSkips(["a", "b", "b"], ["b", "c"])).toEqual(["a"]);
  expect(newSkips(["b"], ["b", "c"])).toEqual([]);
});

test("main's run writes the baseline, the branch's its own file; same skips pass", () => {
  const ours = path.join(dir, "ours.txt");
  // main's e2e.sh: two phases, no E2E_SKIPPED_FILE.
  phase("phase 1", [["a.spec.ts", "shots", "skipped"]]);
  phase("phase 2", [["b.spec.ts", "gap", "skipped"]]);
  expect(readFileSync(baselinePath(dir), "utf8")).toBe(
    "a.spec.ts > shots\nb.spec.ts > gap\n"
  );
  // the branch's e2e.sh: one phase, its own file.
  phase(
    "one phase",
    [
      ["a.spec.ts", "shots", "skipped"],
      ["b.spec.ts", "gap", "skipped"],
    ],
    { E2E_SKIPPED_FILE: ours }
  );
  const diff = run(["--new-skips", ours]);
  expect(diff.status).toBe(0);
  expect(diff.stdout).toContain("e2e: skipped on main (2):");
  expect(diff.stdout).toContain("e2e: skipped here but not on main: none");
  // the baseline is used once.
  expect(existsSync(baselinePath(dir))).toBe(false);
});

test("a test skipped here but not on main fails the diff and is named", () => {
  const ours = path.join(dir, "ours.txt");
  phase("one phase", [["a.spec.ts", "shots", "skipped"]]);
  phase(
    "one phase",
    [
      ["a.spec.ts", "shots", "skipped"],
      ["c.spec.ts", "new data skip", "skipped"],
    ],
    { E2E_SKIPPED_FILE: ours }
  );
  const diff = run(["--new-skips", ours]);
  expect(diff.status).toBe(1);
  expect(diff.stdout).toContain(
    "e2e: FAIL skipped here but not on main (1):\ne2e:   c.spec.ts > new data skip"
  );
});

test("phase 1 restarts the file, so a stale list never carries over", () => {
  phase("phase 1", [["old.spec.ts", "stale", "skipped"]]);
  phase("phase 1", [["a.spec.ts", "shots", "skipped"]]);
  expect(readFileSync(baselinePath(dir), "utf8")).toBe("a.spec.ts > shots\n");
});

test("with no main list it says so and passes", () => {
  const ours = path.join(dir, "ours.txt");
  writeFileSync(ours, "a.spec.ts > shots\n");
  const diff = run(["--new-skips", ours]);
  expect(diff.status).toBe(0);
  expect(diff.stdout).toContain("no main skipped list for this workspace");
});
