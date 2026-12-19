<!-- US-389: areas and levels, by track: one row per level. The table
     scrolls sideways inside the card on narrow screens. -->
<script lang="ts">
  import { LEVELS_INTRO, METHOD_LEVELS } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="levels-title" title="Areas and levels, by track">
  <p>{LEVELS_INTRO}</p>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Level</th>
          <th scope="col">What it tests</th>
          <th scope="col">Closed-book</th>
          <th scope="col">Analyst</th>
        </tr>
      </thead>
      <tbody>
        {#each METHOD_LEVELS as l (l.level)}
          <tr>
            <th scope="row">{l.level}</th>
            <td>{l.tests}</td>
            <td>{l.closedBook}</td>
            <td>{l.analyst}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</MethodCard>

<style>
  p {
    margin: 0;
  }
</style>
