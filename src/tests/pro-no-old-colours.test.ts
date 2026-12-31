/**
 * US-521 (metric 3): no old teal/dark hex value remains in the signed-in
 * routes, their components, or the shared SCSS variables. The menu and top
 * bar keep the old values through src/styles/_legacy-shell.scss until item
 * 2 — that file sits outside these paths on purpose, so this grep skips it.
 */
import { describe, expect, test } from "vitest";
import * as fs from "fs";
import * as path from "path";

const BANNED = /#(0c3a46|1b6f85|258ea8|164e63|7cd2ba|a0adb7|05192a|071f29)/i;

function textFiles(root: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) out.push(...textFiles(full));
    else out.push(full);
  }
  return out;
}

describe("Pro redesign – no old colours in signed-in code", () => {
  const scanned = [
    ...textFiles(path.resolve("src/routes/(authenticated)")),
    ...textFiles(path.resolve("src/components")),
    path.resolve("src/styles/_variables.scss"),
  ];

  test("the scan covers files (a vacuous pass proves nothing)", () => {
    expect(scanned.length).toBeGreaterThan(0);
  });

  test("none of the 8 old hex values appears, in any case", () => {
    const offenders: string[] = [];
    for (const file of scanned) {
      const content = fs.readFileSync(file, "utf-8");
      const match = content.match(BANNED);
      if (match) offenders.push(`${file}: ${match[0]}`);
    }
    expect(offenders).toEqual([]);
  });
});
