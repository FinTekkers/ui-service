/**
 * US-386 metrics 1-4 at render level: /benchmark from a fixture
 * leaderboard.json. Each tab ranks its rows; the Reasoning selector
 * filters; a row's Model-cell button shows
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
 * US-498 metrics 2-3 at render level: the page shows no difficulty level,
 * no level switch and no partial credit; today's published file renders
 * every current-set row, rank and score.
 *
 * US-532 metrics 1-3 at render level: each tab shows one table from the
 * file's current set only, with no version text; when the file's version
 * moves, the page shows only the new set's rows and task count.
 */
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import BenchmarkPage from "../routes/benchmark/+page.svelte";
import {
  ALL,
  AREAS,
  formatScore,
  parseLeaderboard,
  rankRows,
  trackLabel,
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

  test("header shows the task count and month", () => {
    renderWith();
    expect(
      screen.getByRole("heading", { level: 1, name: "Valuation Bench" })
    ).toBeInTheDocument();
    expect(screen.getByText("AI benchmark")).toBeInTheDocument();
    expect(screen.getByText("400 tasks · run Dec 2026")).toBeInTheDocument();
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

/** What the page shows on one tab, as the capture recorded it. */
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
      expect(snapshot()).toEqual(want[`${tab}/Area`]);
      expect(headers()).not.toContain("Kit");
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

/** The sets fixture with the file's version moved to the second set. */
function movedFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  const raw = setsFixture();
  raw.version = "0.3";
  return raw;
}

describe("/benchmark when the file's version moves (US-532 metric 3)", () => {
  test("Analyst shows only the new set's rows, with the kit column and kit table", async () => {
    await openAnalyst(movedFixture());
    expect(screen.getByText("6 tasks · run Dec 2026")).toBeInTheDocument();
    expect(
      within(screen.getByRole("tabpanel")).queryByRole("heading", { level: 3 })
    ).toBeNull();
    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(
      within(rankTable())
        .getAllByRole("columnheader")
        .map((th) => th.textContent?.trim())
    ).toContain("Kit");
    expect(kitRows()).toEqual([
      ["Claude Opus 5.5", "Default", "Ledger-models", "100.0"],
      ["Claude Opus 5.5", "Default", "Plain", "83.3"],
      ["Claude Sonnet 5.5", "Default", "Ledger-models", "83.3"],
      ["Claude Sonnet 5.5", "Default", "Plain", "66.7"],
    ]);
    expect(kitsTableRows()).toEqual([
      ["Claude Opus 5.5", "Default", "83.3", "100.0", "+16.7"],
      ["Claude Sonnet 5.5", "Default", "66.7", "83.3", "+16.7"],
    ]);
  });

  test("Closed-book opens on an empty table; Analyst ranks from 1 and a click shows its misses", async () => {
    const { container } = renderWith(movedFixture());
    expect(screen.getByRole("tab", { name: "Closed-book" })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByRole("tabpanel")).toHaveTextContent(
      "No results on this track."
    );
    expect(
      screen.getByRole("heading", { name: "Convention errors" })
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain("undefined");
    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    const ranks = within(rankTable())
      .getAllByRole("row")
      .slice(1)
      .map((tr) => within(tr).getAllByRole("cell")[0].textContent?.trim());
    expect(ranks).toEqual(["1", "2", "3", "4"]);
    const plain = screen.getByRole("button", {
      name: "Claude Opus 5.5 (Default, Plain)",
    });
    await fireEvent.click(plain);
    expect(plain).toHaveAttribute("aria-pressed", "true");
    expect(
      screen.getByRole("heading", {
        name: "Why Claude Opus 5.5 (Default, Plain) misses",
      })
    ).toBeInTheDocument();
    expect(errorItems()).toEqual([["lockout-days", "Bonds", "1"]]);
  });

  test("never shows task_set or the run's other fields", async () => {
    const { container } = await openAnalyst(movedFixture());
    const text = container.textContent ?? "";
    expect(text).not.toContain("c".repeat(64));
    expect(text).not.toContain("d".repeat(64));
    expect(text).not.toMatch(/cost|run_date|benchmark_version/i);
  });
});

/**
 * US-497 metric 1: the tab panel's markup, svelte class hashes left out.
 * The snapshot records the page as it rendered before this change, so
 * these files must render exactly as they did.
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
      expect(panelMarkup()).toMatchSnapshot(`${tab}/Area`);
    }
  });
});

function optionsFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve("src/tests/fixtures/benchmark-leaderboard-options.json"),
      "utf8"
    )
  );
}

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
 * US-497 metrics 2 and 3: option results are rows like any other. With the
 * file's version on the options set, its table has an overall score and no
 * tier column; a row that still carries tiers is a normal row.
 */
describe("/benchmark with option results", () => {
  // The options rows are the 0.4 set, so the file's version moves to 0.4;
  // only then are they the current set.
  const options04 = () => {
    const raw = optionsFixture();
    raw.version = "0.4";
    return raw;
  };

  test("the options set is one table with an overall score, without tier columns", () => {
    renderWith(options04());
    expect(screen.getByText("30 tasks · run Dec 2026")).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
    const { headers, rows } = tableText(screen.getByRole("table"));
    expect(headers).toEqual([
      "#",
      "Model",
      "Reasoning",
      "Overall",
      "Bonds",
      "Equities",
      "Rates & FX",
      "Options",
    ]);
    expect(rows.map((r) => [r[0], r[3], r[7]])).toEqual([
      ["1", "95.0", "95.0"],
      ["2", "60.0", "60.0"],
    ]);
    expect(rows.every((r) => r.length === headers.length)).toBe(true);
    const text = screen.getByRole("tabpanel").textContent ?? "";
    for (const label of TIER_LABELS) expect(text).not.toContain(label);
    expect(text).not.toContain("Option set");
    // The row's tier scores show nowhere.
    expect(text).not.toMatch(/96\.0|93\.3|12\.5/);
  });

  test("a row that still carries tiers ranks with the current set's other rows", async () => {
    renderWith(options04());
    const options = screen.getByRole("table");
    expect(tableText(options).rows.map((r) => [r[0], r[1], r[3]])).toEqual([
      ["1", "Claude Haiku 4.5 (Default) Anthropic", "95.0"],
      ["2", "Claude Opus 5.5 (Default) Anthropic", "60.0"],
    ]);

    // The rows pick like any other: their misses show.
    const haiku = within(options).getByRole("button", {
      name: /^Claude Haiku 4\.5/,
    });
    expect(haiku).toHaveAttribute("aria-pressed", "true");
    expect(errorItems()).toEqual([["vol-annualisation", "Options", "1"]]);
    const opus = within(options).getByRole("button", {
      name: /^Claude Opus 5\.5/,
    });
    await fireEvent.click(opus);
    expect(opus).toHaveAttribute("aria-pressed", "true");
    expect(haiku).toHaveAttribute("aria-pressed", "false");
  });
});

describe("/benchmark without difficulty levels (US-498 metric 2)", () => {
  test.each([
    ["a file from before kits", fixture],
    ["a file with kit rows", kitsFixture],
  ])(
    "%s shows no difficulty level, level switch or partial credit",
    async (_name, raw) => {
      const { container } = renderWith(raw());
      for (const tab of ["Closed-book", "Analyst"]) {
        await fireEvent.click(screen.getByRole("tab", { name: tab }));
        const text = container.textContent ?? "";
        expect(text).not.toMatch(
          /Level|Single-step|Multi-step|Market conventions|Messy data/
        );
        expect(text).not.toMatch(/difficulty level/i);
        expect(text).not.toMatch(/partial credit/i);
      }
      expect(screen.queryByRole("group", { name: "Break down by" })).toBeNull();
    }
  );
});

/**
 * US-498 metric 3: today's published results/leaderboard.json, captured as
 * a fixture on 2026-12-27. The page keeps every current-set row, rank and
 * score (US-532); the four 0.3 rows never render.
 */
function publishedFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve(
        "src/tests/fixtures/benchmark-leaderboard-published-2026-12-27.json"
      ),
      "utf8"
    )
  );
}

describe("/benchmark from today's published file (US-498 metric 3, US-532)", () => {
  test("keeps every current-set row, rank and score, and no other set's score", async () => {
    const raw = publishedFixture();
    const leaderboard = parseLeaderboard(raw) as LeaderboardView;
    const current = raw.rows.filter((r) => r.benchmark_version === "0.1");
    expect(current).toHaveLength(9);
    expect(leaderboard.rows).toHaveLength(9);
    render(BenchmarkPage, { props: { data: { leaderboard } } });
    let shown = 0;
    for (const track of ["closed-book", "analyst"] as const) {
      await fireEvent.click(
        screen.getByRole("tab", { name: trackLabel(track) })
      );
      expect(
        screen.queryAllByRole("table", { name: /^Analyst scores by kit/ })
      ).toHaveLength(0);
      const ranked = screen.getAllByRole("table");
      expect(ranked).toHaveLength(1);
      const table = ranked[0];
      const head = within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent?.trim());
      expect(head.slice(head.indexOf("Overall"))).toEqual([
        "Overall",
        "Bonds",
        "Equities",
        "Rates & FX",
        "Options",
      ]);
      const want = rankRows(leaderboard, track, ALL);
      const rows = within(table).getAllByRole("row").slice(1);
      expect(rows).toHaveLength(want.length);
      rows.forEach((tr, j) => {
        const cells = within(tr).getAllByRole("cell");
        const overallAt = head.indexOf("Overall");
        const button = within(cells[1]).getByRole("button");
        expect(button.firstChild?.textContent?.trim()).toBe(want[j].model);
        expect(cells[0].textContent?.trim()).toBe(String(j + 1));
        expect(cells[overallAt].textContent?.trim()).toBe(
          formatScore(want[j].overall)
        );
        expect(
          cells.slice(overallAt + 1).map((c) => c.textContent?.trim())
        ).toEqual(AREAS.map((a) => formatScore(want[j].byArea[a.id])));
      });
      shown += want.length;
      // No 0.3 score renders on this tab.
      const overalls = rows.map((tr) =>
        within(tr)
          .getAllByRole("cell")
          [head.indexOf("Overall")].textContent?.trim()
      );
      for (const r of raw.rows.filter((r) => r.benchmark_version !== "0.1")) {
        expect(overalls).not.toContain(formatScore(r.score as number));
      }
    }
    expect(shown).toBe(9);
  });
});

/**
 * US-532 metrics 1-2 and 4: the published results/leaderboard.json,
 * captured as a fixture on 2027-01-01. Each tab shows one table from the
 * current set only, with no version text and no removed wording.
 */
function currentFixture(): Record<string, unknown> & {
  rows: Record<string, unknown>[];
} {
  return JSON.parse(
    readFileSync(
      path.resolve(
        "src/tests/fixtures/benchmark-leaderboard-published-2027-01-01.json"
      ),
      "utf8"
    )
  );
}

/** The row buttons' model names on the shown tab. */
function shownModels(): string[] {
  return within(screen.getByRole("table"))
    .getAllByRole("button")
    .map((b) => b.firstChild?.textContent?.trim() ?? "");
}

describe("/benchmark from the current published file (US-532 metrics 1-2)", () => {
  test("Analyst shows one table with three rows; Closed-book keeps its six", async () => {
    renderWith(currentFixture());
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(rows()).toEqual([
      ["Muse Wonder 1.0", "Default", "95.3"],
      ["Muse Spark 1.3", "Default", "95.3"],
      ["Claude Opus 5.5", "Default", "95.0"],
      ["Muse Ember 1.1", "Default", "90.6"],
      ["Claude Sonnet 5.5", "Default", "78.9"],
      ["Claude Haiku 4.5", "Default", "26.3"],
    ]);
    const closed = shownModels();
    expect(new Set(closed).size).toBe(closed.length);
    expect(headers()).not.toContain("Kit");

    await fireEvent.click(screen.getByRole("tab", { name: "Analyst" }));
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(rows()).toEqual([
      ["Claude Opus 5.5", "Default", "97.3"],
      ["Claude Sonnet 5.5", "Default", "95.0"],
      ["Claude Haiku 4.5", "Default", "65.8"],
    ]);
    const analyst = shownModels();
    expect(new Set(analyst).size).toBe(analyst.length);
    expect(headers()).not.toContain("Kit");
    expect(
      screen.queryByRole("table", { name: "Analyst scores by kit" })
    ).toBeNull();
  });

  test("no version text on either tab; the header reads 403 tasks · run Dec 2026", async () => {
    const { container } = renderWith(currentFixture());
    expect(screen.getByText("403 tasks · run Dec 2026")).toBeInTheDocument();
    for (const tab of ["Closed-book", "Analyst"]) {
      await fireEvent.click(screen.getByRole("tab", { name: tab }));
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
    }
  });
});

describe("/benchmark without the removed wording (US-532 metric 4)", () => {
  test("neither the tab line nor How it works keeps the removed phrases", async () => {
    const { container } = renderWith(currentFixture());
    for (const tab of ["Closed-book", "Analyst"]) {
      await fireEvent.click(screen.getByRole("tab", { name: tab }));
      const text = container.textContent ?? "";
      expect(text).not.toContain("Earlier results called this track tool-use");
      expect(text).not.toContain("rows from before kits existed");
      expect(text).not.toContain("latest version's");
    }
  });
});
