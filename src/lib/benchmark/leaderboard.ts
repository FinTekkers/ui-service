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
 *     "benchmark_version"?: "<x.y>" (the row's test set; none = the file's
 *                                    version),
 *     "kit"?: "plain" | "ledger-models" (analyst only; none = plain),
 *     "task_set"?: "<64 hex: a one-way fingerprint of the scored tasks>",
 *     "score": 71.25 (% of tasks correct, null if none),
 *     "by_area": { "bonds" | "equities" | "rates-fx" | "options": % | null },
 *     "by_level": { "1" | "2" | "3" | "4": % | null },
 *     "tiers"?: { "1" | "2" | "3": % | null } (the option set only),
 *     "convention_misses": [{ "area": "bonds", "diagnosis": "...",
 *                             "count": 18 }, ...] (most common first),
 *     ...run metadata the page doesn't show }
 *
 * parseLeaderboard copies only those fields, so nothing else in the file
 * (a task, an answer, a prompt) can reach the page. Files written before the
 * track was renamed say "tool-use" for "analyst"; both are read as Analyst.
 *
 * US-462: a row that breaks the schema (an unknown kit, track or score) is
 * left off and the rest of the file still shows. A row is one run of a
 * model at a reasoning level with a kit, so a plain and a ledger-models row
 * never replace each other. task_set is only compared, never shown.
 *
 * US-466: a row's test set is its benchmark_version, else the file's
 * version. Test sets differ in size (403 tasks against 6), so scores of
 * different sets are never ranked, paired or swapped: each set is its own
 * table, largest first, and a run includes its test set.
 *
 * US-489: a row with tiers is an option set row. It scores each tier, has
 * its own table and is never ranked with rows without tiers. A tier key
 * outside TIERS is ignored.
 */

import { ANALYST_TEXT } from "./methodology";

export type Track = "closed-book" | "analyst";
export type AreaId = "bonds" | "equities" | "rates-fx" | "options";
export type LevelId = "1" | "2" | "3" | "4";
export type TierId = "1" | "2" | "3";
export type Breakdown = "area" | "level";
export type Kit = "plain" | "ledger-models";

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
    line: ANALYST_TEXT,
  },
];

export const KITS: readonly { id: Kit; label: string }[] = [
  { id: "plain", label: "Plain" },
  { id: "ledger-models", label: "Ledger-models" },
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

// The option set's tiers 1-3, always shown by name.
export const TIERS: readonly { id: TierId; label: string }[] = [
  { id: "1", label: "Risk of one book" },
  { id: "2", label: "Prices move" },
  { id: "3", label: "A book with a life" },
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
  /** The file's kit; a row without one ran before kits and is plain. */
  kit: Kit;
  /** Whether the file names the kit (false for rows from before kits). */
  kitExplicit: boolean;
  /** The file's test set, e.g. "test", or null. */
  set: string | null;
  /** The scored tasks' fingerprint (64 hex), or null. Never shown. */
  taskSet: string | null;
  /** The row's test set version: benchmark_version, else the file's. */
  testSet: string;
  /** The tasks the row was scored on, or null. */
  tasks: number | null;
  overall: number;
  byArea: Record<AreaId, number | null>;
  byLevel: Record<LevelId, number | null>;
  /** The option set's score per tier, or null for a row without tiers. */
  byTier: Record<TierId, number | null> | null;
  conventionErrors: ConventionError[];
}

export interface LeaderboardView {
  version: string;
  /** The date the file was generated, YYYY-MM-DD. */
  generated: string;
  /** The most tasks any row was scored on, or null with no counts. */
  taskCount: number | null;
  /** Whether any row names its kit: only then does the page show kits. */
  hasKits: boolean;
  rows: BenchRow[];
}

/** One run: a model at a reasoning level with a kit, on one test set. */
export interface RunKey {
  model: string;
  reasoning: string;
  kit: Kit;
  testSet: string;
  /** US-489: true for an option set run (a row with tiers). */
  tiered?: boolean;
}

/** A test set and the most tasks any of its rows was scored on. */
export interface TestSet {
  id: string;
  tasks: number | null;
}

/** A model and reasoning level's Analyst scores with each kit. */
export interface KitPair {
  model: string;
  reasoning: string;
  plain: number | null;
  ledgerModels: number | null;
  /** Ledger-models minus plain, or null when the two can't be compared. */
  gap: number | null;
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

const isKit = (v: unknown): v is Kit => KITS.some((k) => k.id === v);

const TASK_SET = /^[0-9a-f]{64}$/;

function parseRow(raw: unknown, version: string): BenchRow | null {
  if (!isRecord(raw)) return null;
  const { model, name, maker, track, reasoning, score, kit, set, tasks } = raw;
  const benchmarkVersion = raw.benchmark_version;
  if (!nonEmpty(model)) return null;
  if (track !== "closed-book" && track !== "analyst" && track !== "tool-use") {
    return null;
  }
  if (!isScore(score)) return null;
  if (reasoning !== undefined && !nonEmpty(reasoning)) return null;
  if (name !== undefined && !nonEmpty(name)) return null;
  if (maker !== undefined && typeof maker !== "string") return null;
  const kitExplicit = kit !== undefined && kit !== null;
  if (kitExplicit && !isKit(kit)) return null;
  // Kits are Analyst sandboxes: a closed-book run has no tools to kit out.
  if (kit === "ledger-models" && track === "closed-book") return null;
  const taskSet = raw.task_set;
  const byArea = scores(raw.by_area, AREAS);
  const byLevel = scores(raw.by_level, LEVELS);
  const tiered = raw.tiers !== undefined;
  const byTier = tiered ? scores(raw.tiers, TIERS) : null;
  const conventionErrors = parseErrors(raw.convention_misses);
  if (!byArea || !byLevel || (tiered && !byTier) || !conventionErrors) {
    return null;
  }
  return {
    model: name ?? model,
    maker: maker ? maker : null,
    reasoning: reasoning ?? "default",
    track: track === "tool-use" ? "analyst" : track,
    kit: kitExplicit ? (kit as Kit) : "plain",
    kitExplicit,
    set: nonEmpty(set) ? set : null,
    taskSet:
      typeof taskSet === "string" && TASK_SET.test(taskSet) ? taskSet : null,
    testSet: nonEmpty(benchmarkVersion) ? benchmarkVersion : version,
    tasks: isScore(tasks) ? tasks : null,
    overall: score,
    byArea,
    byLevel,
    byTier,
    conventionErrors,
  };
}

/**
 * The leaderboard view of a parsed leaderboard.json, or null when the file
 * itself (or every row in it) does not match the schema above. A bad row is
 * left off. Only the listed fields are copied.
 */
export function parseLeaderboard(raw: unknown): LeaderboardView | null {
  if (!isRecord(raw)) return null;
  const { version, generated, rows } = raw;
  if (!nonEmpty(version) || !nonEmpty(generated)) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(generated)) return null;
  if (!Array.isArray(rows)) return null;
  const parsed: BenchRow[] = [];
  let bad = 0;
  for (const r of rows) {
    // A run with no scored tasks has score null: it has no result on its
    // track, so it is left off that tab rather than failing the file.
    if (isRecord(r) && own(r, "score") && r.score === null) continue;
    const row = parseRow(r, version);
    if (!row) {
      bad++;
      continue;
    }
    parsed.push(row);
  }
  if (bad > 0 && parsed.length === 0) return null;
  // A model with both a row from before kits and an explicit plain row on
  // a track and test set shows only the explicit one.
  const kept = parsed.filter(
    (row) =>
      row.kitExplicit ||
      !parsed.some(
        (p) => p.kitExplicit && p.track === row.track && sameRun(p, row)
      )
  );
  return {
    version,
    generated,
    taskCount: setsOf(kept)[0]?.tasks ?? null,
    hasKits: kept.some((row) => row.kitExplicit),
    rows: kept,
  };
}

export function reasoningLabel(reasoning: string): string {
  return own(REASONING_LABELS, reasoning)
    ? REASONING_LABELS[reasoning]
    : reasoning;
}

export function trackLabel(track: Track): string {
  return TRACKS.find((t) => t.id === track)?.label ?? track;
}

export function kitLabel(kit: Kit): string {
  return KITS.find((k) => k.id === kit)?.label ?? kit;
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

/**
 * The test sets of `rows`, largest first (by their most tasks; a set with
 * no counts last), then in file order.
 */
function setsOf(rows: BenchRow[]): TestSet[] {
  const out: TestSet[] = [];
  for (const r of rows) {
    const s = out.find((o) => o.id === r.testSet);
    if (!s) out.push({ id: r.testSet, tasks: r.tasks });
    else if (r.tasks !== null) s.tasks = Math.max(s.tasks ?? 0, r.tasks);
  }
  // Array sort is stable: sets of one size keep the file's order.
  return out.sort((a, b) => (b.tasks ?? -1) - (a.tasks ?? -1));
}

/** The test sets with a result on `track`, largest first. */
export function testSetsOn(view: LeaderboardView, track: Track): TestSet[] {
  return setsOf(view.rows.filter((r) => r.track === track));
}

/**
 * `track`'s rows on `testSet` at `reasoning` (or every level for ALL), best
 * first. Rows of different test sets are never ranked together.
 */
export function rankRows(
  view: LeaderboardView,
  track: Track,
  reasoning: string,
  testSet: string
): BenchRow[] {
  return view.rows
    .filter(
      (r) =>
        r.track === track &&
        r.testSet === testSet &&
        (reasoning === ALL || r.reasoning === reasoning)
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

export function tierColumns(): Column[] {
  return TIERS.map(({ id, label }) => ({ id, label }));
}

export function tierValue(row: BenchRow, id: string): number | null {
  const scores: Record<string, number | null> | null = row.byTier;
  return scores && own(scores, id) ? scores[id] : null;
}

// A row is an option set run by its tiers, a pick by its flag.
const isTiered = (k: RunKey | BenchRow): boolean =>
  "byTier" in k ? k.byTier !== null : k.tiered === true;

export const sameRun = (a: RunKey, b: RunKey): boolean =>
  a.model === b.model &&
  a.reasoning === b.reasoning &&
  a.kit === b.kit &&
  a.testSet === b.testSet &&
  isTiered(a) === isTiered(b);

const sameModel = (
  a: { model: string; reasoning: string },
  b: { model: string; reasoning: string }
): boolean => a.model === b.model && a.reasoning === b.reasoning;

/** The run `pick` names on `track`: closed-book has no kits, so plain. */
export const onTrack = (track: Track, pick: RunKey): RunKey =>
  track === "analyst" ? pick : { ...pick, kit: "plain" };

/** The model's row on `track`, or null when it has no result there. */
export function findRow(
  view: LeaderboardView,
  track: Track,
  pick: RunKey
): BenchRow | null {
  const key = onTrack(track, pick);
  return view.rows.find((r) => r.track === track && sameRun(r, key)) ?? null;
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
    // A ledger-models run has no closed-book counterpart to miss. On
    // Analyst, a result with either kit counts.
    if (track === "closed-book" && r.kit === "ledger-models") continue;
    if (here.some((h) => sameModel(h, r))) continue;
    if (out.some((m) => sameModel(m, r))) continue;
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

/**
 * Ledger-models minus plain, or null unless both rows name their kit and
 * share a test set and a task_set fingerprint: only then were both runs
 * scored on the same tasks.
 */
export function kitGap(
  plain: BenchRow | null,
  ledgerModels: BenchRow | null
): number | null {
  if (!plain || !ledgerModels) return null;
  if (!plain.kitExplicit || plain.kit !== "plain") return null;
  if (!ledgerModels.kitExplicit || ledgerModels.kit !== "ledger-models") {
    return null;
  }
  if (plain.set === null || plain.set !== ledgerModels.set) return null;
  if (plain.taskSet === null || plain.taskSet !== ledgerModels.taskSet) {
    return null;
  }
  return ledgerModels.overall - plain.overall;
}

/**
 * One pair per model and reasoning level on the Analyst track's `testSet`
 * at `reasoning` (or every level for ALL): its plain and ledger-models scores
 * and their gap. Best ledger-models score first, then best plain; a pair
 * without a score sorts after every pair with one.
 */
export function analystKitPairs(
  view: LeaderboardView,
  reasoning: string,
  testSet: string
): KitPair[] {
  const rows = view.rows.filter(
    (r) =>
      r.track === "analyst" &&
      r.testSet === testSet &&
      (reasoning === ALL || r.reasoning === reasoning)
  );
  const out: KitPair[] = [];
  for (const r of rows) {
    if (out.some((p) => sameModel(p, r))) continue;
    const pick = (kit: Kit) =>
      rows.find((o) => sameModel(o, r) && o.kit === kit) ?? null;
    const plain = pick("plain");
    const lm = pick("ledger-models");
    out.push({
      model: r.model,
      reasoning: r.reasoning,
      plain: plain ? plain.overall : null,
      ledgerModels: lm ? lm.overall : null,
      gap: kitGap(plain, lm),
    });
  }
  const desc = (a: number | null, b: number | null) =>
    (b ?? -Infinity) - (a ?? -Infinity) || 0;
  return out.sort(
    (a, b) => desc(a.ledgerModels, b.ledgerModels) || desc(a.plain, b.plain)
  );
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

/** A test set's version as shown: "v0.3". */
export const testSetLabel = (id: string): string =>
  /^v/i.test(id) ? id : `v${id}`;

/** A test set's heading: "Test set v0.3 · 6 tasks". */
export function formatTestSet(set: TestSet): string {
  const parts = [`Test set ${testSetLabel(set.id)}`];
  if (set.tasks !== null) parts.push(`${set.tasks} tasks`);
  return parts.join(" · ");
}

/**
 * The header's mono line: the largest test set's version and task count,
 * and the run month.
 */
export function formatMeta(view: LeaderboardView): string {
  const largest = setsOf(view.rows)[0] ?? {
    id: view.version,
    tasks: view.taskCount,
  };
  const [year, month] = view.generated.split("-");
  return [
    formatTestSet(largest),
    `run ${MONTHS[Number(month) - 1] ?? month} ${year}`,
  ].join(" · ");
}

export function formatScore(score: number | null): string {
  return score === null ? "—" : score.toFixed(1);
}

/** A gap in points, signed: "+4.2", "−1.8", "0.0", or "—" for none. */
export function formatGap(gap: number | null): string {
  if (gap === null) return "—";
  const tenths = Math.round(gap * 10);
  if (tenths === 0) return "0.0";
  return `${tenths > 0 ? "+" : "−"}${(Math.abs(tenths) / 10).toFixed(1)}`;
}
