/**
 * US-386: the FinTekkers Valuation Bench leaderboard on /benchmark. Pure
 * code, no I/O: the server (src/lib/server/benchmark.ts) fetches the
 * published results/leaderboard.json and passes it to parseLeaderboard; the
 * page ranks, filters and labels the result with the helpers below.
 *
 * The file is written by `valuation-bench leaderboard`
 * (FinTekkers/Valuation-bench, src/valuation_bench/cli.py, cmd_leaderboard
 * and summarise):
 *
 *   { "benchmark": "FinTekkers Valuation Bench", "version": "<x.y.z>",
 *     "generated": "YYYY-MM-DD", "rows": [<row>, ...] }
 *
 * and each row is one run's summary.json plus a display name and maker:
 *
 *   { "model": "<adapter, e.g. claude-cli:opus>", "name"?: "...",
 *     "maker"?: "...", "track": "closed-book" | "analyst",
 *     "reasoning": "high" | ... | "default", "set": "test", "tasks": 400,
 *     "score": 71.25 (% of tasks correct, null if none),
 *     "by_area": { "bonds" | "equities" | "rates-fx" | "options": % | null },
 *     "by_level": { "1" | "2" | "3" | "4": % | null },
 *     "convention_misses": [{ "area": "bonds", "diagnosis": "...",
 *                             "count": 18 }, ...] (most common first),
 *     ...run metadata the page doesn't show }
 *
 * parseLeaderboard copies only those fields, so nothing else in the file
 * (a task, an answer, a prompt) can reach the page. Files written before the
 * track was renamed say "tool-use" for "analyst"; both are read as Analyst.
 */

export type Track = "closed-book" | "analyst";
export type AreaId = "bonds" | "equities" | "rates-fx" | "options";
export type LevelId = "1" | "2" | "3" | "4";
export type Breakdown = "area" | "level";

export const ALL = "All";

export const TRACKS: readonly { id: Track; label: string; line: string }[] = [
  {
    id: "closed-book",
    label: "Closed-book",
    line: "Closed-book: the model answers from what it knows, with no tools.",
  },
  {
    id: "analyst",
    label: "Analyst",
    line: "Analyst: the model may run Python (numpy only) in a sandbox, with any data files the task provides. It has no internet and no finance libraries.",
  },
];

export const AREAS: readonly { id: AreaId; label: string }[] = [
  { id: "bonds", label: "Bonds" },
  { id: "equities", label: "Equities" },
  { id: "rates-fx", label: "Rates & FX" },
  { id: "options", label: "Options" },
];

// The benchmark's levels 1-4, always shown by name.
export const LEVELS: readonly { id: LevelId; label: string; line: string }[] = [
  {
    id: "1",
    label: "Single-step",
    line: "One calculation from clean inputs.",
  },
  {
    id: "2",
    label: "Multi-step",
    line: "Several calculations chained together.",
  },
  {
    id: "3",
    label: "Market conventions",
    line: "The right day count, settlement or quoting convention decides the answer.",
  },
  {
    id: "4",
    label: "Messy data",
    line: "Inputs are incomplete or inconsistent, as they often are in practice.",
  },
];

// valuation-bench's --effort values, plus "default", most reasoning first.
const REASONING_ORDER = ["max", "xhigh", "high", "medium", "low", "default"];
const REASONING_LABELS: Record<string, string> = {
  max: "Max",
  xhigh: "XHigh",
  high: "High",
  medium: "Medium",
  low: "Low",
  default: "Default",
};

export interface ConventionError {
  /** The grader's diagnosis, as it reports it (e.g. "daycount-30-360-us"). */
  label: string;
  area: string;
  count: number;
}

export interface BenchRow {
  /** Display name: the file's name, else its model (adapter) id. */
  model: string;
  maker: string | null;
  /** The file's reasoning level, e.g. "high" or "default". */
  reasoning: string;
  track: Track;
  overall: number;
  byArea: Record<AreaId, number | null>;
  byLevel: Record<LevelId, number | null>;
  conventionErrors: ConventionError[];
}

export interface LeaderboardView {
  version: string;
  /** The date the file was generated, YYYY-MM-DD. */
  generated: string;
  /** The most tasks any row was scored on, or null with no counts. */
  taskCount: number | null;
  rows: BenchRow[];
}

export interface Column {
  id: string;
  label: string;
}

export interface Missing {
  model: string;
  reasoning: string;
  note: string;
}

const own = (o: object, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(o, key);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isScore = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

const nonEmpty = (v: unknown): v is string =>
  typeof v === "string" && v.trim() !== "";

function scores<K extends string>(
  raw: unknown,
  ids: readonly { id: K }[]
): Record<K, number | null> | null {
  if (raw === undefined) raw = {};
  if (!isRecord(raw)) return null;
  const out = {} as Record<K, number | null>;
  for (const { id } of ids) {
    const v = own(raw, id) ? raw[id] : null;
    if (v !== null && !isScore(v)) return null;
    out[id] = v;
  }
  return out;
}

function parseErrors(raw: unknown): ConventionError[] | null {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return null;
  const out: ConventionError[] = [];
  for (const e of raw) {
    if (!isRecord(e)) return null;
    const { area, diagnosis, count } = e;
    if (!nonEmpty(area) || !nonEmpty(diagnosis) || !isScore(count)) {
      return null;
    }
    out.push({ label: diagnosis, area, count });
  }
  return out;
}

function parseRow(raw: unknown): BenchRow | null {
  if (!isRecord(raw)) return null;
  const { model, name, maker, track, reasoning, score } = raw;
  if (!nonEmpty(model)) return null;
  if (track !== "closed-book" && track !== "analyst" && track !== "tool-use") {
    return null;
  }
  if (!isScore(score)) return null;
  if (reasoning !== undefined && !nonEmpty(reasoning)) return null;
  if (name !== undefined && !nonEmpty(name)) return null;
  if (maker !== undefined && typeof maker !== "string") return null;
  const byArea = scores(raw.by_area, AREAS);
  const byLevel = scores(raw.by_level, LEVELS);
  const conventionErrors = parseErrors(raw.convention_misses);
  if (!byArea || !byLevel || !conventionErrors) return null;
  return {
    model: name ?? model,
    maker: maker ? maker : null,
    reasoning: reasoning ?? "default",
    track: track === "tool-use" ? "analyst" : track,
    overall: score,
    byArea,
    byLevel,
    conventionErrors,
  };
}

/**
 * The leaderboard view of a parsed leaderboard.json, or null when it does
 * not match the schema above. Only the listed fields are copied.
 */
export function parseLeaderboard(raw: unknown): LeaderboardView | null {
  if (!isRecord(raw)) return null;
  const { version, generated, rows } = raw;
  if (!nonEmpty(version) || !nonEmpty(generated)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(generated)) return null;
  if (!Array.isArray(rows)) return null;
  const parsed: BenchRow[] = [];
  let taskCount: number | null = null;
  for (const r of rows) {
    // A run with no scored tasks has score null: it has no result on its
    // track, so it is left off that tab rather than failing the file.
    if (isRecord(r) && own(r, "score") && r.score === null) continue;
    const row = parseRow(r);
    if (!row) return null;
    parsed.push(row);
    const tasks = (r as Record<string, unknown>).tasks;
    if (isScore(tasks)) taskCount = Math.max(taskCount ?? 0, tasks);
  }
  return { version, generated, taskCount, rows: parsed };
}

export function reasoningLabel(reasoning: string): string {
  return own(REASONING_LABELS, reasoning)
    ? REASONING_LABELS[reasoning]
    : reasoning;
}

export function trackLabel(track: Track): string {
  return TRACKS.find((t) => t.id === track)?.label ?? track;
}

export function areaLabel(area: string): string {
  return AREAS.find((a) => a.id === area)?.label ?? area;
}

/** The reasoning levels with a result on `track`, most reasoning first. */
export function reasoningLevels(view: LeaderboardView, track: Track): string[] {
  const found = new Set(
    view.rows.filter((r) => r.track === track).map((r) => r.reasoning)
  );
  const rank = (r: string) => {
    const i = REASONING_ORDER.indexOf(r);
    return i === -1 ? REASONING_ORDER.length : i;
  };
  // Array sort is stable: unknown levels keep the file's order.
  return [...found].sort((a, b) => rank(a) - rank(b));
}

/** `track`'s rows at `reasoning` (or every level for ALL), best first. */
export function rankRows(
  view: LeaderboardView,
  track: Track,
  reasoning: string
): BenchRow[] {
  return view.rows
    .filter(
      (r) =>
        r.track === track && (reasoning === ALL || r.reasoning === reasoning)
    )
    .sort((a, b) => b.overall - a.overall);
}

export function breakdownColumns(by: Breakdown): Column[] {
  return (by === "area" ? AREAS : LEVELS).map(({ id, label }) => ({
    id,
    label,
  }));
}

export function breakdownValue(
  row: BenchRow,
  by: Breakdown,
  id: string
): number | null {
  const scores: Record<string, number | null> =
    by === "area" ? row.byArea : row.byLevel;
  return own(scores, id) ? scores[id] : null;
}

export const sameRun = (
  a: { model: string; reasoning: string },
  b: { model: string; reasoning: string }
): boolean => a.model === b.model && a.reasoning === b.reasoning;

/** The model's row on `track`, or null when it has no result there. */
export function findRow(
  view: LeaderboardView,
  track: Track,
  pick: { model: string; reasoning: string }
): BenchRow | null {
  return view.rows.find((r) => r.track === track && sameRun(r, pick)) ?? null;
}

/**
 * Models (with their reasoning level) that have a result on another track
 * but not on `track`, each with the one-line note the tab shows. The file
 * gives no reason, so the note says only that there is no result.
 */
export function missingOn(view: LeaderboardView, track: Track): Missing[] {
  const here = view.rows.filter((r) => r.track === track);
  const out: Missing[] = [];
  for (const r of view.rows) {
    if (r.track === track) continue;
    if (here.some((h) => sameRun(h, r))) continue;
    if (out.some((m) => sameRun(m, r))) continue;
    const name = `${r.model} (${reasoningLabel(r.reasoning)})`;
    out.push({
      model: r.model,
      reasoning: r.reasoning,
      note: `${name} is not on this tab: it has no ${trackLabel(
        track
      ).toLowerCase()} result in this run.`,
    });
  }
  return out;
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** The header's mono line: test-set version, task count and run month. */
export function formatMeta(view: LeaderboardView): string {
  const version = /^v/i.test(view.version) ? view.version : `v${view.version}`;
  const [year, month] = view.generated.split("-");
  const parts = [`Test set ${version}`];
  if (view.taskCount !== null) parts.push(`${view.taskCount} tasks`);
  parts.push(`run ${MONTHS[Number(month) - 1] ?? month} ${year}`);
  return parts.join(" · ");
}

export function formatScore(score: number | null): string {
  return score === null ? "—" : score.toFixed(1);
}
