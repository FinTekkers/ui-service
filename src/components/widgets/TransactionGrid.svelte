<script lang="ts">
  import type { TransactionData } from "$lib/transactions";
  import { formatQuantity } from "$lib/formatUtils";
  import {
    sortData,
    getSortIndicator,
    handleSortClick,
    type SortDirection,
  } from "$lib/sortUtils";
  import { createEventDispatcher } from "svelte";

  export let rows: TransactionData[];
  export let titleOverride: string | undefined = undefined;
  export let showDelete: boolean = true;

  const dispatch = createEventDispatcher();

  function handleDeleteClick(row: TransactionData) {
    dispatch("requestDelete", { id: row.transactionId, uuidHex: row.uuidHex });
  }

  // Sort state - using universal sort utilities
  let sortField: keyof TransactionData | null = null;
  let sortDirection: SortDirection = "asc";

  // M6 #263 bug 4: track which Portfolio ID cells the user has clicked to
  // expand to the full UUID. Keyed by row.transactionPortfolioId so two rows
  // for the same portfolio expand together (and the toggle survives a sort).
  let expandedPortfolioIds = new Set<string>();
  function togglePortfolioId(id: string) {
    if (!id) return;
    const next = new Set(expandedPortfolioIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    expandedPortfolioIds = next;
  }
  function compactUuid(id: string): string {
    if (!id) return "";
    return id.length > 8 ? `${id.slice(0, 8)}…` : id;
  }

  // Column definitions with their corresponding TransactionData keys
  const columns: Array<{ label: string; key: keyof TransactionData }> = [
    { label: "ID", key: "transactionId" },
    { label: "Portfolio", key: "transactionPortfolioName" },
    { label: "Portfolio ID", key: "transactionPortfolioId" },
    { label: "Issuer Name", key: "transactionIssuerName" },
    { label: "Issue Date", key: "transactionIssueDate" },
    { label: "Maturity Date", key: "transactionMaturityDate" },
    { label: "Term", key: "transactionTenor" },
    { label: "Coupon Frequency", key: "transactionCouponFrequency" },
    { label: "Coupon Type", key: "transactionCouponType" },
    { label: "Coupon Rate", key: "transactionCouponRate" },
    { label: "Product Type", key: "transactionProductType" },
    { label: "Side", key: "transactionSide" },
    { label: "Quantity", key: "transactionQuantity" },
    { label: "Trade Date", key: "transactionTradeDate" },
    { label: "Settlement Date", key: "transactionSettlementDate" },
  ];

  // Sorted rows (reactive) - using universal sort utility
  $: sortedRows = sortData(rows, sortField, sortDirection);

  // Calculate total directed quantity
  $: totalQuantity = rows.reduce((sum, row) => {
    return sum + parseFloat(row.transactionQuantity || "0");
  }, 0);

  function handleHeaderClick(fieldKey: keyof TransactionData) {
    const newSort = handleSortClick(sortField, fieldKey, sortDirection);
    sortField = newSort.sortField;
    sortDirection = newSort.sortDirection;
  }

  function getSortIndicatorForColumn(fieldKey: keyof TransactionData): string {
    return getSortIndicator(sortField, fieldKey, sortDirection);
  }
</script>

<div class="portfolio_container mx-auto shadow px-10 py-7">
  <h2 class="text-3xl font-extrabold my-3">
    {titleOverride ?? "Transactions"}
  </h2>
  <div class="table-wrapper ft-table-scroll">
    <table class="text-left">
      <thead class="border-b border-slate-400">
        <tr>
          {#if showDelete}<th class="text-semibold px-4 py-2 action-col"
              >Actions</th
            >{/if}
          {#each columns as column}
            <th
              class="text-semibold px-4 py-2 sortable-header"
              class:num={column.key === "transactionQuantity" ||
                column.key === "transactionCouponRate"}
              role="button"
              tabindex="0"
              on:click={() => handleHeaderClick(column.key)}
              on:keydown={(e) =>
                e.key === "Enter" && handleHeaderClick(column.key)}
            >
              {column.label}
              {getSortIndicatorForColumn(column.key)}
            </th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each sortedRows as row}
          <tr class="table-row border-b border-slate-400">
            {#if showDelete}<td class="table-cell px-4 py-2 action-col">
                <button
                  class="delete-btn ft-btn--quiet"
                  title="Delete {row.transactionId}"
                  on:click|stopPropagation={() => handleDeleteClick(row)}
                  >Delete</button
                >
              </td>{/if}
            {#each columns as column}
              <td
                class="table-cell px-4 py-2"
                class:num={column.key === "transactionQuantity" ||
                  column.key === "transactionCouponRate"}
              >
                {#if column.key === "transactionQuantity"}
                  {formatQuantity(row[column.key])}
                {:else if column.key === "transactionPortfolioId"}
                  {#if row.transactionPortfolioId}
                    <button
                      type="button"
                      class="portfolio-id-toggle"
                      title={expandedPortfolioIds.has(
                        row.transactionPortfolioId
                      )
                        ? "Click to collapse"
                        : row.transactionPortfolioId}
                      on:click|stopPropagation={() =>
                        togglePortfolioId(row.transactionPortfolioId)}
                      >{expandedPortfolioIds.has(row.transactionPortfolioId)
                        ? row.transactionPortfolioId
                        : compactUuid(row.transactionPortfolioId)}</button
                    >
                  {/if}
                {:else}
                  {row[column.key]}
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
      <tfoot>
        <tr class="summary-row border-t-2 border-slate-600">
          {#if showDelete}<td class="table-cell px-4 py-2 action-col">&nbsp;</td
            >{/if}
          {#each columns as column}
            <td
              class="table-cell px-4 py-2 font-bold"
              class:num={column.key === "transactionQuantity" ||
                column.key === "transactionCouponRate"}
            >
              {#if column.key === "transactionId"}
                Total
              {:else if column.key === "transactionQuantity"}
                {formatQuantity(totalQuantity)}
              {:else}
                &nbsp;
              {/if}
            </td>
          {/each}
        </tr>
      </tfoot>
    </table>
  </div>
</div>

<style lang="scss">
  @import "../../styles/grid-table";

  // US-521: .ft-table-scroll (src/styles/_pro.scss) owns sideways scroll
  // inside this card; the page never scrolls sideways.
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

  .sortable-header {
    cursor: pointer;
    user-select: none;
    transition: background-color 0.2s;

    &:hover {
      background-color: rgba(0, 0, 0, 0.05);
    }

    &:focus {
      outline: 2px solid #3b82f6;
      outline-offset: -2px;
    }
  }

  .summary-row {
    background-color: rgba(0, 0, 0, 0.05);
  }

  .action-col {
    min-width: 70px !important;
    width: 70px;
  }

  .portfolio-id-toggle {
    background: none;
    border: none;
    padding: 0;
    color: #2563eb;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.85rem;
    cursor: pointer;
    text-decoration: underline dotted;

    &:hover {
      color: #1d4ed8;
    }
    &:focus {
      outline: 2px solid #3b82f6;
      outline-offset: 2px;
    }
  }

  // US-521: the quiet look comes from .ft-btn--quiet (ft-form.css); the
  // handler and the requestDelete event are unchanged.
  .delete-btn {
    white-space: nowrap;
  }
</style>
