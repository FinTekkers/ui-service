<script lang="ts">
  // US-523: restyled as a Pro card with "latest first". The page's slot
  // (the "All transactions" link) sits in the card head. Columns in the
  // design's order: Date, Security, Type, Quantity, Price.
  import ProCard from "../pro/ProCard.svelte";
  import type { TransactionData } from "$lib/transactions";
  import { formatQuantity } from "$lib/formatUtils";

  export let transactions: TransactionData[] = [];
  export let portfolioId: string | null = null;
  // US-475: the portfolio page's "Recent transactions". `unavailable`: the
  // search failed, and the grid says so instead of showing an empty list.
  export let title = "Transaction History";
  export let unavailable = false;
</script>

<ProCard {title} count="latest first" headingId="txn-history-title">
  <svelte:fragment slot="link">
    <slot />
  </svelte:fragment>
  {#if unavailable}
    <p class="unavailable" role="alert">{title} could not be loaded.</p>
  {:else if !portfolioId}
    <p class="empty-state">
      Select a portfolio to view its transaction history.
    </p>
  {:else if transactions.length === 0}
    <p class="empty-state">No transactions found for this portfolio.</p>
  {:else}
    <table class="pro-table" aria-label={title}>
      <thead>
        <tr>
          <th>Date</th>
          <th>Security</th>
          <th>Type</th>
          <th class="num">Quantity</th>
          <th class="num">Price</th>
        </tr>
      </thead>
      <tbody>
        {#each transactions as txn}
          <tr>
            <td>{txn.transactionTradeDate || "—"}</td>
            <td>{txn.transactionId || "—"}</td>
            <td>{txn.transactionSide || "—"}</td>
            <td class="num"
              >{txn.transactionQuantity
                ? formatQuantity(txn.transactionQuantity)
                : "—"}</td
            >
            <td class="num"
              >{txn.transactionPrice
                ? Number(txn.transactionPrice).toFixed(4)
                : "—"}</td
            >
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</ProCard>

<style lang="scss">
  .empty-state {
    padding: 4px 16px 20px;
    color: var(--muted);
    font-style: italic;
  }

  .unavailable {
    padding: 4px 16px 20px;
    color: var(--error);
    font-weight: 600;
  }
</style>
