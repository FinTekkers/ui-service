/**
 * US-386 metrics 1-4 at render level: /benchmark from a fixture
 * leaderboard.json. Each tab ranks its rows; the Reasoning and Break down
 * by selectors filter and switch columns; a row's Model-cell button shows
 * its convention errors exactly as in the fixture; How it works links to
 * the repo and (US-389) to /benchmark/methodology; Contact us links to /contactus; the nav has exactly one new
 * link; no form; and with no results the page says "Results unavailable"
 * and keeps How it works and Contact us. File text is never raw HTML.
 *
 * US-462 metrics 1-4 at render level: a file from before kits renders the
 * cells, order and notes captured from main before this change
 * (fixtures/benchmark-page-before-kits.json); with kit rows, the Analyst
 * tab labels each row's kit, a click picks exactly one run, and the plain
 * vs ledger-models table shows a gap only for comparable runs. A bad row
 * is left off; a file of only bad rows shows Results unavailable.
 *
 * US-466 metrics 1-4 at render level: with two test sets each tab ranks
 * each set in its own table, headed by its set and task count, largest
 * first; the kits table pairs within a set; a click follows one run, set
 * included; a file with one set renders as today.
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
        "one of two kits",
        "raw files",
        "no internet",
        "no FinTekkers services",
      ]) {
        expect(text).toContain(phrase);
      }
      expect(text).not.toContain("numpy only");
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

type Captured = Record<
  string,
  { headers: string[]; rows: string[][]; notes: string[]; tables: number }
>;

/** What the page shows on one tab and breakdown, as the capture recorded it. */
function snapshot() {
  const tables = screen.getAllByRole("table");
  const table = tables[0];
  return {
    headers: within(table)
      .getAllByRole("columnheader")
      .map((th) => th.textContent?.trim() ?? ""),
    rows: within(table)
      .getAllByRole("row")
      .slice(1)
      .map((tr) =>
        within(tr)
          .getAllByRole("cell")
          .map((c) => c.textContent?.trim() ?? "")
      ),
    notes: [
      ...screen.getByRole("tabpanel").querySelectorAll(".table-notes p"),
    ].map((p) => p.textContent?.trim() ?? ""),
    tables: tables.length,
  };
}

describe("/benchmark with rows from before kits", () => {
  test("renders exactly the cells, order and notes main rendered, on both tabs", async () => {
    const want: Captured = JSON.parse(
      readFileSync(
        path.resolve("src/tests/fixtures/benchmark-page-before-kits.json"),
        "utf8"
      )
    );
    renderWith();
    for (const tab of ["Closed-book", "Analyst"]) {
      await fireEvent.click(screen.getByRole("tab", { name: tab }));
      for (const by of ["Area", "Level"]) {
        await fireEvent.click(
          within(group("Break down by")).getByRole("button", { name: by })
        );
        expect(snapshot()).toEqual(want[`${tab}/${by}`]);
        expect(headers()).not.toContain("Kit");
      }
    }
    expect(
      screen.queryByRole("table", { name: "Analyst scores by kit" })
    ).toBeNull();
  });
});

function kitsFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve("src/tests/fixtures/benchmark-leaderboard-kits.json"),
      "utf8"
    )
  );
}

const rankTable = () => screen.getAllByRole("table")[0];

/** The ranked table's body rows as [model, reasoning, kit, overall]. */
function kitRows(): string[][] {
  return within(rankTable())
    .getAllByRole("row")
    .slice(1)
    .map((tr) => {
      const cells = within(tr).getAllByRole("cell");
      const button = within(cells[1]).getByRole("button");
      return [
        button.firstChild?.textContent?.trim() ?? "",
        cells[2].textContent?.trim() ?? "",
        cells[3].textContent?.trim() ?? "",
        cells[4].textContent?.trim() ?? "",
      ];
    });
}

function kitsTableRows(): string[][] {
  const table = screen.getByRole("table", { name: "Analyst scores by kit" });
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

async function openAnalyst(raw: unknown = kitsFixture()) {
  const result = renderWith(raw);
  await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
  return result;
}

describe("/benchmark with kit rows", () => {
  test("a no-kit row and a ledger-models row for one model and level both show, each with its kit", async () => {
    await openAnalyst();
    const head = within(rankTable())
      .getAllByRole("columnheader")
      .map((th) => th.textContent?.trim());
    expect(head.slice(0, 5)).toEqual([
      "#",
      "Model",
      "Reasoning",
      "Kit",
      "Overall",
    ]);
    expect(kitRows().filter(([m]) => m === "Model Eta")).toEqual([
      ["Model Eta", "Medium", "Ledger-models", "49.0"],
      ["Model Eta", "Medium", "Plain", "44.0"],
    ]);
    expect(
      screen.getByRole("button", { name: "Model Eta (Medium, Plain)" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Model Eta (Medium, Ledger-models)" })
    ).toBeInTheDocument();
  });

  test("clicking one kit's row picks only that run; the heading names its kit", async () => {
    await openAnalyst();
    const lm = screen.getByRole("button", {
      name: "Model Alpha (High, Ledger-models)",
    });
    const plain = screen.getByRole("button", {
      name: "Model Alpha (High, Plain)",
    });
    await fireEvent.click(lm);
    expect(lm).toHaveAttribute("aria-pressed", "true");
    expect(plain).toHaveAttribute("aria-pressed", "false");
    expect(
      within(rankTable()).getAllByRole("button", { pressed: true })
    ).toEqual([lm]);
    expect(
      screen.getByRole("heading", {
        name: "Why Model Alpha (High, Ledger-models) misses",
      })
    ).toBeInTheDocument();

    await fireEvent.click(plain);
    expect(plain).toHaveAttribute("aria-pressed", "true");
    expect(lm).toHaveAttribute("aria-pressed", "false");
    expect(plain.closest("tr")).toHaveClass("sel");
    expect(lm.closest("tr")).not.toHaveClass("sel");
    expect(
      screen.getByRole("heading", {
        name: "Why Model Alpha (High, Plain) misses",
      })
    ).toBeInTheDocument();
  });

  test("the button's name and the heading agree, as the live e2e joins them", async () => {
    await openAnalyst();
    for (const button of within(rankTable()).getAllByRole("button")) {
      const joined = [
        button.firstChild?.textContent,
        button.querySelector("span")?.textContent,
      ]
        .map((t) => (t ?? "").replace(/\s+/g, " ").trim())
        .join(" ");
      await fireEvent.click(button);
      expect(
        screen.getByRole("heading", { level: 2, name: `Why ${joined} misses` })
      ).toBeInTheDocument();
    }
  });

  test("an old no-kit row beside an explicit plain row: only the explicit one shows", async () => {
    await openAnalyst();
    const alphaHigh = kitRows().filter(
      ([m, r]) => m === "Model Alpha" && r === "High"
    );
    expect(alphaHigh).toEqual([
      ["Model Alpha", "High", "Ledger-models", "79.5"],
      ["Model Alpha", "High", "Plain", "66.0"],
    ]);
    expect(kitRows().some(([, , , o]) => o === "60.0")).toBe(false);
    await fireEvent.click(
      screen.getByRole("button", { name: "Model Alpha (High, Plain)" })
    );
    expect(
      within(rankTable()).getAllByRole("button", { pressed: true })
    ).toHaveLength(1);
  });

  test("Closed-book shows no Kit column, no ledger-models row and no note for a ledger-models-only model", () => {
    renderWith(kitsFixture());
    expect(headers()).not.toContain("Kit");
    expect(rows()).toEqual([
      ["Model Alpha", "High", "70.0"],
      ["Model Beta", "High", "50.0"],
    ]);
    const panel = screen.getByRole("tabpanel");
    expect(panel).toHaveTextContent(
      "Model Delta (High) is not on this tab: it has no closed-book result in this run."
    );
    expect(panel.textContent).not.toContain("Model Gamma");
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(
      screen.getByRole("heading", { name: "Why Model Alpha (High) misses" })
    ).toBeInTheDocument();
  });

  test("the kits table: plain, ledger-models and a gap only for comparable runs", async () => {
    await openAnalyst();
    expect(
      within(screen.getByRole("table", { name: "Analyst scores by kit" }))
        .getAllByRole("columnheader")
        .map((th) => th.textContent?.trim())
    ).toEqual(["Model", "Reasoning", "Plain", "Ledger-models", "Gap"]);
    expect(kitsTableRows()).toEqual([
      ["Model Alpha", "High", "66.0", "79.5", "+13.5"],
      // Different task_set.
      ["Model Beta", "High", "52.3", "55.1", "—"],
      // Different set.
      ["Model Epsilon", "Medium", "50.0", "54.0", "—"],
      // The plain row has no kit.
      ["Model Eta", "Medium", "44.0", "49.0", "—"],
      // The plain row has no task_set.
      ["Model Zeta", "Medium", "45.0", "47.0", "—"],
      ["Model Delta", "High", "48.7", "46.9", "−1.8"],
      // One kit only.
      ["Model Gamma", "Default", "—", "41.0", "—"],
      ["Model Alpha", "Low", "57.4", "—", "—"],
    ]);
    await fireEvent.click(
      within(group("Reasoning")).getByRole("button", { name: "High" })
    );
    expect(kitsTableRows().map((r) => r[0])).toEqual([
      "Model Alpha",
      "Model Beta",
      "Model Delta",
    ]);
  });

  test("no numpy only, task_set, scored windows or CUSIP subset on the page", async () => {
    const { container } = await openAnalyst();
    const text = container.textContent ?? "";
    expect(text).not.toContain("numpy only");
    expect(text).not.toContain("a".repeat(64));
    expect(text).not.toContain("b".repeat(64));
    expect(text).not.toMatch(/scored windows|CUSIP subset/i);
  });

  test("a row with an unknown kit is left off; the rest renders", async () => {
    const raw = kitsFixture();
    // rows[5]: Model Beta (high), ledger-models, 55.1.
    raw.rows[5].kit = "open-kit";
    await openAnalyst(raw);
    expect(screen.queryByText("Results unavailable")).toBeNull();
    expect(kitRows().filter(([m]) => m === "Model Beta")).toEqual([
      ["Model Beta", "High", "Plain", "52.3"],
    ]);
    expect(kitsTableRows().filter(([m]) => m === "Model Beta")).toEqual([
      ["Model Beta", "High", "52.3", "—", "—"],
    ]);
  });

  test("a file of only bad rows shows Results unavailable, How it works and Contact us", () => {
    const raw = kitsFixture();
    for (const r of raw.rows) r.kit = "open-kit";
    const leaderboard = parseLeaderboard(raw);
    expect(leaderboard).toBeNull();
    render(BenchmarkPage, { props: { data: { leaderboard } } });
    expect(screen.getByText("Results unavailable")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("region", { name: "How it works" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Contact us" })
    ).toBeInTheDocument();
  });
});

function setsFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve("src/tests/fixtures/benchmark-leaderboard-sets.json"),
      "utf8"
    )
  );
}

/** A table's body rows as [rank, model, kit, overall] (Analyst, kits on). */
function setRows(table: HTMLElement): string[][] {
  return within(table)
    .getAllByRole("row")
    .slice(1)
    .map((tr) => {
      const cells = within(tr).getAllByRole("cell");
      const button = within(cells[1]).getByRole("button");
      return [
        cells[0].textContent?.trim() ?? "",
        button.firstChild?.textContent?.trim() ?? "",
        cells[3].textContent?.trim() ?? "",
        cells[4].textContent?.trim() ?? "",
      ];
    });
}

const V01 = "Test set v0.1 · 403 tasks";
const V03 = "Test set v0.3 · 6 tasks";

describe("/benchmark with two test sets", () => {
  test("Analyst shows one ranked table per set, largest first, each ranked from 1", async () => {
    await openAnalyst(setsFixture());
    expect(
      within(screen.getByRole("tabpanel"))
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent)
    ).toEqual([V01, V03]);
    expect(setRows(screen.getByRole("table", { name: V01 }))).toEqual([
      ["1", "Claude Opus 5.5", "Plain", "91.5"],
      ["2", "Claude Sonnet 5.5", "Plain", "89.1"],
      ["3", "Claude Haiku 4.5", "Plain", "68.2"],
    ]);
    expect(setRows(screen.getByRole("table", { name: V03 }))).toEqual([
      ["1", "Claude Opus 5.5", "Ledger-models", "100.0"],
      ["2", "Claude Opus 5.5", "Plain", "83.3"],
      ["3", "Claude Sonnet 5.5", "Ledger-models", "83.3"],
      ["4", "Claude Sonnet 5.5", "Plain", "66.7"],
    ]);
    // The header gives the largest set, as with one.
    expect(screen.getByText(`${V01} · run Dec 2026`)).toBeInTheDocument();
  });

  test("the kits table covers the 0.3 set only: one row per model, with a gap", async () => {
    await openAnalyst(setsFixture());
    const kits = screen.getByRole("table", {
      name: `Analyst scores by kit, ${V03}`,
    });
    expect(
      screen.getAllByRole("table", { name: /^Analyst scores by kit/ })
    ).toEqual([kits]);
    expect(
      within(kits)
        .getAllByRole("row")
        .slice(1)
        .map((tr) =>
          [
            ...within(tr).getAllByRole("rowheader"),
            ...within(tr).getAllByRole("cell"),
          ].map((c) => c.textContent?.trim() ?? "")
        )
    ).toEqual([
      ["Claude Opus 5.5", "Default", "83.3", "100.0", "+16.7"],
      ["Claude Sonnet 5.5", "Default", "66.7", "83.3", "+16.7"],
    ]);
    // It follows the 0.3 ranked table, not the 0.1 one.
    const ranked = screen.getByRole("table", { name: V03 });
    expect(
      ranked.compareDocumentPosition(kits) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(kits.textContent).not.toMatch(/91\.5|89\.1|68\.2/);
  });

  test("clicking a model in one set selects only that run; the errors card shows that run", async () => {
    await openAnalyst(setsFixture());
    const old = screen.getByRole("button", {
      name: "Claude Opus 5.5 (Default, Plain, test set v0.1)",
    });
    const plain03 = screen.getByRole("button", {
      name: "Claude Opus 5.5 (Default, Plain, test set v0.3)",
    });
    await fireEvent.click(plain03);
    expect(screen.getAllByRole("button", { pressed: true })).toEqual(
      expect.arrayContaining([plain03])
    );
    for (const table of screen.getAllByRole("table")) {
      for (const b of within(table).queryAllByRole("button", {
        pressed: true,
      })) {
        expect(b).toBe(plain03);
      }
    }
    expect(old).toHaveAttribute("aria-pressed", "false");
    expect(plain03.closest("tr")).toHaveClass("sel");
    expect(old.closest("tr")).not.toHaveClass("sel");
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default, Plain, test set v0.3) misses",
      })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([["lockout-days", "Bonds", "1"]]);

    await fireEvent.click(old);
    expect(old).toHaveAttribute("aria-pressed", "true");
    expect(plain03).toHaveAttribute("aria-pressed", "false");
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default, Plain, test set v0.1) misses",
      })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([
      ["daycount-30-360-us", "Bonds", "6"],
      ["settle-T+0", "Rates & FX", "3"],
    ]);
  });

  test("every row button's name and the heading agree, as the live e2e joins them", async () => {
    await openAnalyst(setsFixture());
    const buttons = screen
      .getAllByRole("table")
      .flatMap((t) => within(t).queryAllByRole("button"));
    expect(buttons).toHaveLength(7);
    for (const button of buttons) {
      const joined = [
        button.firstChild?.textContent,
        button.querySelector("span")?.textContent,
      ]
        .map((t) => (t ?? "").replace(/\s+/g, " ").trim())
        .join(" ");
      await fireEvent.click(button);
      expect(
        screen.getByRole("heading", { level: 2, name: `Why ${joined} misses` })
      ).toBeInTheDocument();
    }
  });

  test("Closed-book with one set looks as it does today; the arrival pick is its top row", () => {
    renderWith(setsFixture());
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(
      within(screen.getByRole("tabpanel")).queryByRole("heading", { level: 3 })
    ).toBeNull();
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default) misses",
      })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([
      ["clean-vs-dirty", "Bonds", "9"],
      ["ignore-dividends", "Equities", "4"],
    ]);
  });

  test("the arrival pick comes from Closed-book's largest set, not the file's", () => {
    const raw = setsFixture();
    // Closed-book holds 0.3 rows only; Analyst still holds 0.1 rows.
    for (const r of raw.rows) {
      if (r.track === "closed-book") {
        Object.assign(r, { benchmark_version: "0.3", tasks: 6 });
      }
    }
    renderWith(raw);
    expect(
      screen.getByRole("button", { name: "Claude Opus 5.5 (Default)" })
    ).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default) misses",
      })
    ).toBeInTheDocument();
  });

  test("Closed-book follows the same rules: a table per set, a set in the errors heading", async () => {
    const raw = setsFixture();
    raw.rows.push({
      model: "claude-cli:haiku",
      name: "Claude Haiku 4.5",
      track: "closed-book",
      reasoning: "default",
      kit: "plain",
      set: "test",
      tasks: 6,
      benchmark_version: "0.3",
      score: 99.0,
      convention_misses: [
        { area: "options", diagnosis: "vol-annualisation", count: 1 },
      ],
    });
    renderWith(raw);
    expect(
      within(screen.getByRole("tabpanel"))
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent)
    ).toEqual([V01, V03]);
    expect(
      within(screen.getByRole("table", { name: V03 }))
        .getAllByRole("row")
        .slice(1)
        .map((tr) => within(tr).getAllByRole("cell")[0].textContent?.trim())
    ).toEqual(["1"]);
    await fireEvent.click(
      screen.getByRole("button", {
        name: "Claude Haiku 4.5 (Default, test set v0.3)",
      })
    );
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Haiku 4.5 (Default, test set v0.3) misses",
      })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([["vol-annualisation", "Options", "1"]]);
  });

  test("a file with one test set renders the same cells, order, scores and header as today", async () => {
    const raw = setsFixture();
    raw.rows = raw.rows.filter((r) => r.benchmark_version === "0.1");
    renderWith(raw);
    expect(screen.getByText(`${V01} · run Dec 2026`)).toBeInTheDocument();
    expect(rows()).toEqual([
      ["Claude Opus 5.5", "Default", "88.2"],
      ["Muse Wonder 1.0", "Default", "86.4"],
      ["Muse Spark 1.3", "Default", "84.9"],
      ["Muse Ember 1.1", "Default", "80.3"],
      ["Claude Sonnet 5.5", "Default", "77.6"],
      ["Claude Haiku 4.5", "Default", "41.7"],
    ]);
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    expect(rows()).toEqual([
      ["Claude Opus 5.5", "Default", "91.5"],
      ["Claude Sonnet 5.5", "Default", "89.1"],
      ["Claude Haiku 4.5", "Default", "68.2"],
    ]);
    expect(headers()).not.toContain("Kit");
    expect(
      within(screen.getByRole("tabpanel")).queryByRole("heading", { level: 3 })
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Claude Opus 5.5 (Default)" })
    ).toBeInTheDocument();
    expect(screen.queryByText(/test set v0\.1\)/)).toBeNull();
  });

  test("never shows task_set or the run's other fields", async () => {
    const { container } = await openAnalyst(setsFixture());
    const text = container.textContent ?? "";
    expect(text).not.toContain("c".repeat(64));
    expect(text).not.toContain("d".repeat(64));
    expect(text).not.toMatch(/cost|run_date|benchmark_version/i);
  });
});

/**
 * US-489 metric 2: the tab panel's markup, svelte class hashes left out.
 * The snapshot was recorded on main before tiers, so rows without `tiers`
 * must render exactly as they did.
 */
function panelMarkup(): string {
  return screen
    .getByRole("tabpanel")
    .outerHTML.replace(/\b(?:svelte|s)-[A-Za-z0-9_]{6,}\b/g, "")
    .replace(/\s+/g, " ")
    .replace(/> </g, "><")
    .replace(/ class="([^"]*)"/g, (_m, c: string) =>
      c.trim() ? ` class="${c.trim().replace(/ +/g, " ")}"` : ""
    );
}

describe("/benchmark with rows without tiers", () => {
  test.each([
    ["benchmark-leaderboard.json", fixture],
    ["benchmark-leaderboard-kits.json", kitsFixture],
    ["benchmark-leaderboard-sets.json", setsFixture],
  ])("%s renders as it did before tiers", async (_name, raw) => {
    renderWith(raw());
    for (const tab of ["Closed-book", "Analyst"]) {
      await fireEvent.click(screen.getByRole("tab", { name: tab }));
      for (const by of ["Area", "Level"]) {
        await fireEvent.click(
          within(group("Break down by")).getByRole("button", { name: by })
        );
        expect(panelMarkup()).toMatchSnapshot(`${tab}/${by}`);
      }
    }
  });
});

function tiersFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve("src/tests/fixtures/benchmark-leaderboard-tiers.json"),
      "utf8"
    )
  );
}

const OPTION_SET = "Test set v0.4 · 30 tasks · Option set";
const TIER_LABELS = ["Risk of one book", "Prices move", "A book with a life"];

/** A table's column headers and body cells, as text. */
function tableText(table: HTMLElement) {
  return {
    headers: within(table)
      .getAllByRole("columnheader")
      .map((th) => th.textContent?.trim() ?? ""),
    rows: within(table)
      .getAllByRole("row")
      .slice(1)
      .map((tr) =>
        within(tr)
          .getAllByRole("cell")
          .map((c) => c.textContent?.trim() ?? "")
      ),
  };
}

/**
 * US-489 metrics 1, 3 and 4 at render level: option set rows (rows with
 * tiers) show one labelled column per tier in a table of their own.
 */
describe("/benchmark with option set rows", () => {
  test("the option set table has one labelled column per tier; unknown keys show nowhere", () => {
    renderWith(tiersFixture());
    const { headers, rows } = tableText(
      screen.getByRole("table", { name: OPTION_SET })
    );
    expect(headers).toEqual([
      "#",
      "Model",
      "Reasoning",
      "Overall",
      "Bonds",
      "Equities",
      "Rates & FX",
      "Options",
      ...TIER_LABELS,
    ]);
    expect(rows.map((r) => [r[0], r[2], r[3], ...r.slice(-3)])).toEqual([
      ["1", "Default", "95.0", "96.0", "93.3", "—"],
      ["2", "Default", "60.0", "70.0", "60.0", "50.0"],
    ]);
    expect(rows.every((r) => r.length === headers.length)).toBe(true);
    // Tier "9" in the fixture is not a tier: its score shows nowhere.
    expect(screen.getByRole("tabpanel").textContent).not.toContain("12.5");
  });

  test("the option set table is separate from the other tables and never ranked with them", () => {
    renderWith(tiersFixture());
    const fed = screen.getByRole("table", {
      name: "Test set v0.1 · 403 tasks",
    });
    const options = screen.getByRole("table", { name: OPTION_SET });
    expect(screen.getAllByRole("table")).toEqual([fed, options]);
    const fedText = tableText(fed);
    for (const label of TIER_LABELS) {
      expect(fedText.headers).not.toContain(label);
    }
    expect(fedText.rows.map((r) => [r[0], r[3]])).toEqual([
      ["1", "88.2"],
      ["2", "77.6"],
    ]);
    expect(fed.textContent).not.toMatch(/95\.0|60\.0/);
    expect(options.textContent).not.toMatch(/88\.2|77\.6/);
  });

  test("the arrival pick is never an option set row", () => {
    const raw = tiersFixture();
    // The option set is now the largest set; the pick still skips it.
    for (const r of raw.rows) if (r.tiers) r.tasks = 900;
    renderWith(raw);
    const pressed = screen
      .getAllByRole("table")
      .flatMap((t) => within(t).queryAllByRole("button", { pressed: true }));
    expect(pressed).toHaveLength(1);
    expect(pressed[0].closest("table")).toBe(
      screen.getByRole("table", { name: "Test set v0.1 · 403 tasks" })
    );
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default, test set v0.1) misses",
      })
    ).toBeInTheDocument();
  });

  test("a set holding both kinds of rows is two headed tables, ranked apart", async () => {
    const raw = tiersFixture();
    raw.rows = raw.rows.map((r) => ({ ...r, benchmark_version: "0.1" }));
    renderWith(raw);
    expect(
      within(screen.getByRole("tabpanel"))
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent?.trim())
    ).toEqual([
      "Test set v0.1 · 403 tasks",
      "Test set v0.1 · 403 tasks · Option set",
    ]);
    const [fed, options] = screen.getAllByRole("table");
    expect(fed).toHaveAccessibleName("Test set v0.1 · 403 tasks");
    expect(options).toHaveAccessibleName(
      "Test set v0.1 · 403 tasks · Option set"
    );
    expect(tableText(fed).rows.map((r) => [r[0], r[3]])).toEqual([
      ["1", "88.2"],
      ["2", "77.6"],
    ]);
    expect(tableText(options).rows.map((r) => [r[0], r[3]])).toEqual([
      ["1", "95.0"],
      ["2", "60.0"],
    ]);

    // One model in both tables is two runs: picking one never picks both.
    const opus = (t: HTMLElement) =>
      within(t).getByRole("button", { name: /^Claude Opus 5\.5/ });
    expect(opus(fed)).toHaveAttribute("aria-pressed", "true");
    expect(opus(options)).toHaveAttribute("aria-pressed", "false");
    expect(errorItems()).toEqual([["clean-vs-dirty", "Bonds", "9"]]);
    await fireEvent.click(opus(options));
    expect(opus(fed)).toHaveAttribute("aria-pressed", "false");
    expect(opus(fed).closest("tr")).not.toHaveClass("sel");
    expect(opus(options)).toHaveAttribute("aria-pressed", "true");
    expect(opus(options).closest("tr")).toHaveClass("sel");
    expect(within(errorsCard()).queryAllByRole("listitem")).toHaveLength(0);
  });

  test("the Analyst kits table never pairs option set rows with the others", async () => {
    const raw = tiersFixture();
    raw.rows = raw.rows.map((r) => ({
      ...r,
      track: "analyst",
      kit: "plain",
      benchmark_version: "0.1",
    }));
    raw.rows.push({
      ...raw.rows[3],
      kit: "ledger-models",
      score: 70.0,
    });
    await openAnalyst(raw);
    const kits = screen.getAllByRole("table", {
      name: /^Analyst scores by kit/,
    });
    expect(kits.map((t) => t.querySelector("caption")?.textContent)).toEqual([
      "Analyst scores by kit, Test set v0.1 · 403 tasks",
      "Analyst scores by kit, Test set v0.1 · 403 tasks · Option set",
    ]);
    expect(kits[0].textContent).not.toMatch(/95\.0|60\.0|70\.0/);
    expect(kits[1].textContent).not.toMatch(/88\.2|77\.6/);
  });
});
