<!-- US-389: the two tracks, closed-book and analyst, and what comparing
     them shows, then (US-462) the Analyst track's two kits. Copy from
     $lib/benchmark/methodology. -->
<script lang="ts">
  import {
    KITS_COMPARED,
    KIT_BLOCKS,
    TRACKS,
    TRACKS_COMPARED,
  } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="tracks-title" title="Tracks">
  <div class="blocks">
    {#each TRACKS as t}
      <div class="block">
        <h3>{t.title}</h3>
        <p>{t.text}</p>
      </div>
    {/each}
  </div>
  <p class="compare">{TRACKS_COMPARED}</p>
  <h3 class="kits-title">Kits</h3>
  <div class="blocks">
    {#each KIT_BLOCKS as k (k.id)}
      <div class="block">
        <h4>{k.title}</h4>
        <p>{k.text}</p>
      </div>
    {/each}
  </div>
  <p class="compare">{KITS_COMPARED}</p>
</MethodCard>

<style>
  .blocks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }
  .block {
    padding: 14px 16px;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: #f8f9fb;
  }
  h3,
  h4 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  .kits-title {
    margin: 20px 0 10px;
    font-size: 16px;
  }
  p {
    margin: 0;
  }
  .block p {
    color: var(--muted);
  }
  .compare {
    margin-top: 16px;
  }
  @media (max-width: 600px) {
    .blocks {
      grid-template-columns: 1fr;
    }
  }
</style>
