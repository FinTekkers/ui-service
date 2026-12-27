<!-- US-389: areas, by track. US-498: the levels table went with the
     difficulty levels; the area intro sentence is all that is left.
     (Kept at this path: the shell needed to rename it was unavailable.) -->
<script lang="ts">
  import { AREAS_INTRO } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="areas-title" title="Areas, by track">
  <p>{AREAS_INTRO}</p>
</MethodCard>

<style>
  p {
    margin: 0;
  }
</style>
