<script lang="ts">
  // US-523: one card, one row per portfolio: the name (which opens the
  // portfolio), then Positions, Transactions, Elections and a quiet Delete.
  // The ID and As Of columns are gone. The name sort and the requestDelete
  // event stay as they were.
  import ProCard from "../pro/ProCard.svelte";
  import { formatQuantity } from "$lib/formatUtils";
  import {
    sortData,
    getSortIndicator,
    handleSortClick,
    type SortDirection,
  } from "$lib/sortUtils";
  import { createEventDispatcher } from "svelte";
  import {
    portfolioDetailHref,
    portfolioPositionsHref,
    portfolioTransactionsHref,
  } from "$lib/links";

  type PortfolioData = {
    portfolioName: string;
    portfolioId: string;
    portfolioAsOf: string;
    uuidHex?: string;
  };

  export let rows: Array<PortfolioData>;

  const dispatch = createEventDispatcher();

  let sortField: keyof PortfolioData | null = null;
  let sortDirection: SortDirection = "asc";

  $: sortedRows = sortData(rows, sortField, sortDirection);

  function handleHeaderClick(fieldKey: keyof PortfolioData) {
    const newSort = handleSortClick(sortField, fieldKey, sortDirection);
    sortField = newSort.sortField;
    sortDirection = newSort.sortDirection;
  }

  function getSortIndicatorForColumn(fieldKey: keyof PortfolioData): string {
    return getSortIndicator(sortField, fieldKey, sortDirection);
  }

  function getElectionsUrl(portfolioId: string): string {
    // US-475: the elections panel lives on the portfolio's own page.
    return `${portfolioDetailHref(portfolioId)}#elections`;
  }

  function handleDeleteClick(row: PortfolioData) {
    dispatch("requestDelete", {
      name: row.portfolioName,
      uuidHex: row.uuidHex,
    });
  }
</script>

<ProCard
  title="Portfolios"
  count="{formatQuantity(rows.length)} portfolio{rows.length === 1 ? '' : 's'}"
  headingId="portfolios-title"
>
  {#if rows.length === 0}
    <p class="empty">No portfolios yet.</p>
  {:else}
    <table class="pro-table" aria-label="Portfolios">
      <thead>
        <tr>
          <th
            class="sortable-header"
            role="button"
            tabindex="0"
            aria-sort={sortField === "portfolioName"
              ? sortDirection === "asc"
                ? "ascending"
                : "descending"
              : "none"}
            on:click={() => handleHeaderClick("portfolioName")}
            on:keydown={(e) =>
              e.key === "Enter" && handleHeaderClick("portfolioName")}
          >
            Portfolio
            {getSortIndicatorForColumn("portfolioName")}
          </th>
          <th>Positions</th>
          <th>Transactions</th>
          <th>Elections</th>
          <th scope="col"><span class="sr-only">Delete</span></th>
        </tr>
      </thead>
      <tbody>
        {#each sortedRows as row}
          <tr>
            <td>
              <a class="row-link" href={portfolioDetailHref(row.portfolioId)}>
                {row.portfolioName}
              </a>
            </td>
            <td>
              <a
                class="row-link"
                href={portfolioPositionsHref(row.portfolioId)}
                title="View positions for {row.portfolioName}">Positions</a
              >
            </td>
            <td>
              <a
                class="row-link"
                href={portfolioTransactionsHref(row.portfolioId)}
                title="View transactions for {row.portfolioName}"
                >Transactions</a
              >
            </td>
            <td>
              <a
                class="row-link"
                href={getElectionsUrl(row.portfolioId)}
                title="View amortisation elections for {row.portfolioName}"
                >Elections</a
              >
            </td>
            <td>
              <button
                class="delete-btn ft-btn--quiet"
                title="Delete {row.portfolioName}"
                on:click|stopPropagation={() => handleDeleteClick(row)}
                >Delete</button
              >
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
</ProCard>

<style lang="scss">
  .empty {
    padding: 4px 16px 20px;
    color: var(--muted);
    font-style: italic;
  }

  .sortable-header {
    cursor: pointer;
    user-select: none;
  }

  .row-link {
    color: var(--accent);
    text-decoration: none;
    font-weight: 600;

    &:hover {
      text-decoration: underline;
    }
  }

  // US-521: the quiet look comes from .ft-btn--quiet (ft-form.css); the
  // handler and the requestDelete event are unchanged.
  .delete-btn {
    white-space: nowrap;
  }
</style>
