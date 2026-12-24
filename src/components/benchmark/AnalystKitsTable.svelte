<!-- US-462: the Analyst tab's plain vs ledger-models table, from the
     approved design: one row per model and reasoning level with its plain
     score, its ledger-models score and the gap (ledger-models minus plain).
     The gap is a dash unless both runs were scored on the same tasks
     (kitGap); a missing score is a dash too. US-466: one table per test
     set, never pairing runs of different sets. -->
<script lang="ts">
  import {
    analystKitPairs,
    formatGap,
    formatScore,
    reasoningLabel,
    type LeaderboardView,
  } from "$lib/benchmark/leaderboard";

  export let view: LeaderboardView;
  export let reasoning: string;
  export let testSet: string;
  /** The set's heading when the tab shows more than one set, else null. */
  export let setName: string | null = null;

  $: pairs = analystKitPairs(view, reasoning, testSet);
</script>

<div class="kits">
  <div class="table-scroll">
    <table>
      <caption class="visually-hidden"
        >{setName
          ? `Analyst scores by kit, ${setName}`
          : "Analyst scores by kit"}</caption
      >
      <thead>
        <tr>
          <th scope="col" class="l">Model</th>
          <th scope="col" class="l">Reasoning</th>
          <th scope="col">Plain</th>
          <th scope="col">Ledger-models</th>
          <th scope="col">Gap</th>
        </tr>
      </thead>
      <tbody>
        {#each pairs as p}
          <tr>
            <th scope="row" class="l model">{p.model}</th>
            <td class="l">{reasoningLabel(p.reasoning)}</td>
            <td>{formatScore(p.plain)}</td>
            <td>{formatScore(p.ledgerModels)}</td>
            <td class="gap">{formatGap(p.gap)}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="foot">
    Gap = ledger-models score minus plain score, in points. Shown only when both
    runs were scored on the same test set and tasks.
  </p>
</div>

<style>
  .kits {
    border-top: 1px solid var(--line);
    padding-top: 12px;
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    min-width: 520px;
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
  thead th {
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
  .model {
    font-family: var(--sans);
    font-weight: 600;
    color: var(--ink);
    white-space: normal;
    overflow-wrap: anywhere;
    min-width: 160px;
  }
  .gap {
    font-weight: 700;
  }
  .foot {
    margin: 0;
    padding: 12px 24px 0;
    font-size: 13px;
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
    .foot {
      padding-left: 16px;
      padding-right: 16px;
    }
  }
</style>
