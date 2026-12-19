/**
 * US-389 metrics 1-4 at render level: /benchmark/methodology. The header
 * (eyebrow, H1) then exactly six named sections in order, inside the public
 * shell with "AI Benchmark" current; a levels table of 4 rows and a products
 * table of 14; the back, practice-set and Contact us links; the figures 141
 * and 24; no banned words and no max-width on any paragraph; and a static
 * page (no form, no load file). FreeHeader keeps its lede cap by default.
 */
import { render, screen, within } from "@testing-library/svelte";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import MethodologyPage from "../routes/benchmark/methodology/+page.svelte";
import FreeHeader from "../components/free/FreeHeader.svelte";
import {
  METHOD_LEVELS,
  PRACTICE_SET,
  PRODUCTS,
} from "$lib/benchmark/methodology";

const REPO = "https://github.com/FinTekkers/Valuation-bench";
const SECTIONS = [
  "Tracks",
  "Areas and levels, by track",
  "Products covered",
  "How answers are checked and scored",
  "Practice set",
  "Get your model on the board",
];

const region = (name: string) => screen.getByRole("region", { name });

/** A table's body rows, each as its row header plus its cells' text. */
function bodyRows(name: string): string[][] {
  const table = within(region(name)).getByRole("table");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) =>
      [
        ...within(tr).getAllByRole("rowheader"),
        ...within(tr).getAllByRole("cell"),
      ].map((c) => c.textContent?.trim() ?? "")
    );
}

function headers(name: string): string[] {
  const table = within(region(name)).getByRole("table");
  return within(table)
    .getAllByRole("columnheader")
    .map((th) => th.textContent?.trim() ?? "");
}

describe("/benchmark/methodology", () => {
  test("header then exactly six sections in order, in the public shell with AI Benchmark current", () => {
    const { container } = render(MethodologyPage);
    expect(screen.getByText("AI benchmark · Method")).toBeInTheDocument();
    const h1 = screen.getByRole("heading", {
      level: 1,
      name: "How the Valuation Bench works",
    });
    const regions = screen.getAllByRole("region");
    expect(
      regions.map((r) => r.querySelector("h2")?.textContent?.trim())
    ).toEqual(SECTIONS);
    expect(
      h1.compareDocumentPosition(regions[0]) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(
      within(nav).getByRole("link", { name: "AI Benchmark" })
    ).toHaveAttribute("aria-current", "page");
    expect(container.querySelector(".ft-free main")).not.toBeNull();
    expect(screen.getByRole("contentinfo")).toBeInTheDocument();
    expect(container.querySelector("form")).toBeNull();
  });

  test("levels table: Level | What it tests | Closed-book | Analyst and 4 rows", () => {
    render(MethodologyPage);
    const name = "Areas and levels, by track";
    expect(headers(name)).toEqual([
      "Level",
      "What it tests",
      "Closed-book",
      "Analyst",
    ]);
    const rows = bodyRows(name);
    expect(rows).toHaveLength(4);
    expect(rows).toHaveLength(METHOD_LEVELS.length);
    expect(rows.map((r) => r[0])).toEqual([
      "Single-step",
      "Multi-step",
      "Market conventions",
      "Messy data",
    ]);
    for (const r of rows) {
      expect(r).toHaveLength(4);
      expect(r.every((c) => c.length > 0)).toBe(true);
    }
  });

  test("products table: 14 rows, each with an example and a level", () => {
    render(MethodologyPage);
    const name = "Products covered";
    expect(headers(name)).toEqual(["Product", "Example task", "Level"]);
    const rows = bodyRows(name);
    expect(rows).toHaveLength(14);
    expect(rows).toHaveLength(PRODUCTS.length);
    expect(rows[0][0]).toBe("US Treasury bills");
    expect(rows[13][0]).toBe("Option strategies");
    for (const [product, example, level] of rows) {
      expect(product).not.toBe("");
      expect(example).not.toBe("");
      expect(level).not.toBe("");
    }
  });

  test("links: back to /benchmark, the practice set on GitHub, Contact us", () => {
    render(MethodologyPage);
    expect(
      screen.getByRole("link", { name: "← Back to the leaderboard" })
    ).toHaveAttribute("href", "/benchmark");
    const practice = within(region("Practice set")).getByRole("link", {
      name: /practice set on GitHub/,
    });
    expect(practice.getAttribute("href")).toMatch(
      new RegExp(`^${REPO.replace(/[.]/g, "\\.")}`)
    );
    expect(practice).toHaveAttribute("href", PRACTICE_SET.url);
    const board = region("Get your model on the board");
    expect(
      within(board).getByRole("link", { name: "Contact us" })
    ).toHaveAttribute("href", "/contactus");
    expect(within(board).getByRole("link", { name: "GitHub" })).toHaveAttribute(
      "href",
      REPO
    );
  });

  test("the practice set shows 141 tasks and 24 data tasks", () => {
    render(MethodologyPage);
    expect(PRACTICE_SET.tasks).toBe(141);
    expect(PRACTICE_SET.dataTasks).toBe(24);
    const text = region("Practice set").textContent ?? "";
    expect(text).toContain("141 tasks");
    expect(text).toContain("24 data tasks");
  });

  test("no private, hidden or test set; no paragraph has a max-width", () => {
    const { container } = render(MethodologyPage);
    expect(container.textContent).not.toMatch(/private|hidden|test set/i);
    const paragraphs = [...container.querySelectorAll("p")];
    expect(paragraphs.length).toBeGreaterThan(0);
    for (const p of paragraphs) {
      expect(p.getAttribute("class") ?? "").not.toMatch(/max-w-/);
      expect(p.getAttribute("style") ?? "").not.toMatch(/max-width/);
    }
    expect(container.querySelector(".lede")).toHaveClass("full");
  });

  test("static: no +page.server.ts or +page.ts under the route", () => {
    const dir = path.resolve("src/routes/benchmark/methodology");
    expect(existsSync(path.join(dir, "+page.svelte"))).toBe(true);
    for (const f of [
      "+page.server.ts",
      "+page.ts",
      "+page.server.js",
      "+page.js",
    ]) {
      expect(existsSync(path.join(dir, f))).toBe(false);
    }
  });
});

describe("FreeHeader", () => {
  test("without fullWidthLede the lede keeps its default (no full class)", () => {
    const { container } = render(FreeHeader);
    const lede = container.querySelector(".lede");
    expect(lede).not.toBeNull();
    expect(lede).not.toHaveClass("full");
  });
});
