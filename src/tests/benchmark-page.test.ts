/**
 * US-386 metrics 1-4 at render level: /benchmark from a fixture
 * leaderboard.json. Each tab ranks its rows; the Reasoning and Break down
 * by selectors filter and switch columns; a row's Model-cell button shows
 * its convention errors exactly as in the fixture; How it works links to
 * the repo and (US-389) to /benchmark/methodology; Contact us links to /contactus; the nav has exactly one new
 * link; no form; and with no results the page says "Results unavailable"
 * and keeps How it works and Contact us. File text is never raw HTML.
 */
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import BenchmarkPage from "../routes/benchmark/+page.svelte";
import {
  parseLeaderboard,
  type LeaderboardView,
} from "$lib/benchmark/leaderboard";

const REPO = "https://github.com/FinTekkers/Valuation-bench";
const NAV = [
  "Free data explorer",
  "AI Benchmark",
  "Pro register/login",
  "Contact",
];

function fixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve("src/tests/fixtures/benchmark-leaderboard.json"),
      "utf8"
    )
  );
}

function renderWith(raw: unknown = fixture()) {
  const leaderboard = parseLeaderboard(raw) as LeaderboardView;
  expect(leaderboard).not.toBeNull();
  return render(BenchmarkPage, { props: { data: { leaderboard } } });
}

/** The table's body rows as [model, reasoning, overall] text. */
function rows(): string[][] {
  const table = screen.getByRole("table");
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => {
      const cells = within(tr).getAllByRole("cell");
      const button = within(cells[1]).getByRole("button");
      return [
        button.firstChild?.textContent?.trim() ?? "",
        cells[2].textContent?.trim() ?? "",
        cells[3].textContent?.trim() ?? "",
      ];
    });
}

const headers = () =>
  within(screen.getByRole("table"))
    .getAllByRole("columnheader")
    .map((th) => th.textContent?.trim());

const errorsCard = () =>
  screen.getByRole("region", { name: /^Why .* misses$|^Convention errors$/ });

function errorItems(): string[][] {
  return within(errorsCard())
    .getAllByRole("listitem")
    .map((li) =>
      [...li.querySelectorAll("span")].map((s) => s.textContent?.trim() ?? "")
    );
}

function group(name: string) {
  return screen.getByRole("group", { name });
}

describe("/benchmark with results", () => {
  test("Closed-book is the default tab: one row per model and reasoning level, best first", () => {
    renderWith();
    const tab = screen.getByRole("tab", { name: "Closed-book" });
    expect(tab).toHaveAttribute("aria-selected", "true");
    expect(rows()).toEqual([
      ["Claude Opus 5.5", "High", "71.3"],
      ["Claude Opus 5.5", "Medium", "66.8"],
      ["Claude Sonnet 5.5", "Default", "63.9"],
      ["Muse Spark 1.3", "Default", "58.0"],
      ["Claude Haiku 4.5", "Low", "49.7"],
    ]);
  });

  test("Analyst leaves off models with no result there, each with a generic note", async () => {
    renderWith();
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    expect(screen.getByRole("tab", { name: "Analyst" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(rows()).toEqual([
      ["Claude Opus 5.5", "High", "82.6"],
      ["Claude Sonnet 5.5", "Default", "76.1"],
      ["Claude Opus 5.5", "Medium", "75.0"],
    ]);
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent(
      "Muse Spark 1.3 (Default) is not on this tab: it has no analyst result in this run."
    );
    expect(panel).toHaveTextContent(
      "Claude Haiku 4.5 (Low) is not on this tab: it has no analyst result in this run."
    );
  });

  test("the second tab is Analyst; its line and How it works say what the model may use", async () => {
    renderWith();
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent?.trim());
    expect(tabs).toEqual(["Closed-book", "Analyst"]);
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    const how = screen.getByRole("region", { name: "How it works" });
    for (const text of [
      screen.getByRole("tabpanel").textContent ?? "",
      within(how).getByRole("heading", { name: "Two tracks" }).parentElement
        ?.textContent ?? "",
    ]) {
      for (const phrase of [
        "Python",
        "numpy",
        "data files",
        "no internet",
        "no finance libraries",
      ]) {
        expect(text).toContain(phrase);
      }
    }
  });

  test.each(["analyst", "tool-use"])(
    'rows with track "%s" show under the Analyst tab',
    async (track) => {
      const raw = fixture();
      for (const r of raw.rows) {
        if (r.track !== "closed-book") r.track = track;
      }
      renderWith(raw);
      await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
      expect(rows()).toEqual([
        ["Claude Opus 5.5", "High", "82.6"],
        ["Claude Sonnet 5.5", "Default", "76.1"],
        ["Claude Opus 5.5", "Medium", "75.0"],
      ]);
    }
  );

  test("Break down by switches the four column headers, and levels go by name", async () => {
    const { container } = renderWith();
    expect(headers().slice(4)).toEqual([
      "Bonds",
      "Equities",
      "Rates & FX",
      "Options",
    ]);
    const by = group("Break down by");
    await fireEvent.click(within(by).getByRole("button", { name: "Level" }));
    expect(within(by).getByRole("button", { name: "Level" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    expect(headers().slice(4)).toEqual([
      "Single-step",
      "Multi-step",
      "Market conventions",
      "Messy data",
    ]);
    // Claude Sonnet 5.5's Messy data score is null in the fixture.
    const sonnet = within(screen.getByRole("table")).getAllByRole("row")[3];
    expect(
      within(sonnet)
        .getAllByRole("cell")
        .slice(4)
        .map((c) => c.textContent?.trim())
    ).toEqual(["88.3", "70.1", "52.0", "—"]);
    expect(container.textContent).not.toMatch(/\bL[1-4]\b/);
  });

  test("Reasoning lists All plus the track's levels; each filters, All shows every row", async () => {
    renderWith();
    const reasoning = group("Reasoning");
    const buttons = () =>
      within(reasoning)
        .getAllByRole("button")
        .map((b) => b.textContent?.trim());
    expect(buttons()).toEqual(["All", "High", "Medium", "Low", "Default"]);
    expect(
      within(reasoning).getByRole("button", { name: "All" })
    ).toHaveAttribute("aria-pressed", "true");
    for (const level of ["High", "Medium", "Low", "Default"]) {
      await fireEvent.click(
        within(reasoning).getByRole("button", { name: level })
      );
      const shown = rows();
      expect(shown.length).toBeGreaterThan(0);
      expect(shown.every(([, r]) => r === level)).toBe(true);
    }
    await fireEvent.click(
      within(reasoning).getByRole("button", { name: "All" })
    );
    expect(rows()).toHaveLength(
      fixture().rows.filter((r) => r.track === "closed-book").length
    );
  });

  test("Reasoning goes back to All when the new tab lacks the chosen level", async () => {
    renderWith();
    const reasoning = group("Reasoning");
    await fireEvent.click(
      within(reasoning).getByRole("button", { name: "Low" })
    );
    expect(rows()).toHaveLength(1);
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    expect(
      within(group("Reasoning")).getByRole("button", { name: "All" })
    ).toHaveAttribute("aria-pressed", "true");
    expect(rows()).toHaveLength(3);
  });

  test("the top row is selected on arrival, and a second row's errors match the fixture", async () => {
    renderWith();
    expect(
      screen.getByRole("heading", { name: "Why Claude Opus 5.5 (High) misses" })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([
      ["daycount-30-360-us", "Bonds", "18"],
      ["settle-T+0", "Rates & FX", "11"],
      ["clean-vs-dirty", "Bonds", "7"],
    ]);
    const first = screen.getByRole("button", {
      name: "Claude Opus 5.5 (High)",
    });
    expect(first).toHaveAttribute("aria-pressed", "true");
    expect(first.closest("tr")).toHaveClass("sel");

    const second = screen.getByRole("button", {
      name: "Claude Sonnet 5.5 (Default)",
    });
    await fireEvent.click(second);
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Sonnet 5.5 (Default) misses",
      })
    ).toBeInTheDocument();
    const want = (
      fixture().rows.find(
        (r) => r.model === "claude-cli:sonnet" && r.track === "closed-book"
      )?.convention_misses as {
        area: string;
        diagnosis: string;
        count: number;
      }[]
    ).map((m) => [
      m.diagnosis,
      { bonds: "Bonds", equities: "Equities", "rates-fx": "Rates & FX" }[
        m.area
      ],
      String(m.count),
    ]);
    expect(errorItems()).toEqual(want);
    expect(second.closest("tr")).toHaveClass("sel");
    expect(first.closest("tr")).not.toHaveClass("sel");
    expect(first).toHaveAttribute("aria-pressed", "false");
  });

  test("switching to a tab where the selected model has no result says so", async () => {
    renderWith();
    await fireEvent.click(
      screen.getByRole("button", { name: "Muse Spark 1.3 (Default)" })
    );
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    expect(
      screen.getByRole("heading", {
        name: "Why Muse Spark 1.3 (Default) misses",
      })
    ).toBeInTheDocument();
    expect(errorsCard()).toHaveTextContent("Not run on this track.");
  });

  test("arrow keys move between the tabs", async () => {
    renderWith();
    const closed = screen.getByRole("tab", { name: "Closed-book" });
    await fireEvent.keyDown(closed, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Analyst" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
  });

  test("header shows the run's test-set version, task count and month", () => {
    renderWith();
    expect(
      screen.getByRole("heading", { level: 1, name: "Valuation Bench" })
    ).toBeInTheDocument();
    expect(screen.getByText("AI benchmark")).toBeInTheDocument();
    expect(
      screen.getByText("Test set v0.1.0 · 400 tasks · run Dec 2026")
    ).toBeInTheDocument();
  });

  test("links: How it works to the repo, Contact us to /contactus; exact nav; no form", () => {
    const { container } = renderWith();
    const how = screen.getByRole("region", { name: "How it works" });
    expect(
      within(how).getByRole("link", { name: /Valuation-bench/ })
    ).toHaveAttribute("href", REPO);
    expect(
      within(how).getByRole("link", { name: "How the benchmark works →" })
    ).toHaveAttribute("href", "/benchmark/methodology");
    const contact = screen.getByRole("region", { name: "Contact us" });
    expect(
      within(contact).getByRole("link", { name: "Contact us" })
    ).toHaveAttribute("href", "/contactus");
    const nav = screen.getByRole("navigation", { name: "Primary" });
    const links = within(nav).getAllByRole("link");
    expect(links.slice(1).map((a) => a.textContent?.trim())).toEqual(NAV);
    expect(links[0]).toHaveAttribute("href", "/");
    expect(
      within(nav).getByRole("link", { name: "AI Benchmark" })
    ).toHaveAttribute("href", "/benchmark");
    expect(
      within(nav).getByRole("link", { name: "AI Benchmark" })
    ).toHaveAttribute("aria-current", "page");
    expect(container.querySelector("form")).toBeNull();
  });

  test("never shows fields outside the whitelist (tasks, answers, prompts)", () => {
    const raw = fixture();
    Object.assign(raw, {
      tasks: [{ id: "private-task-001", question: "SECRET-QUESTION" }],
      answers: { "private-task-001": "SECRET-ANSWER" },
      prompt: "SECRET-PROMPT",
    });
    Object.assign(raw.rows[1], {
      answers: { ytw: "SECRET-ANSWER" },
      prompt: "SECRET-PROMPT",
    });
    const { container } = renderWith(raw);
    expect(container.textContent).not.toMatch(/SECRET|private-task/);
  });

  test("a model name and an error label with HTML show as plain text", () => {
    const evil = "<img src=x onerror=alert(1)>";
    const raw = fixture();
    // Closed-book's top row (Claude Opus 5.5, high), selected on arrival.
    const top = raw.rows[1] as Record<string, unknown> & {
      convention_misses: { diagnosis: string }[];
    };
    top.name = evil;
    top.convention_misses[0].diagnosis = evil;
    const { container } = renderWith(raw);
    expect(container.querySelector("img")).toBeNull();
    expect(
      screen.getByRole("button", { name: `${evil} (High)` })
    ).toBeInTheDocument();
    expect(errorItems()[0][0]).toBe(evil);
  });
});

describe("/benchmark without results", () => {
  test("says Results unavailable; How it works and Contact us still render; no form", () => {
    const { container } = render(BenchmarkPage, {
      props: { data: { leaderboard: null } },
    });
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(screen.getByText("Results unavailable")).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "How it works" })).getByRole(
        "link",
        { name: /Valuation-bench/ }
      )
    ).toHaveAttribute("href", REPO);
    expect(
      within(screen.getByRole("region", { name: "How it works" })).getByRole(
        "link",
        { name: "How the benchmark works →" }
      )
    ).toHaveAttribute("href", "/benchmark/methodology");
    expect(
      within(screen.getByRole("region", { name: "Contact us" })).getByRole(
        "link",
        { name: "Contact us" }
      )
    ).toHaveAttribute("href", "/contactus");
    expect(container.querySelector("form")).toBeNull();
    expect(container.textContent).not.toContain("Test set");
  });
});
