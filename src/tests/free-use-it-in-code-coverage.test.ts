/**
 * US-425: every data page under src/routes/free/ has a "Use it in code"
 * section with a TypeScript and a Python FreeCodeCard, each with a
 * non-empty note. It reads the page source, so it needs no network and no
 * load data. It proves the markup exists, not what a visitor sees; the
 * per-page *-code-section tests render the pages.
 *
 * A note written as `note={NAME}` is resolved: from a string `const` in
 * the page's own script, or by importing the named export from the module
 * the page imports it from. Any other expression fails as unproven.
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import { dirname, join, resolve } from "path";
import { describe, expect, test } from "vitest";

const ROOT = resolve(__dirname, "../..");
const FREE = join(ROOT, "src/routes/free");

// By exact path under src/routes/free/, never a pattern.
const EXCLUDED: Record<string, string> = {
  "request/+page.svelte":
    "The data request form, not a data page: it has no dataset to call from code.",
};

const LANGS = ["TypeScript", "Python"] as const;

/** Every +page.svelte under src/routes/free/, relative to it. */
function freePages(): string[] {
  return readdirSync(FREE, { recursive: true, encoding: "utf8" })
    .map((p) => p.split("\\").join("/"))
    .filter((p) => p === "+page.svelte" || p.endsWith("/+page.svelte"))
    .sort();
}

type Note =
  | { kind: "missing" }
  | { kind: "literal"; text: string }
  | { kind: "name"; name: string }
  | { kind: "expression"; text: string };

type Card = { lang: string | null; note: Note };

/** The page's <FreeCodeCard ... /> tags after "Use it in code", across line breaks. */
function codeCards(source: string): Card[] {
  const start = source.indexOf("Use it in code");
  if (start < 0) return [];
  const cards: Card[] = [];
  for (const m of source
    .slice(start)
    .matchAll(/<FreeCodeCard\b([\s\S]*?)\/>/g)) {
    const attrs = m[1];
    const lang = /\blang="([^"]*)"/.exec(attrs)?.[1] ?? null;
    let note: Note = { kind: "missing" };
    const literal = /\bnote="([^"]*)"/.exec(attrs);
    const expr = /\bnote=\{([^}]*)\}/.exec(attrs);
    if (literal) note = { kind: "literal", text: literal[1] };
    else if (expr) {
      const text = expr[1].trim();
      note = /^[A-Za-z_$][\w$]*$/.test(text)
        ? { kind: "name", name: text }
        : { kind: "expression", text };
    }
    cards.push({ lang, note });
  }
  return cards;
}

/** A module specifier as an absolute path ($lib or relative to the page). */
function modulePath(spec: string, pageFile: string): string | null {
  if (spec.startsWith("$lib/")) return join(ROOT, "src/lib", spec.slice(5));
  if (spec.startsWith(".")) return resolve(dirname(pageFile), spec);
  return null;
}

/** NAME's string value: a page-local const literal, or an imported export. */
async function resolveName(
  source: string,
  name: string,
  pageFile: string
): Promise<string | undefined> {
  const local = new RegExp(
    `\\bconst\\s+${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|\`([^\`$]*)\`)`
  ).exec(source);
  if (local) return local[1] ?? local[2] ?? local[3];

  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const names = m[1]
      .split(",")
      .map((n) => n.trim())
      .filter((n) => !n.startsWith("type "));
    if (!names.includes(name)) continue;
    const path = modulePath(m[2], pageFile);
    if (!path) return undefined;
    const mod = await import(/* @vite-ignore */ path);
    const value = Object.prototype.hasOwnProperty.call(mod, name)
      ? mod[name]
      : undefined;
    return typeof value === "string" ? value : undefined;
  }
  return undefined;
}

/** What's wrong with a page's "Use it in code" section; [] if nothing. */
async function sectionProblems(
  source: string,
  pageFile: string
): Promise<string[]> {
  if (!source.includes("Use it in code"))
    return ['no "Use it in code" section'];
  const cards = codeCards(source);
  const problems: string[] = [];
  for (const lang of LANGS) {
    const own = cards.filter((c) => c.lang === lang);
    if (own.length === 0) {
      problems.push(`no ${lang} FreeCodeCard in the section`);
      continue;
    }
    for (const { note } of own) {
      let text: string | undefined;
      if (note.kind === "missing") {
        problems.push(`${lang} card has no note`);
        continue;
      }
      if (note.kind === "expression") {
        problems.push(`${lang} card's note {${note.text}} can't be checked`);
        continue;
      }
      if (note.kind === "literal") text = note.text;
      else text = await resolveName(source, note.name, pageFile);
      if (text === undefined) {
        problems.push(
          `${lang} card's note ${
            note.kind === "name" ? note.name : ""
          } isn't a string`
        );
      } else if (text.trim() === "") {
        problems.push(`${lang} card's note is empty`);
      }
    }
  }
  return problems;
}

/**
 * A page's problems. A page with no section of its own that renders one
 * other +page.svelte (as /free renders ./soma) is checked through it.
 */
async function pageProblems(page: string): Promise<string[]> {
  const file = join(FREE, page);
  const source = readFileSync(file, "utf8");
  if (!source.includes("Use it in code")) {
    const imports = [
      ...source.matchAll(
        /import\s+(\w+)\s+from\s+"(\.{1,2}\/[^"]*\+page\.svelte)"/g
      ),
    ];
    if (imports.length === 1 && source.includes(`<${imports[0][1]}`)) {
      const target = resolve(dirname(file), imports[0][2]);
      return sectionProblems(readFileSync(target, "utf8"), target);
    }
  }
  return sectionProblems(source, file);
}

describe("/free pages: Use it in code", () => {
  const pages = freePages();
  const dataPages = pages.filter(
    (p) => !Object.prototype.hasOwnProperty.call(EXCLUDED, p)
  );

  test("finds the pages, including /free itself, and not the /free/spy redirect", () => {
    expect(pages).toContain("+page.svelte");
    expect(pages).toContain("soma/+page.svelte");
    // /free/spy is a +server.ts redirect to /free/etf/spy.
    expect(existsSync(join(FREE, "spy/+server.ts"))).toBe(true);
    expect(pages).not.toContain("spy/+page.svelte");
    expect(dataPages.length).toBeGreaterThanOrEqual(8);
  });

  test("excludes only /free/request, by a name that exists, with a reason", () => {
    expect(Object.keys(EXCLUDED)).toEqual(["request/+page.svelte"]);
    for (const [page, reason] of Object.entries(EXCLUDED)) {
      expect(pages).toContain(page);
      expect(reason.trim()).not.toBe("");
    }
  });

  test.each(dataPages)(
    "%s has the section, both samples and their notes",
    async (page) => {
      expect(await pageProblems(page)).toEqual([]);
    }
  );
});

describe("the section checker", () => {
  const FILE = join(FREE, "new-page/+page.svelte");
  const section = (ts: string, py: string) => `
<script lang="ts">
  const NOTE = "The page adds things up.";
  const BLANK = "  ";
</script>
<section>
  <p class="eyebrow">Use it in code</p>
  <FreeCodeCard
    title="Sample"
    lang="TypeScript"
    source={tsSample}
    ${ts}
  />
  <FreeCodeCard title="Sample" lang="Python" source={pySample} ${py} />
</section>`;

  test("passes a section with both samples and their notes", async () => {
    expect(
      await sectionProblems(section("note={NOTE}", 'note="Literal."'), FILE)
    ).toEqual([]);
  });

  test("fails a new data page with no section", async () => {
    const page = `<script lang="ts">export let data;</script>\n<h1>New</h1>`;
    expect(await sectionProblems(page, FILE)).toEqual([
      'no "Use it in code" section',
    ]);
  });

  test("fails a section missing the Python sample", async () => {
    const page = section("note={NOTE}", "note={NOTE}").replace(
      'lang="Python"',
      'lang="Go"'
    );
    expect(await sectionProblems(page, FILE)).toEqual([
      "no Python FreeCodeCard in the section",
    ]);
  });

  test.each([
    ['note=""', "Python card's note is empty"],
    ["note={BLANK}", "Python card's note is empty"],
    ["", "Python card has no note"],
    ["note={UNKNOWN}", "Python card's note UNKNOWN isn't a string"],
    ["note={x ? a : b}", "Python card's note {x ? a : b} can't be checked"],
  ])("fails a sample with %j", async (py, problem) => {
    expect(await sectionProblems(section("note={NOTE}", py), FILE)).toEqual([
      problem,
    ]);
  });

  test("resolves a note imported from $lib", async () => {
    const page = section(
      "note={TIPS_CODE_NOTE}",
      "note={TIPS_CODE_NOTE}"
    ).replace(
      "</script>",
      'import { TIPS_CODE_NOTE, type TipsPageData } from "$lib/free/tips";\n</script>'
    );
    expect(await sectionProblems(page, FILE)).toEqual([]);
  });
});
