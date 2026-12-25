<script lang="ts">
  import type { TransactionData } from "$lib/transactions";
  import { formatQuantity } from "$lib/formatUtils";

  export let transactions: TransactionData[] = [];
  export let portfolioId: string | null = null;
  // US-475: the portfolio page's "Recent transactions". `unavailable`: the
  // search failed, and the grid says so instead of showing an empty list.
  export let title = "Transaction History";
  export let unavailable = false;
</script>

<section
  class="txn-container mx-auto shadow px-10 py-7 my-4"
  aria-labelledby="txn-history-title"
>
  <h2 id="txn-history-title" class="text-3xl font-extrabold my-3">{title}</h2>

  {#if unavailable}
    <p class="unavailable" role="alert">{title} could not be loaded.</p>
  {:else if !portfolioId}
    <p class="empty-state">
      Select a portfolio to view its transaction history.
    </p>
  {:else if transactions.length === 0}
    <p class="empty-state">No transactions found for this portfolio.</p>
  {:else}
    <div class="table-wrapper">
      <table class="text-left">
        <thead class="border-b border-slate-400">
          <tr>
            <th class="text-semibold text-lg px-4 py-2">Date</th>
            <th class="text-semibold text-lg px-4 py-2">Security</th>
            <th class="text-semibold text-lg px-4 py-2">Quantity</th>
            <th class="text-semibold text-lg px-4 py-2">Price</th>
            <th class="text-semibold text-lg px-4 py-2">Type</th>
          </tr>
        </thead>
        <tbody>
          {#each transactions as txn}
            <tr class="table-row border-b border-slate-400">
              <td class="table-cell px-4 py-2" data-label="Date"
                >{txn.transactionTradeDate || "—"}</td
              >
              <td class="table-cell px-4 py-2" data-label="Security"
                >{txn.transactionId || "—"}</td
              >
              <td class="table-cell px-4 py-2" data-label="Quantity"
                >{txn.transactionQuantity
                  ? formatQuantity(txn.transactionQuantity)
                  : "—"}</td
              >
              <td class="table-cell px-4 py-2" data-label="Price"
                >{txn.transactionPrice
                  ? Number(txn.transactionPrice).toFixed(4)
                  : "—"}</td
              >
              <td class="table-cell px-4 py-2" data-label="Type"
                >{txn.transactionSide || "—"}</td
              >
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}
  <slot />
</section>

<style lang="scss">
  @import "../../styles/grid-table";

  // No overflow-x here: we let the page-level wrapper own horizontal
  // scrolling so the user sees one global scrollbar instead of one per
  // grid (second-brain#223).
  .table-wrapper {
    width: 100%;
  }

  table {
    width: max-content;
    min-width: 100%;
  }

  th,
  td {
    white-space: nowrap;
    min-width: 120px;
  }

  .empty-state {
    color: rgba(255, 255, 255, 0.6);
    font-style: italic;
    padding: 1rem 0;
  }

  .unavailable {
    color: #c43d5a;
    font-weight: 600;
    padding: 1rem 0;
  }

  // US-475: one block per transaction on phones, so the page never scrolls
  // sideways.
  @media screen and (max-width: 640px) {
    .txn-container {
      padding: 14px;
    }
    .txn-container h2 {
      font-size: 1.5rem;
    }
    table {
      width: 100%;
    }
    thead {
      display: none;
    }
    tr,
    td {
      display: block;
    }
    th,
    td {
      min-width: 0;
    }
    tr {
      padding: 8px 0;
    }
    td.table-cell {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      padding: 2px 0;
    }
    td.table-cell::before {
      content: attr(data-label);
      opacity: 0.6;
    }
  }

  .table-row {
    transition: background-color 0.2s;
    &:hover {
      background-color: rgba(0, 0, 0, 0.05);
    }
  }
</style>
