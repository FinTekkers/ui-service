<!-- US-525: the "Show 100 more" button for the pro data tables' card
     footer. It renders only while rows remain; the window itself is
     US-524's $lib/pro/rowWindow (windowRows/showMore), never a copy. -->
<script lang="ts">
  import { createEventDispatcher } from "svelte";

  export let shown: number;
  export let total: number;

  const dispatch = createEventDispatcher<{ more: void }>();
</script>

{#if shown < total}
  <button
    type="button"
    class="ft-btn--secondary"
    on:click={() => dispatch("more")}>Show 100 more</button
  >
{/if}
