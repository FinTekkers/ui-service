<!-- US-389: products covered: one practice-set example per product type,
     with its level. The table scrolls sideways inside the card on narrow
     screens. -->
<script lang="ts">
  import { PRODUCTS, PRODUCTS_INTRO } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="products-title" title="Products covered">
  <p>{PRODUCTS_INTRO}</p>
  <div class="table-scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Product</th>
          <th scope="col">Example task</th>
          <th scope="col">Level</th>
        </tr>
      </thead>
      <tbody>
        {#each PRODUCTS as p (p.product)}
          <tr>
            <th scope="row">{p.product}</th>
            <td>{p.example}</td>
            <td class="level">{p.level}</td>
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
  .level {
    white-space: nowrap;
  }
</style>
