<!-- US-394: /treasuries2's Agency MBS tie-out card: SOMA's mortgage-backed
     holdings (agency MBS and CMBS, one line) against H.4.1's MBS line for the
     picked H.4.1 week, and their difference. The figures come from the server
     (src/lib/server/soma-mbs.ts); a line that is not loaded shows "—", with
     the reason and no difference. Choosing a date reloads for ?week=. -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { weekLabel } from "$lib/free/soma";
  import {
    MBS_TIEOUT_LABELS,
    MBS_TIEOUT_TOLERANCE_B,
    type MbsTieOutView,
  } from "$lib/somaMbs";

  /** The H.4.1 week (ISO, a Wednesday), and the latest date to pick. */
  export let week: string;
  export let today: string;
  export let tieOut: Promise<MbsTieOutView>;

  const tolerance = `$${MBS_TIEOUT_TOLERANCE_B}B`;

  function onChange(event: Event): void {
    const value = (event.currentTarget as HTMLInputElement).value;
    if (!value) return;
    const url = new URL($page.url);
    url.searchParams.set("week", value);
    goto(`${url.pathname}${url.search}`, { keepFocus: true, noScroll: true });
  }
</script>

<section class="tieout-card" aria-labelledby="mbs-tieout-title">
  <h2 id="mbs-tieout-title">Agency MBS tie-out</h2>
  <div class="tieout-head">
    <p class="as-of">
      Week ending Wednesday {weekLabel(week)} · $ billions, par
    </p>
    <label class="week-picker">
      <span>Week</span>
      <input type="date" value={week} max={today} on:change={onChange} />
    </label>
  </div>

  {#await tieOut}
    <div class="skeletons" aria-busy="true">
      <span class="visually-hidden">Loading the MBS tie-out…</span>
      {#each [92, 78, 88] as width}
        <div class="skeleton" style="width: {width}%" />
      {/each}
    </div>
  {:then view}
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th scope="col">Line</th><th scope="col" class="num">$B</th></tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">
              {MBS_TIEOUT_LABELS.soma}
              <span class="src">{MBS_TIEOUT_LABELS.somaSource}</span>
            </th>
            <td class="num figure" data-line="soma">{view.soma ?? "—"}</td>
          </tr>
          <tr>
            <th scope="row">
              {MBS_TIEOUT_LABELS.h41}
              <span class="src">{MBS_TIEOUT_LABELS.h41Source}</span>
            </th>
            <td class="num figure" data-line="h41">{view.h41 ?? "—"}</td>
          </tr>
          <tr class="diff">
            <th scope="row">
              {MBS_TIEOUT_LABELS.difference}
              {#if view.withinTolerance !== null}
                <span class="status" class:ok={view.withinTolerance}>
                  {view.withinTolerance ? "within" : "over"}
                  {tolerance}
                </span>
              {/if}
            </th>
            <td class="num figure" data-line="difference"
              >{view.difference ?? "—"}</td
            >
          </tr>
        </tbody>
      </table>
    </div>
    {#if view.finding}
      <p class="finding">{view.finding}</p>
    {/if}
    {#if view.error}
      <div class="error-box" role="status">
        <strong>No tie-out for this week</strong>
        {view.error}
      </div>
    {/if}
  {/await}
</section>

<style>
  .tieout-card {
    background-color: #2a2a2a;
    border-radius: 8px;
    padding: 1.5rem;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.3);
    width: 100%;
    box-sizing: border-box;
    margin-top: 2rem;
  }
  h2 {
    font-size: 1.5rem;
    margin-bottom: 1rem;
    color: #fff;
    border-bottom: 2px solid #4a9eff;
    padding-bottom: 0.5rem;
  }
  .tieout-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    margin-bottom: 1rem;
  }
  .as-of {
    margin: 0;
    font-size: 0.875rem;
    color: #b0b0b0;
  }
  .week-picker {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 0.875rem;
    font-weight: 600;
  }
  .week-picker input {
    min-height: 40px;
    box-sizing: border-box;
    padding: 0 12px;
    border: 1px solid #555;
    border-radius: 8px;
    background: #1a1a1a;
    color: #fff;
    color-scheme: dark;
  }
  .table-wrap {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
  }
  th,
  td {
    padding: 10px 8px;
    border-bottom: 1px solid #444;
    text-align: left;
    vertical-align: top;
    overflow-wrap: anywhere;
  }
  thead th {
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: #b0b0b0;
    font-weight: 600;
  }
  tbody th {
    font-weight: 400;
  }
  .num {
    text-align: right;
    white-space: nowrap;
  }
  .figure {
    font-variant-numeric: tabular-nums;
  }
  .src {
    display: block;
    font-size: 0.8rem;
    color: #b0b0b0;
  }
  .diff th,
  .diff td {
    font-weight: 700;
    border-bottom: none;
  }
  .status {
    display: inline-block;
    margin-top: 6px;
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 0.8rem;
    font-weight: 600;
    background: rgba(255, 107, 107, 0.15);
    color: #ff8a8a;
  }
  .status.ok {
    background: rgba(111, 214, 160, 0.15);
    color: #6fd6a0;
  }
  .finding,
  .error-box {
    margin: 1rem 0 0;
    padding: 10px 14px;
    border-left: 4px solid #ff6b6b;
    background: rgba(255, 107, 107, 0.1);
    font-size: 0.9rem;
  }
  .error-box strong {
    display: block;
  }
  .skeleton {
    height: 14px;
    margin: 10px 0;
    border-radius: 4px;
    background: #3a3a3a;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
</style>
