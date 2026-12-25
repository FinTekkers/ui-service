<!-- US-386: /benchmark's Leaderboard card, from the approved design (Option
     B): one tab per track, Reasoning and Break down by selectors, and a
     ranked table whose Model-cell button selects a row. The page holds the
     state; every value here comes from leaderboard.json. US-462: once a row
     names its kit, the Analyst tab gets a Kit column (each kit is its own
     row) and the plain vs ledger-models table under the ranking. US-466:
     each test set is its own ranked table (and kits table), largest first,
     headed by its set and task count when the tab has more than one.
     US-489: option set rows (rows with tiers) get their own table with a
     column per tier, never ranked with the rest; a set split in two heads
     both tables. -->
<script lang="ts">
  import AnalystKitsTable from "./AnalystKitsTable.svelte";
  import {
    ALL,
    TRACKS,
    breakdownColumns,
    breakdownValue,
    formatScore,
    formatTestSet,
    kitLabel,
    missingOn,
    onTrack,
    rankRows,
    reasoningLabel,
    reasoningLevels,
    sameRun,
    testSetLabel,
    testSetsOn,
    tierColumns,
    tierValue,
    type BenchRow,
    type Breakdown,
    type LeaderboardView,
    type RunKey,
    type TestSet,
    type Track,
  } from "$lib/benchmark/leaderboard";

  export let view: LeaderboardView;
  export let track: Track;
  export let reasoning: string;
  export let by: Breakdown;
  export let selected: RunKey | null;

  const BREAKDOWNS: { id: Breakdown; label: string }[] = [
    { id: "area", label: "Area" },
    { id: "level", label: "Level" },
  ];

  const tabs: HTMLButtonElement[] = [];

  $: current = TRACKS.find((t) => t.id === track) ?? TRACKS[0];
  $: levels = reasoningLevels(view, track);
  $: sets = testSetsOn(view, track);
  // One table per test set with rows at this level, and one more for its
  // option set rows; ranks restart in each. With none, one empty table says
  // so.
  $: ranked = sets.flatMap((set) => {
    const rows = rankRows(view, track, reasoning, set.id);
    const plain = rows.filter((r) => r.byTier === null);
    const tiered = rows.filter((r) => r.byTier !== null);
    const split = plain.length > 0 && tiered.length > 0;
    return [
      { set, rows: plain, tiered: false, headed: manySets || split },
      { set, rows: tiered, tiered: true, headed: true },
    ].filter((t) => t.rows.length);
  });
  $: tables = ranked.length
    ? ranked
    : [
        {
          set: null as TestSet | null,
          rows: [] as BenchRow[],
          tiered: false,
          headed: false,
        },
      ];
  $: manySets = sets.length > 1;
  $: columns = breakdownColumns(by);
  const tiers = tierColumns();

  const tableTitle = (set: TestSet, tiered: boolean) =>
    tiered ? `${formatTestSet(set)} · Option set` : formatTestSet(set);

  // The rows a table's kits table pairs: never option set rows with others.
  const rowsOf = (view: LeaderboardView, tiered: boolean): LeaderboardView => ({
    ...view,
    rows: view.rows.filter((r) => (r.byTier !== null) === tiered),
  });
  $: missing = missingOn(view, track);
  // Kits are Analyst sandboxes, and files from before kits show none.
  $: showKit = view.hasKits && track === "analyst";

  // The set's kits table shows once one of its Analyst rows names its kit.
  const hasKitRows = (view: LeaderboardView, set: TestSet, tiered: boolean) =>
    rowsOf(view, tiered).rows.some(
      (r) => r.track === "analyst" && r.testSet === set.id && r.kitExplicit
    );

  const isSelected = (row: BenchRow, pick: typeof selected, on: Track) =>
    pick !== null && sameRun(row, onTrack(on, pick));

  // The run's hidden label, as ConventionErrorsCard's heading names it.
  const runName = (row: BenchRow, kits: boolean, named: boolean) =>
    ` (${[
      reasoningLabel(row.reasoning),
      ...(kits ? [kitLabel(row.kit)] : []),
      ...(named ? [`test set ${testSetLabel(row.testSet)}`] : []),
    ].join(", ")})`;

  // Arrow keys move between the tabs (and choose one), as a tablist does.
  function onTabKey(event: KeyboardEvent, i: number) {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = (i + step + TRACKS.length) % TRACKS.length;
    track = TRACKS[next].id;
    tabs[next]?.focus();
  }
</script>

<section class="card" aria-labelledby="leaderboard-title">
  <div class="card-head">
    <h2 id="leaderboard-title" class="panel-title">Leaderboard</h2>
    <p class="note">
      Score = % of test tasks answered correctly. Click a model to see where it
      loses points.
    </p>
  </div>
  <div class="controls">
    <div class="tabs" role="tablist" aria-label="Track">
      {#each TRACKS as t, i (t.id)}
        <button
          bind:this={tabs[i]}
          type="button"
          role="tab"
          id="benchmark-tab-{t.id}"
          aria-selected={t.id === track}
          aria-controls="benchmark-panel"
          tabindex={t.id === track ? 0 : -1}
          class:current={t.id === track}
          on:click={() => (track = t.id)}
          on:keydown={(e) => onTabKey(e, i)}>{t.label}</button
        >
      {/each}
    </div>
    <div class="selectors">
      <div class="selector">
        <span id="benchmark-reasoning-label">Reasoning</span>
        <div
          class="group"
          role="group"
          aria-labelledby="benchmark-reasoning-label"
        >
          {#each [ALL, ...levels] as level (level)}
            <button
              type="button"
              class="toggle"
              aria-pressed={level === reasoning}
              on:click={() => (reasoning = level)}
              >{level === ALL ? ALL : reasoningLabel(level)}</button
            >
          {/each}
        </div>
      </div>
      <div class="selector">
        <span id="benchmark-by-label">Break down by</span>
        <div class="group" role="group" aria-labelledby="benchmark-by-label">
          {#each BREAKDOWNS as b (b.id)}
            <button
              type="button"
              class="toggle"
              aria-pressed={b.id === by}
              on:click={() => (by = b.id)}>{b.label}</button
            >
          {/each}
        </div>
      </div>
    </div>
  </div>
  <div
    id="benchmark-panel"
    role="tabpanel"
    aria-labelledby="benchmark-tab-{current.id}"
  >
    <p class="track-line">{current.line}</p>
    {#each tables as { set, rows, tiered, headed }, k (`${set?.id}-${tiered}`)}
      {#if set && headed}
        <h3 id="benchmark-set-{k}" class="set-title">
          {tableTitle(set, tiered)}
        </h3>
      {/if}
      <div class="table-scroll">
        <table
          aria-labelledby={set && headed ? `benchmark-set-${k}` : undefined}
        >
          <thead>
            <tr>
              <th scope="col" class="l">#</th>
              <th scope="col" class="l">Model</th>
              <th scope="col" class="l">Reasoning</th>
              {#if showKit}<th scope="col" class="l">Kit</th>{/if}
              <th scope="col" class="l">Overall</th>
              {#each columns as c, j (c.id)}
                <th scope="col" class:first-bd={j === 0}>{c.label}</th>
              {/each}
              {#if tiered}
                {#each tiers as c, j (c.id)}
                  <th scope="col" class:first-bd={j === 0}>{c.label}</th>
                {/each}
              {/if}
            </tr>
          </thead>
          <tbody>
            {#each rows as row, i}
              <tr class:sel={isSelected(row, selected, track)}>
                <td class="l rank">{i + 1}</td>
                <td class="l model">
                  <button
                    type="button"
                    aria-pressed={isSelected(row, selected, track)}
                    on:click={() =>
                      (selected = {
                        model: row.model,
                        reasoning: row.reasoning,
                        kit: row.kit,
                        testSet: row.testSet,
                        tiered: row.byTier !== null,
                      })}
                    >{row.model}<span class="visually-hidden"
                      >{runName(row, showKit, manySets)}</span
                    ></button
                  >
                  {#if row.maker}<small>{row.maker}</small>{/if}
                </td>
                <td class="l">{reasoningLabel(row.reasoning)}</td>
                {#if showKit}<td class="l kit">{kitLabel(row.kit)}</td>{/if}
                <td class="l overall">
                  {formatScore(row.overall)}
                  <span class="bar" aria-hidden="true"
                    ><i
                      style:width="{Math.min(100, Math.max(0, row.overall))}%"
                    /></span
                  >
                </td>
                {#each columns as c, j (c.id)}
                  <td class:first-bd={j === 0}
                    >{formatScore(breakdownValue(row, by, c.id))}</td
                  >
                {/each}
                {#if tiered}
                  {#each tiers as c, j (c.id)}
                    <td class:first-bd={j === 0}
                      >{formatScore(tierValue(row, c.id))}</td
                    >
                  {/each}
                {/if}
              </tr>
            {:else}
              <tr class="empty-row">
                <td
                  colspan={(showKit ? 5 : 4) +
                    columns.length +
                    (tiered ? tiers.length : 0)}>No results on this track.</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if set && showKit && hasKitRows(view, set, tiered)}
        <AnalystKitsTable
          view={rowsOf(view, tiered)}
          {reasoning}
          testSet={set.id}
          setName={headed ? tableTitle(set, tiered) : null}
        />
      {/if}
    {/each}
    {#if missing.length}
      <div class="table-notes">
        {#each missing as m}
          <p>{m.note}</p>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    min-width: 0;
  }
  .card-head {
    padding: 20px 24px 0;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
    overflow-wrap: anywhere;
  }
  .note {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 12px 24px;
    padding: 12px 24px 0;
    border-bottom: 1px solid var(--line);
  }
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
  }
  /* Underlined like FreeNav's current link. */
  [role="tab"] {
    border: 0;
    background: none;
    padding: 10px 0;
    margin-bottom: -1px;
    font: inherit;
    font-size: 15px;
    color: #33404f;
    cursor: pointer;
    border-bottom: 2px solid transparent;
  }
  [role="tab"]:hover {
    color: var(--accent);
  }
  [role="tab"].current {
    color: var(--ink);
    font-weight: 600;
    border-bottom-color: var(--accent);
  }
  [role="tab"]:focus-visible,
  .model button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .selectors {
    margin-left: auto;
    display: flex;
    flex-wrap: wrap;
    gap: 10px 20px;
    padding-bottom: 10px;
  }
  .selector {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    font-size: 13px;
    color: var(--muted);
  }
  /* The /free/btc-vs-spy toggle group. */
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    padding: 6px 12px;
    border: 0;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
  }
  .toggle:last-child {
    border-right: 0;
  }
  .toggle[aria-pressed="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .track-line,
  .table-notes {
    margin: 0;
    padding: 12px 24px;
    font-size: 13px;
    color: var(--muted);
  }
  .set-title {
    margin: 0;
    padding: 12px 24px 8px;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .table-notes p {
    margin: 0;
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    min-width: 820px;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 10px 12px;
    text-align: right;
    white-space: nowrap;
  }
  .l {
    text-align: left;
  }
  thead tr {
    background: #f8f9fb;
  }
  th {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
    border-top: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
  }
  tbody {
    font-family: var(--mono);
  }
  tbody tr {
    border-bottom: 1px solid #eef1f5;
  }
  tbody tr:hover {
    background: #f8f9fb;
  }
  tbody tr.sel {
    background: #eef2fd;
  }
  .rank {
    width: 40px;
    color: var(--muted);
  }
  .model {
    font-family: var(--sans);
    white-space: normal;
    min-width: 160px;
  }
  .model button {
    display: block;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    font-weight: 600;
    color: var(--ink);
    text-align: left;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .model button:hover {
    color: var(--accent);
  }
  .model small {
    display: block;
    font-size: 12px;
    color: var(--muted);
  }
  .overall {
    font-weight: 700;
  }
  .bar {
    display: inline-block;
    width: 60px;
    height: 4px;
    margin-left: 8px;
    vertical-align: middle;
    background: #edf0f4;
    border-radius: 2px;
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--accent);
  }
  .kit {
    font-family: var(--sans);
  }
  .first-bd {
    border-left: 1px solid var(--line);
  }
  .empty-row td {
    text-align: center;
    color: var(--muted);
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  @media (max-width: 600px) {
    .card-head {
      padding: 16px 16px 0;
    }
    .controls {
      padding: 10px 16px 0;
    }
    .selectors {
      margin-left: 0;
    }
    .track-line,
    .set-title,
    .table-notes {
      padding-left: 16px;
      padding-right: 16px;
    }
  }
</style>
