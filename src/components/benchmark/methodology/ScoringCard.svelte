<!-- US-389: how answers are checked and scored, in four blocks. -->
<script lang="ts">
  import { SCORING } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="scoring-title" title="How answers are checked and scored">
  <div class="blocks">
    {#each SCORING as s}
      <div>
        <h3>{s.title}</h3>
        <p>{s.text}</p>
      </div>
    {/each}
  </div>
</MethodCard>

<style>
  .blocks {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px 24px;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  p {
    margin: 0;
    color: var(--muted);
  }
  @media (max-width: 600px) {
    .blocks {
      grid-template-columns: 1fr;
    }
  }
</style>
