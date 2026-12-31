<!-- US-460: the "Show events" checkbox and a legend naming the letters on
     /data/prices' chart. Only the letters present are named. -->
<script lang="ts">
  import { EVENT_NAMES, type PriceEventKind } from "$lib/priceEvents";

  export let kinds: PriceEventKind[];
  export let showEvents: boolean;

  const ORDER: PriceEventKind[] = ["D", "S", "C"];
  $: shown = ORDER.filter((k) => kinds.includes(k));
</script>

<div class="events-controls">
  <label class="show-events">
    <input type="checkbox" bind:checked={showEvents} />
    Show events
  </label>
  <ul class="events-legend" aria-label="Chart markers">
    {#each shown as kind}
      <li>
        <span class="mark" class:split={kind === "S"} aria-hidden="true"
          >{kind}</span
        >
        {EVENT_NAMES[kind]}
      </li>
    {/each}
  </ul>
</div>

<style lang="scss">
  .events-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 8px;
    font-size: 0.8rem;
    color: var(--muted);
  }

  .show-events {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--body);
    cursor: pointer;

    input {
      margin: 0;
      accent-color: var(--accent);
    }
  }

  .events-legend {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  }

  .mark {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 16px;
    border: 1.5px solid var(--gain);
    border-radius: 50%;
    color: var(--gain);
    font-size: 0.6rem;
    font-weight: 700;
    line-height: 1;

    &.split {
      border-color: var(--ink);
      color: var(--ink);
    }
  }
</style>
