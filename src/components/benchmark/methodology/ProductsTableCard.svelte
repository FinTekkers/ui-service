<!-- US-389: products covered: one practice-set example per product
     type. The table scrolls sideways inside the card on narrow
     screens. US-498: the level column went with the levels. -->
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
        </tr>
      </thead>
      <tbody>
        {#each PRODUCTS as p (p.product)}
          <tr>
            <th scope="row">{p.product}</th>
            <td>{p.example}</td>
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
