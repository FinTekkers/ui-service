<!-- US-396: the Price / Total return toggle on /free/btc-vs-spy,
     /free/tech-vs-sp500 and /free/sigma-moves. Bound to the page's one
     `basis`: every series, title and legend on the page reads it, so they
     switch together. Both bases are already in the page data, so a click
     never loads anything. Not kept in the URL: a reload opens on price. -->
<script lang="ts">
  import { BASIS_NOTE, PRICE_BASES, type PriceBasis } from "$lib/free/basis";

  export let basis: PriceBasis;
</script>

<div class="basis" data-testid="basis-toggle">
  <div class="row">
    <span class="eyebrow" aria-hidden="true">Show</span>
    <div class="group" role="group" aria-label="Show">
      {#each PRICE_BASES as b (b.id)}
        <button
          type="button"
          class="toggle"
          aria-pressed={b.id === basis}
          on:click={() => (basis = b.id)}>{b.label}</button
        >
      {/each}
    </div>
  </div>
  <p class="note">{BASIS_NOTE}</p>
</div>

<style>
  .basis {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
  }
  .eyebrow {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 56px;
    padding: 8px 14px;
    border: 0;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 14px;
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
  .basis .note {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
</style>
