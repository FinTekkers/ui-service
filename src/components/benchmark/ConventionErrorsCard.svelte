<!-- US-386: why the selected model misses on the selected track: the
     grader's convention misses, each with its area and count, in the
     file's order (most common first). `row` is null when the model has no
     result on this track. US-462: on a tab that shows kits the heading
     names the run's kit too. US-466: on a tab with more than one test set
     it names the run's test set as well. -->
<script lang="ts">
  import {
    areaLabel,
    kitLabel,
    reasoningLabel,
    testSetLabel,
    trackLabel,
    type BenchRow,
    type RunKey,
    type Track,
  } from "$lib/benchmark/leaderboard";

  export let track: Track;
  export let selected: RunKey | null;
  export let row: BenchRow | null;
  export let showKit = false;
  export let showTestSet = false;

  $: run = selected
    ? [
        reasoningLabel(selected.reasoning),
        ...(showKit ? [kitLabel(selected.kit)] : []),
        ...(showTestSet ? [`test set ${testSetLabel(selected.testSet)}`] : []),
      ].join(", ")
    : "";
</script>

<section class="card" aria-labelledby="errors-title">
  <div class="card-head">
    <h2 id="errors-title" class="panel-title">
      {#if selected}
        Why {selected.model} ({run}) misses
      {:else}
        Convention errors
      {/if}
    </h2>
    <p class="note">
      {trackLabel(track)} track, as the grader reports it. Most common first.
    </p>
  </div>
  <div class="card-body">
    {#if !selected}
      <p class="quiet">Click a model in the leaderboard.</p>
    {:else if !row}
      <p class="quiet">Not run on this track.</p>
    {:else if !row.conventionErrors.length}
      <p class="quiet">
        The grader reported no convention errors for this model on this track.
      </p>
    {:else}
      <div class="err-head" aria-hidden="true">
        <span>Convention error</span><span>Area</span><span>Count</span>
      </div>
      <ul class="err-list">
        {#each row.conventionErrors as e}
          <li>
            <span class="err-text">{e.label}</span>
            <span class="err-area">{areaLabel(e.area)}</span>
            <span class="err-count">{e.count}</span>
          </li>
        {/each}
      </ul>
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
  .card-body {
    padding: 14px 24px 20px;
  }
  .quiet {
    margin: 6px 0;
    color: var(--muted);
  }
  .err-head {
    display: flex;
    gap: 14px;
    font-size: 12px;
    color: var(--muted);
    padding-bottom: 4px;
    border-bottom: 1px solid var(--line);
  }
  .err-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .err-list li {
    display: flex;
    align-items: baseline;
    gap: 2px 14px;
    padding: 9px 0;
    border-bottom: 1px solid #eef1f5;
  }
  .err-list li:last-child {
    border-bottom: 0;
  }
  .err-head span:first-child,
  .err-text {
    flex: 1;
    min-width: 0;
  }
  .err-text {
    font-family: var(--mono);
    font-size: 13px;
    overflow-wrap: anywhere;
  }
  .err-head span:nth-child(2),
  .err-area {
    min-width: 96px;
  }
  .err-area {
    font-size: 13px;
    color: var(--muted);
  }
  .err-head span:last-child,
  .err-count {
    min-width: 32px;
    text-align: right;
  }
  .err-count {
    font-family: var(--mono);
    font-weight: 700;
  }
  @media (max-width: 600px) {
    .card-head {
      padding: 16px 16px 0;
    }
    .card-body {
      padding: 12px 16px 16px;
    }
    .err-head {
      display: none;
    }
    .err-list li {
      flex-wrap: wrap;
    }
    .err-text {
      flex-basis: 100%;
    }
  }
</style>
