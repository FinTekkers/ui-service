/**
 * US-389 metrics 1-4 at render level: /benchmark/methodology. The header
 * (eyebrow, H1) then exactly six named sections in order, inside the public
 * shell with "AI Benchmark" current; an areas card with no table and a
 * products table of 15; the back, practice-set and Contact us links; the
 * figures 141 and 24; no banned words and no max-width on any paragraph;
 * and a static page (no form, no load file). FreeHeader keeps its lede cap
 * by default.
 *
 * US-462 metric 5: the copy names the 40-char Valuation-bench commit of
 * docs/site/methodology-page.md it comes from (shown and linked), has the
 * Fed P&L product row and both kits, and the Analyst text no longer says
 * numpy only (only the Plain kit, as the md says).
 *
 * US-498 metric 2: the page shows no difficulty level and no partial
 * credit; a task passes only if every answer in it is right.
 *
 * US-532 metrics 2 and 4: the page no longer names the old track, rows
 * from before kits, or the latest version; it reads "the practice set"
 * and shows no version text.
 */
import { render, screen, within } from "@testing-library/svelte";
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import MethodologyPage from "../routes/benchmark/methodology/+page.svelte";
import FreeHeader from "../components/free/FreeHeader.svelte";
import {
  ANALYST_TEXT,
  AREAS_INTRO,
  KITS_COMPARED,
  KIT_BLOCKS,
  MD_SOURCE_COMMIT,
  PRACTICE_SET,
  PRODUCTS,
  TRACKS,
} from "$lib/benchmark/methodology";

const REPO = "https://github.com/FinTekkers/Valuation-bench";
const SECTIONS = [
  "Tracks",
  "Areas, by track",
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

  test("areas card: the areas intro and no table", () => {
    render(MethodologyPage);
    const card = region("Areas, by track");
    expect(card).toHaveTextContent(AREAS_INTRO);
    expect(within(card).queryByRole("table")).toBeNull();
  });

  test("products table: 15 rows, each with an example", () => {
    render(MethodologyPage);
    const name = "Products covered";
    expect(headers(name)).toEqual(["Product", "Example task"]);
    const rows = bodyRows(name);
    expect(rows).toHaveLength(15);
    expect(rows).toHaveLength(PRODUCTS.length);
    expect(rows[0][0]).toBe("US Treasury bills");
    expect(rows[14][0]).toBe("Option strategies");
    for (const [product, example] of rows) {
      expect(product).not.toBe("");
      expect(example).not.toBe("");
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
    const text = container.textContent ?? "";
    expect(text).toContain(KITS_COMPARED);
    expect(text).not.toMatch(/private|hidden|test set/i);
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

describe("/benchmark/methodology, synced for kits and Fed P&L (US-462)", () => {
  const MD_URL = `${REPO}/blob/${MD_SOURCE_COMMIT}/docs/site/methodology-page.md`;

  test("names and links the 40-char md commit it was copied from", () => {
    expect(MD_SOURCE_COMMIT).toMatch(/^[0-9a-f]{40}$/);
    render(MethodologyPage);
    const link = screen.getByRole("link", { name: MD_SOURCE_COMMIT });
    expect(link).toHaveAttribute("href", MD_URL);
    expect(link.closest("p")).toHaveTextContent(
      `Adapted from docs/site/methodology-page.md at commit ${MD_SOURCE_COMMIT}`
    );
  });

  test("the products table has the Fed P&L row, from the Fed's raw records", () => {
    const fed = PRODUCTS.find((p) => p.product === "Fed P&L");
    expect(fed).toEqual({
      product: "Fed P&L",
      example:
        "From the Fed's raw records of its Treasury holdings, purchases, sales and auctions, with prices and CPI, work out what the portfolio made or lost over a period, split into interest, maturities, sales and change in market value.",
    });
    render(MethodologyPage);
    const rows = bodyRows("Products covered");
    const i = rows.findIndex((r) => r[0] === "Fed P&L");
    expect(rows[i]).toEqual([fed?.product, fed?.example]);
    // Where the md puts it: after bond portfolios, before common stock.
    expect(rows[i - 1][0]).toBe("Bond portfolios and accounts");
    expect(rows[i + 1][0]).toBe("Common stock");
  });

  test("Tracks shows both kits and the kits paragraph", () => {
    expect(KIT_BLOCKS.map((k) => k.id)).toEqual(["plain", "ledger-models"]);
    render(MethodologyPage);
    const tracks = region("Tracks");
    expect(
      within(tracks).getByRole("heading", { name: "Kits" })
    ).toBeInTheDocument();
    for (const k of KIT_BLOCKS) {
      const heading = within(tracks).getByRole("heading", { name: k.title });
      expect(heading.parentElement).toHaveTextContent(k.text);
    }
    expect(tracks).toHaveTextContent(KITS_COMPARED);
  });

  test("the Analyst text no longer says numpy only; only the Plain kit does", () => {
    expect(TRACKS.find((t) => t.title === "Analyst")?.text).toBe(ANALYST_TEXT);
    expect(ANALYST_TEXT).not.toMatch(/numpy/);
    const { container } = render(MethodologyPage);
    const plain = KIT_BLOCKS.find((k) => k.id === "plain")?.text ?? "";
    const text = (container.textContent ?? "").replace(plain, "");
    expect(text).not.toContain("numpy only");
  });

  test("no scored windows or CUSIP subset", () => {
    const { container } = render(MethodologyPage);
    expect(container.textContent).not.toMatch(/scored windows|CUSIP subset/i);
  });
});

describe("/benchmark/methodology without difficulty levels (US-498 metric 2)", () => {
  test("no difficulty level or partial credit; a task passes only if every answer in it is right", () => {
    const { container } = render(MethodologyPage);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(
      /Level|Single-step|Multi-step|Market conventions|Messy data/
    );
    expect(text).not.toMatch(/difficulty level/i);
    expect(text).not.toMatch(/partial credit/i);
    expect(text).toContain(
      "A task passes only if every answer in it is right."
    );
    const scoring = within(region("How answers are checked and scored"));
    const heading = scoring.getByRole("heading", { name: "Pass or fail" });
    expect(heading).toBeInTheDocument();
  });
});

describe("/benchmark/methodology without versions or history (US-532 metrics 2 and 4)", () => {
  test("none of the removed phrases or latest version's; the practice set is public", () => {
    const { container } = render(MethodologyPage);
    const text = container.textContent ?? "";
    expect(text).not.toContain("Earlier results called this track tool-use");
    expect(text).not.toContain("rows from before kits existed");
    expect(text).not.toContain(
      "Compare kits only between rows with the same test set and task count."
    );
    expect(text).not.toContain("latest version's");
    expect(text).toContain("The practice set is public");
  });

  test("no version text in text, aria-label or sr-only text", () => {
    const { container } = render(MethodologyPage);
    expect(container.textContent ?? "").not.toMatch(/v\d+\.\d+/);
    expect(container.textContent ?? "").not.toMatch(/test set v/i);
    const labelled = [...container.querySelectorAll("[aria-label]")]
      .map((el) => el.getAttribute("aria-label") ?? "")
      .join("\n");
    expect(labelled).not.toMatch(/v\d+\.\d+/);
    expect(labelled).not.toMatch(/test set v/i);
    const hidden = [...container.querySelectorAll(".visually-hidden")]
      .map((el) => el.textContent ?? "")
      .join("\n");
    expect(hidden).not.toMatch(/v\d+\.\d+/);
    expect(hidden).not.toMatch(/test set v/i);
  });
});
