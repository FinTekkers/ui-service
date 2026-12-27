/**
 * US-386 metric 1 and guardrail 1: /benchmark's pure leaderboard helpers,
 * from a fixture in the shape `valuation-bench leaderboard` writes
 * (FinTekkers/Valuation-bench, src/valuation_bench/cli.py). Ranking per
 * track, the Reasoning filter, the area columns, models missing from
 * a track, and parseLeaderboard's schema checks and field whitelist.
 *
 * US-462 metrics 2-4 and guardrail 1: rows with a kit. A file from before
 * kits reads as today's, every row plain; a bad row (e.g. an unknown kit)
 * is left off, not the file; kitGap pairs only explicit kits on the same
 * set and task_set; analystKitPairs gives one pair per model and level.
 *
 * US-466: each test set (benchmark_version, else the file's version) ranks,
 * pairs and dedupes on its own; the header gives the largest set.
 *
 * US-497 metric 3: a row that still carries tiers parses like the same row
 * without them; the field is ignored.
 *
 * US-498 metric 1: a results file whose rows have no by_level parses to
 * the same rows, ranks and area scores as the same file with it; a row
 * that still has it shows as normal and the field is ignored.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
  ALL,
  analystKitPairs,
  breakdownColumns,
  findRow,
  formatGap,
  formatMeta,
  formatTestSet,
  kitGap,
  missingOn,
  parseLeaderboard,
  rankRows,
  reasoningLevels,
  testSetsOn,
  type BenchRow,
  type LeaderboardView,
} from "$lib/benchmark/leaderboard";

// The fixtures' file versions; their rows name no benchmark_version.
const V1 = "0.1.0";
const V2 = "0.2.0";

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
      rankRows(v, "closed-book", ALL, V1).map((r) => [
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
      rankRows(v, "analyst", ALL, V1).map((r) => [
        r.model,
        r.reasoning,
        r.overall,
      ])
    ).toEqual([
      ["Claude Opus 5.5", "high", 82.6],
      ["Claude Sonnet 5.5", "default", 76.1],
      ["Claude Opus 5.5", "medium", 75.0],
    ]);
  });

  test("a reasoning level filters to that level; All shows every row", () => {
    const v = view();
    for (const level of reasoningLevels(v, "closed-book")) {
      const rows = rankRows(v, "closed-book", level, V1);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((r) => r.reasoning === level)).toBe(true);
    }
    const onTrack = fixture().rows.filter((r) => r.track === "closed-book");
    expect(rankRows(v, "closed-book", ALL, V1)).toHaveLength(onTrack.length);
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
  expect(reasoningLevels(v, "analyst")).toEqual(["high", "medium", "default"]);
});

test("the breakdown columns are the four areas", () => {
  expect(breakdownColumns().map((c) => c.label)).toEqual([
    "Bonds",
    "Equities",
    "Rates & FX",
    "Options",
  ]);
});

test("a model with no analyst result is noted on that tab with a generic line", () => {
  const v = view();
  expect(missingOn(v, "analyst").map((m) => m.note)).toEqual([
    "Muse Spark 1.3 (Default) is not on this tab: it has no analyst result in this run.",
    "Claude Haiku 4.5 (Low) is not on this tab: it has no analyst result in this run.",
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
  });

  test("rejects a file with no rows", () => {
    const f = fixture();
    delete (f as Record<string, unknown>).rows;
    expect(parseLeaderboard(f)).toBeNull();
  });

  test.each([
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
    [
      "a bad convention miss",
      (f: ReturnType<typeof fixture>) => {
        f.rows[0].convention_misses = [{ area: "bonds", count: 2 }];
      },
    ],
    [
      "an unknown kit",
      (f: ReturnType<typeof fixture>) => {
        f.rows[0].kit = "open-kit";
      },
    ],
    [
      "a numeric kit",
      (f: ReturnType<typeof fixture>) => {
        f.rows[0].kit = 5;
      },
    ],
  ])(
    "leaves off a row with %s; the rest of the file still reads",
    (_, mutate) => {
      const f = fixture();
      mutate(f);
      const v = parseLeaderboard(f);
      expect(v).not.toBeNull();
      expect(v?.rows).toHaveLength(f.rows.length - 1);
      // rows[0] is Claude Opus 5.5 (high) on Analyst, scored 82.6.
      expect(v?.rows.some((r) => r.overall === 82.6)).toBe(false);
      expect(
        rankRows(v as LeaderboardView, "closed-book", ALL, V1)
      ).toHaveLength(5);
    }
  );

  test("a file whose every row is bad does not read", () => {
    const f = fixture();
    for (const r of f.rows) r.kit = "open-kit";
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

  test("rejects a non-object", () => {
    expect(parseLeaderboard(null)).toBeNull();
    expect(parseLeaderboard([])).toBeNull();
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
      "hasKits",
      "rows",
      "taskCount",
      "version",
    ]);
    for (const row of (v as LeaderboardView).rows) {
      expect(Object.keys(row).sort()).toEqual([
        "byArea",
        "conventionErrors",
        "kit",
        "kitExplicit",
        "maker",
        "model",
        "overall",
        "reasoning",
        "set",
        "taskSet",
        "tasks",
        "testSet",
        "track",
      ]);
    }
    expect(JSON.stringify(v)).not.toMatch(/SECRET|private-task/);
  });
});

describe("rows from before kits (no kit field)", () => {
  test("read as today's: same order and scores, every row plain, no kits shown", () => {
    const v = view();
    expect(v.hasKits).toBe(false);
    expect(v.rows.every((r) => r.kit === "plain" && !r.kitExplicit)).toBe(true);
    expect(v.rows.every((r) => r.set === "test" && r.taskSet === null)).toBe(
      true
    );
    // The order and scores of every row, as parsed before this change.
    expect(
      v.rows.map((r) => [r.model, r.track, r.reasoning, r.overall])
    ).toEqual([
      ["Claude Opus 5.5", "analyst", "high", 82.6],
      ["Claude Opus 5.5", "closed-book", "high", 71.25],
      ["Claude Sonnet 5.5", "analyst", "default", 76.1],
      ["Claude Opus 5.5", "analyst", "medium", 75.0],
      ["Claude Opus 5.5", "closed-book", "medium", 66.8],
      ["Claude Sonnet 5.5", "closed-book", "default", 63.9],
      ["Muse Spark 1.3", "closed-book", "default", 58.0],
      ["Claude Haiku 4.5", "closed-book", "low", 49.7],
    ]);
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

function kitsView(): LeaderboardView {
  const v = parseLeaderboard(kitsFixture());
  if (!v) throw new Error("kits fixture does not parse");
  return v;
}

const HEX_A = "a".repeat(64);
const HEX_B = "b".repeat(64);

describe("rows with a kit", () => {
  test("a plain and a ledger-models row for one model and level are both kept", () => {
    const v = kitsView();
    expect(v.hasKits).toBe(true);
    const eta = v.rows.filter(
      (r) => r.model === "Model Eta" && r.track === "analyst"
    );
    expect(eta.map((r) => [r.kit, r.kitExplicit, r.overall])).toEqual([
      ["plain", false, 44.0],
      ["ledger-models", true, 49.0],
    ]);
  });

  test("kit null reads as plain; a missing set and a numeric task_set read as null", () => {
    const f = kitsFixture();
    // rows[8]: Model Gamma's only Analyst row (ledger-models, 41.0).
    Object.assign(f.rows[8], { kit: null, task_set: 12 });
    delete f.rows[8].set;
    const v = parseLeaderboard(f);
    expect(v?.rows).toHaveLength(kitsView().rows.length);
    expect(v?.rows.find((r) => r.model === "Model Gamma")).toMatchObject({
      kit: "plain",
      kitExplicit: false,
      set: null,
      taskSet: null,
      overall: 41.0,
    });
  });

  test("a task_set that is not 64 lowercase hex reads as null", () => {
    for (const bad of [HEX_A.toUpperCase(), HEX_A.slice(1), `${HEX_A}0`, ""]) {
      const f = kitsFixture();
      f.rows[0].task_set = bad;
      expect(parseLeaderboard(f)?.rows[0].taskSet).toBeNull();
    }
  });

  test("an old no-kit row is dropped when the same model and level has an explicit plain row", () => {
    const v = kitsView();
    const alphaHigh = v.rows.filter(
      (r) =>
        r.model === "Model Alpha" &&
        r.reasoning === "high" &&
        r.track === "analyst"
    );
    expect(alphaHigh.map((r) => [r.kit, r.overall])).toEqual([
      ["ledger-models", 79.5],
      ["plain", 66.0],
    ]);
    expect(v.rows.some((r) => r.overall === 60.0)).toBe(false);
    expect(
      findRow(v, "analyst", {
        model: "Model Alpha",
        reasoning: "high",
        kit: "plain",
        testSet: V2,
      })?.overall
    ).toBe(66.0);
    expect(
      findRow(v, "analyst", {
        model: "Model Alpha",
        reasoning: "high",
        kit: "ledger-models",
        testSet: V2,
      })?.overall
    ).toBe(79.5);
  });

  test("a ledger-models row filed under closed-book is left off", () => {
    const v = kitsView();
    expect(rankRows(v, "closed-book", ALL, V2).map((r) => r.overall)).toEqual([
      70.0, 50.0,
    ]);
    expect(v.rows.some((r) => r.overall === 99.9)).toBe(false);
    // A ledger-models pick on closed-book finds the model's plain run.
    expect(
      findRow(v, "closed-book", {
        model: "Model Alpha",
        reasoning: "high",
        kit: "ledger-models",
        testSet: V2,
      })?.overall
    ).toBe(70.0);
  });

  test("the closed-book note leaves out ledger-models-only models", () => {
    const notes = missingOn(kitsView(), "closed-book").map((m) => m.note);
    expect(notes).toEqual([
      "Model Alpha (Low) is not on this tab: it has no closed-book result in this run.",
      "Model Delta (High) is not on this tab: it has no closed-book result in this run.",
      "Model Epsilon (Medium) is not on this tab: it has no closed-book result in this run.",
      "Model Zeta (Medium) is not on this tab: it has no closed-book result in this run.",
      "Model Eta (Medium) is not on this tab: it has no closed-book result in this run.",
    ]);
    expect(notes.join(" ")).not.toContain("Gamma");
    expect(missingOn(kitsView(), "analyst")).toEqual([]);
  });

  test("Analyst ranks every kit's row on its own", () => {
    expect(
      rankRows(kitsView(), "analyst", "high", V2).map((r) => [
        r.model,
        r.kit,
        r.overall,
      ])
    ).toEqual([
      ["Model Alpha", "ledger-models", 79.5],
      ["Model Alpha", "plain", 66.0],
      ["Model Beta", "ledger-models", 55.1],
      ["Model Beta", "plain", 52.3],
      ["Model Delta", "plain", 48.7],
      ["Model Delta", "ledger-models", 46.9],
    ]);
  });
});

function row(over: Partial<BenchRow>): BenchRow {
  return {
    model: "Model Alpha",
    maker: null,
    reasoning: "high",
    track: "analyst",
    kit: "plain",
    kitExplicit: true,
    set: "test",
    taskSet: HEX_A,
    testSet: "0.2.0",
    tasks: 25,
    overall: 60,
    byArea: { bonds: null, equities: null, "rates-fx": null, options: null },
    conventionErrors: [],
    ...over,
  };
}

describe("kitGap", () => {
  const plain = row({ overall: 66.0 });
  const lm = row({ kit: "ledger-models", overall: 79.5 });

  test("ledger-models minus plain for explicit kits on the same set and task_set", () => {
    expect(kitGap(plain, lm)).toBeCloseTo(13.5, 10);
    expect(formatGap(kitGap(plain, lm))).toBe("+13.5");
    const worse = row({ kit: "ledger-models", overall: 46.9 });
    const better = row({ overall: 48.7 });
    expect(kitGap(better, worse)).toBeCloseTo(-1.8, 10);
    expect(formatGap(kitGap(better, worse))).toBe("−1.8");
    expect(formatGap(0)).toBe("0.0");
    expect(formatGap(null)).toBe("—");
  });

  test.each([
    ["a different set", { set: "dev" }, {}],
    ["a missing set on both", { set: null }, { set: null }],
    ["a different task_set", { taskSet: HEX_B }, {}],
    ["a missing task_set", { taskSet: null }, {}],
    ["a missing task_set on both", { taskSet: null }, { taskSet: null }],
    ["a no-kit plain row", {}, { kitExplicit: false }],
  ] as [string, Partial<BenchRow>, Partial<BenchRow>][])(
    "is null for %s",
    (_, lmOver, plainOver) => {
      expect(
        kitGap(
          row({ overall: 66, ...plainOver }),
          row({ kit: "ledger-models", overall: 79.5, ...lmOver })
        )
      ).toBeNull();
    }
  );

  test("is null for one kit only", () => {
    expect(kitGap(plain, null)).toBeNull();
    expect(kitGap(null, lm)).toBeNull();
  });
});

describe("analystKitPairs", () => {
  test("All: one pair per model and level, best ledger-models then best plain first", () => {
    expect(
      analystKitPairs(kitsView(), ALL, V2).map((p) => [
        p.model,
        p.reasoning,
        p.plain,
        p.ledgerModels,
        formatGap(p.gap),
      ])
    ).toEqual([
      ["Model Alpha", "high", 66.0, 79.5, "+13.5"],
      ["Model Beta", "high", 52.3, 55.1, "—"],
      ["Model Epsilon", "medium", 50.0, 54.0, "—"],
      ["Model Eta", "medium", 44.0, 49.0, "—"],
      ["Model Zeta", "medium", 45.0, 47.0, "—"],
      ["Model Delta", "high", 48.7, 46.9, "−1.8"],
      ["Model Gamma", "default", null, 41.0, "—"],
      ["Model Alpha", "low", 57.4, null, "—"],
    ]);
  });

  test("a reasoning level keeps only its pairs", () => {
    expect(
      analystKitPairs(kitsView(), "medium", V2).map((p) => p.model)
    ).toEqual(["Model Epsilon", "Model Eta", "Model Zeta"]);
  });
});

/**
 * US-466: rows from two test sets, nine shaped like the live file (0.1,
 * 403 tasks) and four with benchmark_version 0.3 and 6 tasks. Scores are
 * invented.
 */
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

function setsView(raw: unknown = setsFixture()): LeaderboardView {
  const v = parseLeaderboard(raw);
  if (!v) throw new Error("sets fixture does not parse");
  return v;
}

describe("test sets", () => {
  test("a row's test set is its benchmark_version, else the file's version; tasks are read per row", () => {
    const f = setsFixture();
    delete f.rows[0].benchmark_version;
    f.rows[1].benchmark_version = 3;
    f.rows[2].benchmark_version = " ";
    delete f.rows[3].tasks;
    const v = setsView(f);
    expect(v.rows.slice(0, 4).map((r) => [r.testSet, r.tasks])).toEqual([
      ["0.1", 403],
      ["0.1", 403],
      ["0.1", 403],
      ["0.1", null],
    ]);
    expect(
      v.rows.slice(-4).map((r) => [r.model, r.kit, r.testSet, r.tasks])
    ).toEqual([
      ["Claude Opus 5.5", "ledger-models", "0.3", 6],
      ["Claude Opus 5.5", "plain", "0.3", 6],
      ["Claude Sonnet 5.5", "ledger-models", "0.3", 6],
      ["Claude Sonnet 5.5", "plain", "0.3", 6],
    ]);
  });

  test("sets list largest first, whatever the file order, with their most tasks", () => {
    const f = setsFixture();
    f.rows.reverse();
    // Task counts can differ slightly within a set: the largest shows.
    f.rows[0].tasks = 5;
    const v = setsView(f);
    expect(testSetsOn(v, "analyst")).toEqual([
      { id: "0.1", tasks: 403 },
      { id: "0.3", tasks: 6 },
    ]);
    expect(testSetsOn(v, "closed-book")).toEqual([{ id: "0.1", tasks: 403 }]);
    expect(v.taskCount).toBe(403);
    expect(formatMeta(v)).toBe("Test set v0.1 · 403 tasks · run Dec 2026");
    expect(formatTestSet(testSetsOn(v, "analyst")[1])).toBe(
      "Test set v0.3 · 6 tasks"
    );
    expect(formatTestSet({ id: "v0.3", tasks: null })).toBe("Test set v0.3");
  });

  test("each set ranks on its own; an explicit plain row hides an old row only in its own set", () => {
    const v = setsView();
    const ranked = (set: string) =>
      rankRows(v, "analyst", ALL, set).map((r) => [r.model, r.kit, r.overall]);
    expect(ranked("0.1")).toEqual([
      ["Claude Opus 5.5", "plain", 91.5],
      ["Claude Sonnet 5.5", "plain", 89.1],
      ["Claude Haiku 4.5", "plain", 68.2],
    ]);
    expect(ranked("0.3")).toEqual([
      ["Claude Opus 5.5", "ledger-models", 100.0],
      ["Claude Opus 5.5", "plain", 83.33],
      ["Claude Sonnet 5.5", "ledger-models", 83.33],
      ["Claude Sonnet 5.5", "plain", 66.67],
    ]);
    expect(v.rows).toHaveLength(13);
  });

  test("a run includes its test set: findRow follows it", () => {
    const v = setsView();
    const pick = {
      model: "Claude Opus 5.5",
      reasoning: "default",
      kit: "plain" as const,
    };
    expect(findRow(v, "analyst", { ...pick, testSet: "0.1" })?.overall).toBe(
      91.5
    );
    expect(findRow(v, "analyst", { ...pick, testSet: "0.3" })?.overall).toBe(
      83.33
    );
    expect(findRow(v, "closed-book", { ...pick, testSet: "0.3" })).toBeNull();
  });

  test("kit pairs never mix test sets", () => {
    const v = setsView();
    expect(
      analystKitPairs(v, ALL, "0.3").map((p) => [
        p.model,
        p.plain,
        p.ledgerModels,
        formatGap(p.gap),
      ])
    ).toEqual([
      ["Claude Opus 5.5", 83.33, 100.0, "+16.7"],
      ["Claude Sonnet 5.5", 66.67, 83.33, "+16.7"],
    ]);
    expect(
      analystKitPairs(v, ALL, "0.1").map((p) => [p.plain, p.ledgerModels])
    ).toEqual([
      [91.5, null],
      [89.1, null],
      [68.2, null],
    ]);
  });

  test("closed-book follows the same rules", () => {
    const f = setsFixture();
    f.rows.push(
      {
        model: "claude-cli:opus",
        name: "Claude Opus 5.5",
        track: "closed-book",
        reasoning: "default",
        kit: "plain",
        set: "test",
        tasks: 6,
        benchmark_version: "0.3",
        score: 99.0,
      },
      {
        model: "claude-cli:haiku",
        name: "Claude Haiku 4.5",
        track: "closed-book",
        reasoning: "default",
        kit: "plain",
        set: "test",
        tasks: 6,
        benchmark_version: "0.3",
        score: 50.0,
      }
    );
    const v = setsView(f);
    expect(testSetsOn(v, "closed-book")).toEqual([
      { id: "0.1", tasks: 403 },
      { id: "0.3", tasks: 6 },
    ]);
    expect(
      rankRows(v, "closed-book", ALL, "0.1").map((r) => [r.model, r.overall])
    ).toEqual([
      ["Claude Opus 5.5", 88.2],
      ["Muse Wonder 1.0", 86.4],
      ["Muse Spark 1.3", 84.9],
      ["Muse Ember 1.1", 80.3],
      ["Claude Sonnet 5.5", 77.6],
      ["Claude Haiku 4.5", 41.7],
    ]);
    expect(
      rankRows(v, "closed-book", ALL, "0.3").map((r) => [r.model, r.overall])
    ).toEqual([
      ["Claude Opus 5.5", 99.0],
      ["Claude Haiku 4.5", 50.0],
    ]);
  });

  test("task_set and the run's other fields stay off the view", () => {
    const json = JSON.stringify(setsView());
    expect(json).not.toMatch(/task_set|benchmark_version|cost_usd|run_date/);
    expect(json).not.toMatch(/misses_by_diagnosis|unparsed/);
  });
});

describe("rows with tiers", () => {
  const optionsRaw = () =>
    JSON.parse(
      readFileSync(
        path.resolve("src/tests/fixtures/benchmark-leaderboard-options.json"),
        "utf8"
      )
    );

  test("a row with tiers parses like the same row without them", () => {
    const raw = optionsRaw();
    expect(raw.rows[2].tiers).toBeDefined();
    const withTiers = parseLeaderboard(raw) as LeaderboardView;
    const { tiers: _tiers, ...plain } = raw.rows[2];
    raw.rows[2] = plain;
    const without = parseLeaderboard(raw) as LeaderboardView;
    expect(withTiers.rows).toHaveLength(4);
    expect(withTiers.rows[2]).toEqual(without.rows[2]);
    expect(withTiers.rows[2]).not.toHaveProperty("byTier");
    expect(withTiers.rows[2].overall).toBe(95.0);
  });

  test("tiers that aren't scores leave the row on", () => {
    for (const tiers of [{ "1": "70" }, [70], "bad", null]) {
      const raw = optionsRaw();
      raw.rows[3].tiers = tiers;
      const v = parseLeaderboard(raw) as LeaderboardView;
      expect(v.rows).toHaveLength(4);
      expect(v.rows[3]).not.toHaveProperty("byTier");
    }
  });

  test("a row with tiers ranks with its set's other rows", () => {
    const v = parseLeaderboard(optionsRaw()) as LeaderboardView;
    expect(
      rankRows(v, "closed-book", ALL, "0.4").map((r) => [r.model, r.overall])
    ).toEqual([
      ["Claude Haiku 4.5", 95.0],
      ["Claude Opus 5.5", 60.0],
    ]);
  });
});

describe("rows without by_level (US-498 metric 1)", () => {
  const FILES = [
    "benchmark-leaderboard.json",
    "benchmark-leaderboard-kits.json",
    "benchmark-leaderboard-sets.json",
    "benchmark-leaderboard-options.json",
  ];
  const load = (name: string) =>
    JSON.parse(
      readFileSync(path.resolve(`src/tests/fixtures/${name}`), "utf8")
    ) as { rows: Record<string, unknown>[] };

  test("a results file without by_level shows the same rows, ranks and area scores as the same file with it", () => {
    // Every fixture but the kits one still carries the field: the
    // "still has it" case the file must read as normal.
    for (const name of FILES) {
      if (name === "benchmark-leaderboard-kits.json") continue;
      expect(load(name).rows.some((r) => "by_level" in r)).toBe(true);
    }
    for (const name of FILES) {
      const raw = load(name);
      const withLevels = parseLeaderboard(raw) as LeaderboardView;
      for (const r of raw.rows) delete r.by_level;
      const without = parseLeaderboard(raw) as LeaderboardView;
      expect(without.rows).toEqual(withLevels.rows);
      expect(without.rows[0]).not.toHaveProperty("byLevel");
      for (const track of ["closed-book", "analyst"] as const) {
        for (const set of testSetsOn(withLevels, track)) {
          const ranked = (v: LeaderboardView) =>
            rankRows(v, track, ALL, set.id).map((r) => [
              r.model,
              r.reasoning,
              r.kit,
              r.overall,
              r.byArea,
            ]);
          expect(ranked(without)).toEqual(ranked(withLevels));
        }
      }
    }
  });

  test("a row with a bad by_level is kept; the field is ignored whatever it holds", () => {
    for (const bad of [null, "70", [{ "1": 70 }]]) {
      const raw = load("benchmark-leaderboard.json");
      raw.rows[0].by_level = bad;
      const v = parseLeaderboard(raw) as LeaderboardView;
      expect(v.rows).toHaveLength(raw.rows.length);
      expect(v.rows[0]).not.toHaveProperty("byLevel");
      expect(v.rows[0].overall).toBe(82.6);
    }
  });
});
