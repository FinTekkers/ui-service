/**
 * US-386 metric 1 and guardrail 1: /benchmark's pure leaderboard helpers,
 * from a fixture in the shape `valuation-bench leaderboard` writes
 * (FinTekkers/Valuation-bench, src/valuation_bench/cli.py). Ranking per
 * track, the Reasoning filter, the Area/Level columns, models missing from
 * a track, and parseLeaderboard's schema checks and field whitelist.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  ALL,
  breakdownColumns,
  formatMeta,
  missingOn,
  parseLeaderboard,
  rankRows,
  reasoningLevels,
  type LeaderboardView,
} from "$lib/benchmark/leaderboard";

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

function view(): LeaderboardView {
  const v = parseLeaderboard(fixture());
  if (!v) throw new Error("fixture does not parse");
  return v;
}

describe("rankRows", () => {
  test("each track has one row per model and reasoning level, best first", () => {
    const v = view();
    expect(
      rankRows(v, "closed-book", ALL).map((r) => [
        r.model,
        r.reasoning,
        r.overall,
      ])
    ).toEqual([
      ["Claude Opus 5.5", "high", 71.25],
      ["Claude Opus 5.5", "medium", 66.8],
      ["Claude Sonnet 5.5", "default", 63.9],
      ["Muse Spark 1.3", "default", 58.0],
      ["Claude Haiku 4.5", "low", 49.7],
    ]);
    expect(
      rankRows(v, "tool-use", ALL).map((r) => [r.model, r.reasoning, r.overall])
    ).toEqual([
      ["Claude Opus 5.5", "high", 82.6],
      ["Claude Sonnet 5.5", "default", 76.1],
      ["Claude Opus 5.5", "medium", 75.0],
    ]);
  });

  test("a reasoning level filters to that level; All shows every row", () => {
    const v = view();
    for (const level of reasoningLevels(v, "closed-book")) {
      const rows = rankRows(v, "closed-book", level);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.reasoning === level)).toBe(true);
    }
    const onTrack = fixture().rows.filter((r) => r.track === "closed-book");
    expect(rankRows(v, "closed-book", ALL)).toHaveLength(onTrack.length);
  });
});

test("reasoningLevels lists the track's levels, most reasoning first", () => {
  const v = view();
  expect(reasoningLevels(v, "closed-book")).toEqual([
    "high",
    "medium",
    "low",
    "default",
  ]);
  expect(reasoningLevels(v, "tool-use")).toEqual(["high", "medium", "default"]);
});

test("Area and Level switch the four breakdown columns, levels by name", () => {
  expect(breakdownColumns("area").map((c) => c.label)).toEqual([
    "Bonds",
    "Equities",
    "Rates & FX",
    "Options",
  ]);
  expect(breakdownColumns("level").map((c) => c.label)).toEqual([
    "Single-step",
    "Multi-step",
    "Market conventions",
    "Messy data",
  ]);
});

test("a model with no tool-use result is noted on that tab with a generic line", () => {
  const v = view();
  expect(missingOn(v, "tool-use").map((m) => m.note)).toEqual([
    "Muse Spark 1.3 (Default) is not on this tab: it has no tool-use result in this run.",
    "Claude Haiku 4.5 (Low) is not on this tab: it has no tool-use result in this run.",
  ]);
  expect(missingOn(v, "closed-book")).toEqual([]);
});

test("formatMeta shows the test-set version, task count and run month", () => {
  expect(formatMeta(view())).toBe("Test set v0.1.0 · 400 tasks · run Dec 2026");
});

describe("parseLeaderboard", () => {
  test("keeps each row's convention misses in file order", () => {
    const sonnet = view().rows.find(
      (r) => r.model === "Claude Sonnet 5.5" && r.track === "closed-book"
    );
    expect(sonnet?.conventionErrors).toEqual([
      { label: "daycount-act-365", area: "rates-fx", count: 16 },
      { label: "ignore-dividends", area: "equities", count: 9 },
      { label: "daycount-30-360-us", area: "bonds", count: 8 },
    ]);
    expect(sonnet?.byLevel["4"]).toBeNull();
  });

  test.each([
    [
      "no rows",
      (f: ReturnType<typeof fixture>) => {
        delete (f as Record<string, unknown>).rows;
      },
    ],
    [
      "overall as a string",
      (f: ReturnType<typeof fixture>) => {
        f.rows[0].score = "82.6";
      },
    ],
    [
      "an unknown track",
      (f: ReturnType<typeof fixture>) => {
        f.rows[0].track = "open-book";
      },
    ],
    [
      "a row with no model",
      (f: ReturnType<typeof fixture>) => {
        delete f.rows[0].model;
      },
    ],
  ])("rejects %s", (_, mutate) => {
    const f = fixture();
    mutate(f);
    expect(parseLeaderboard(f)).toBeNull();
  });

  test("leaves off a run with no scored tasks (score null)", () => {
    const f = fixture();
    const dropped = f.rows[0];
    dropped.score = null;
    const v = parseLeaderboard(f);
    expect(v?.rows).toHaveLength(f.rows.length - 1);
    expect(
      v?.rows.some(
        (r) =>
          r.track === dropped.track &&
          r.reasoning === dropped.reasoning &&
          r.overall === 82.6
      )
    ).toBe(false);
  });

  test("rejects a non-object and a bad convention miss", () => {
    expect(parseLeaderboard(null)).toBeNull();
    expect(parseLeaderboard([])).toBeNull();
    const f = fixture();
    f.rows[0].convention_misses = [{ area: "bonds", count: 2 }];
    expect(parseLeaderboard(f)).toBeNull();
  });

  test("drops every field it doesn't list (tasks, answers, prompts)", () => {
    const f = fixture();
    Object.assign(f, {
      tasks: [{ id: "private-task-001", question: "SECRET-QUESTION" }],
      answers: { "private-task-001": "SECRET-ANSWER" },
      prompt: "SECRET-PROMPT",
    });
    Object.assign(f.rows[0], {
      tasks_detail: ["private-task-001"],
      answers: { ytw: "SECRET-ANSWER" },
      prompt: "SECRET-PROMPT",
    });
    const v = parseLeaderboard(f);
    expect(v).not.toBeNull();
    expect(Object.keys(v as object).sort()).toEqual([
      "generated",
      "rows",
      "taskCount",
      "version",
    ]);
    for (const row of (v as LeaderboardView).rows) {
      expect(Object.keys(row).sort()).toEqual([
        "byArea",
        "byLevel",
        "conventionErrors",
        "maker",
        "model",
        "overall",
        "reasoning",
        "track",
      ]);
    }
    expect(JSON.stringify(v)).not.toMatch(/SECRET|private-task/);
  });
});
