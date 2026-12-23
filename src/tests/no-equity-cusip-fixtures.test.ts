/**
 * US-453 guardrail 4 (docs/cusip-source.md): no equity or ELN CUSIP, and
 * no JPMorgan or SEC file, in the test fixtures. Equities and ETFs such as
 * JEPI are matched by ticker. US Treasury CUSIPs (issuer 912) are public
 * Treasury data and allowed.
 *
 * @vitest-environment node
 */
import fs from "fs";
import path from "path";
import { describe, expect, test } from "vitest";

const DIRS = ["src/tests/fixtures", "tests/e2e/fixtures"];

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [p];
  });
}

/** True for a 9-character CUSIP whose check digit is right. */
function isCusip(value: string): boolean {
  if (!/^[0-9A-Z]{8}[0-9]$/.test(value) || !/[0-9]/.test(value.slice(0, 8))) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 8; i++) {
    const c = value[i];
    let v = /[0-9]/.test(c) ? Number(c) : c.charCodeAt(0) - 55;
    if (i % 2 === 1) v *= 2;
    sum += Math.floor(v / 10) + (v % 10);
  }
  return (10 - (sum % 10)) % 10 === Number(value[8]);
}

describe("fixtures: no equity CUSIP, no JPMorgan or SEC file (guardrail 4)", () => {
  const all = DIRS.flatMap((d) => files(path.resolve(d)));

  test("every CUSIP in a fixture is a US Treasury one", () => {
    const found: string[] = [];
    for (const file of all) {
      const text = fs.readFileSync(file, "utf-8");
      for (const token of new Set(text.match(/\b[0-9A-Z]{9}\b/g) ?? [])) {
        if (isCusip(token) && !token.startsWith("912") && !/^0+$/.test(token)) {
          found.push(`${path.relative(process.cwd(), file)}: ${token}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  test("no fixture file is a JPMorgan or SEC document", () => {
    expect(
      all
        .map((f) => path.basename(f))
        .filter((name) => /jpmorgan|jpm\b|(^|[^a-z])sec([^a-z]|$)/i.test(name))
    ).toEqual([]);
  });

  test("the check-digit test itself recognises a CUSIP", () => {
    // A Treasury note's CUSIP, then the same with a wrong check digit.
    expect(isCusip("91282CMM0")).toBe(true);
    expect(isCusip("91282CMM1")).toBe(false);
    expect(isCusip("JEPI")).toBe(false);
  });
});
