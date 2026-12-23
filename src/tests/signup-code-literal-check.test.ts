/**
 * US-446 metric 1: scripts/checks/signup-code-literal.sh fails on a planted
 * sign-up code literal in src/ and passes on a clean tree and on this repo.
 * Each case runs the check against a temp fixture tree.
 *
 * The planted lines are built by concatenation so this file does not trip
 * the check it tests.
 *
 * @vitest-environment node
 */
import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, describe, expect, test } from "vitest";

const CHECK = path.resolve(
  __dirname,
  "../../scripts/checks/signup-code-literal.sh"
);

const CONST_NAME = "SIGNUP" + "_CODE";
const PROVISION = "brokerProvision" + "ApiKey(";
const FAKE_CODE = "PLANTED" + "-FAKE-CODE";

const trees: string[] = [];

afterEach(() => {
  for (const dir of trees.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

/** A temp tree with a clean src/ file plus the given files. */
function tree(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "signup-literal-"));
  trees.push(root);
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(
    path.join(root, "src/clean.ts"),
    "const code = process.env.FINTEKKERS_SIGNUP_CODE;\n"
  );
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

/** The check's exit code and output against `root`. */
function runCheck(
  root: string,
  env: Record<string, string | undefined> = {}
): { status: number; output: string } {
  const childEnv = { ...process.env, ...env };
  if (env.FINTEKKERS_SIGNUP_CODE === undefined) {
    delete childEnv.FINTEKKERS_SIGNUP_CODE;
  }
  try {
    const out = execFileSync("bash", [CHECK, root], {
      stdio: "pipe",
      env: childEnv,
    });
    return { status: 0, output: out.toString() };
  } catch (e: any) {
    return {
      status: e.status ?? 1,
      output: `${e.stdout ?? ""}${e.stderr ?? ""}`,
    };
  }
}

describe("signup-code-literal.sh", () => {
  test("passes on a clean tree with the variable unset", () => {
    expect(runCheck(tree()).status).toBe(0);
  });

  test("passes on this repo", () => {
    expect(runCheck(path.resolve(__dirname, "../..")).status).toBe(0);
  });

  test("fails on a planted quoted constant in src/ and names the file", () => {
    const root = tree({
      "src/tests/a.test.ts": `const ${CONST_NAME} = "${FAKE_CODE}";\n`,
    });
    const { status, output } = runCheck(root);
    expect(status).toBe(1);
    expect(output).toContain("src/tests/a.test.ts");
  });

  test("fails on a quoted third argument, also across lines", () => {
    const oneLine = tree({
      "src/routes/a.ts": `await ${PROVISION}email, name, '${FAKE_CODE}');\n`,
    });
    expect(runCheck(oneLine).status).toBe(1);
    const split = tree({
      "src/routes/b.ts": `await ${PROVISION}\n  email,\n  name,\n  "${FAKE_CODE}"\n);\n`,
    });
    const { status, output } = runCheck(split);
    expect(status).toBe(1);
    expect(output).toContain("src/routes/b.ts");
  });

  test("passes when the third argument is the env value", () => {
    const root = tree({
      "src/routes/a.ts": `await ${PROVISION}email, name, signupCode);\n`,
    });
    expect(runCheck(root).status).toBe(0);
  });

  test("skips node_modules", () => {
    const root = tree({
      "src/node_modules/lib/a.js": `const ${CONST_NAME} = "${FAKE_CODE}";\n`,
    });
    expect(runCheck(root).status).toBe(0);
  });

  test("with the variable set, fails on a file holding its value, printing the name only", () => {
    const root = tree({
      "README.md": `The code is ${FAKE_CODE}.\n`,
    });
    const { status, output } = runCheck(root, {
      FINTEKKERS_SIGNUP_CODE: FAKE_CODE,
    });
    expect(status).toBe(1);
    expect(output).toContain("README.md");
    expect(output).not.toContain(FAKE_CODE);
    expect(runCheck(tree(), { FINTEKKERS_SIGNUP_CODE: FAKE_CODE }).status).toBe(
      0
    );
  });
});
