/**
 * US-526: the old chrome is gone — the sign-in stylesheets and brand page,
 * the unused sign-in shell, the old top bar and side menu, and the stale
 * build output — and nothing under src/ imports them any more.
 * (DashboardSideBar went in US-522; it stays gone.)
 *
 * What stays, and why (named in the PR): _legacy-shell.scss (GraphSection
 * on /, the button-style mixin behind .button), _variables.scss (in wide
 * use), the body:has() hide rules (free-shell.test.ts pins the /free
 * copy), and IconLink (dead, but outside this item's list).
 */
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

const DELETED = [
  "src/login.scss",
  "src/login.css",
  "src/login.css.map",
  "src/style.css",
  "src/style.css.map",
  "src/components/login/LoginBrandPage.svelte",
  "src/components/login/LoginForm.svelte",
  "src/components/Navbar.svelte",
  "src/components/SidebarNav.svelte",
  "src/components/DashboardSideBar.svelte",
  "src/lib/store/store.ts",
];

/** Every source file, except this test (which names the deleted files). */
function srcFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = path.join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(svelte|ts|js|scss|css)$/.test(entry)) out.push(full);
    }
  };
  walk(path.resolve("src"));
  return out.filter((f) => !f.endsWith("old-chrome-removals.test.ts"));
}

/** An import of a component, whitespace-tolerantly (never a mere mention). */
const componentImport = (base: string) =>
  new RegExp(
    `import[^;"']*\\b${base}\\b|from\\s*["'][^"']*${base}(\\.svelte)?["']`
  );

describe("US-526 removals", () => {
  test.each(DELETED)("%s is gone", (file) => {
    expect(existsSync(path.resolve(file))).toBe(false);
  });

  test("no file imports login.scss", () => {
    const hits = srcFiles().filter((f) =>
      /@import[^;]*login\.scss|from\s*["'][^"']*login\.scss["']/.test(
        readFileSync(f, "utf8")
      )
    );
    expect(hits).toEqual([]);
  });

  test("no file references login.css or the stale style.css", () => {
    const hits = srcFiles().filter((f) =>
      /(?<![\w-])(login|style)\.css\b/.test(readFileSync(f, "utf8"))
    );
    expect(hits).toEqual([]);
  });

  test.each(["LoginBrandPage", "LoginForm", "DashboardSideBar"])(
    "no file imports %s",
    (base) => {
      const hits = srcFiles().filter((f) =>
        componentImport(base).test(readFileSync(f, "utf8"))
      );
      expect(hits).toEqual([]);
    }
  );

  test("no file mentions selectedDashboardMenu", () => {
    const hits = srcFiles().filter((f) =>
      /\bselectedDashboardMenu\b/.test(readFileSync(f, "utf8"))
    );
    expect(hits).toEqual([]);
  });

  test.each(["Navbar", "SidebarNav"])(
    "no file imports the old %s component",
    (base) => {
      // Comments still name the deleted files; only an import counts.
      const hits = srcFiles().filter((f) =>
        new RegExp(
          `import\\s+${base}\\s+from|from\\s*["'][^"']*components/${base}\\.svelte["']|<${base}[\\s>]`
        ).test(readFileSync(f, "utf8"))
      );
      expect(hits).toEqual([]);
    }
  );

  test("style.scss keeps no top-bar, side-menu or sign-in rules", () => {
    const style = readFileSync(path.resolve("src/style.scss"), "utf8");
    expect(style).not.toMatch(/\.navigation_bar\s*\{/);
    expect(style).not.toMatch(/\.body-cover\s*\{/);
    expect(style).not.toMatch(/\.form\s*\{/);
  });
});
