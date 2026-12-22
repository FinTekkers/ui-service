<script lang="ts">
  import { goto } from "$app/navigation";
  import {
    sortData,
    getSortIndicator,
    handleSortClick,
    type SortDirection,
  } from "$lib/sortUtils";
  import { createEventDispatcher } from "svelte";

  type SecurityData = {
    identifier: string;
    identifierType: string;
    settlementCurrency: string;
    cusip: string; // deprecated alias kept for compatibility
    uuidHex?: string;
    uuidStr?: string;
    issueDate: string;
    maturityDate: string;
    outstandingAmount?: string;
    issuerName: string;
    assetClass: string;
    // M5 / #260: numeric proto enum value (ProductTypeProto). Kept
    // optional for legacy rows. Prefer the productType name field
    // below for display.
    productTypeEnum?: number;
    productType: string;
    productClass: string;
    tenor?: string;
    couponRate?: string;
    couponType?: string;
    couponFrequency?: string;
    faceValue?: string;
    datedDate?: string;
    asOf: string;
  };

  // M5 / #260: SECURITY_TYPE_LABELS retired — the productType column
  // now renders the proto enum NAME string directly (e.g. TBILL,
  // TREASURY_NOTE, TIPS). Friendly labels live in PRODUCT_TYPE_LABELS
  // (sourced from hierarchy.json's `label` field) but aren't applied
  // to the grid because the grid is a power-user view that benefits
  // from showing the canonical name.

  export let rows: Array<SecurityData>;

  const dispatch = createEventDispatcher();

  // Sort state
  let sortField: keyof SecurityData | null = null;
  let sortDirection: SortDirection = "asc";

  // US-417: the same generic columns for every product type. Type-specific
  // fields (maturity, coupon, outstanding …) live on /data/securities/<uuid>.
  const columns: Array<{ label: string; key: keyof SecurityData }> = [
    { label: "Identifier", key: "identifier" },
    { label: "Issuer Name", key: "issuerName" },
    { label: "Asset Class", key: "assetClass" },
    { label: "Product Type", key: "productType" },
    { label: "Product Class", key: "productClass" },
    { label: "Issue Date", key: "issueDate" },
    { label: "As Of", key: "asOf" },
  ];

  $: sortedRows = sortData(rows, sortField, sortDirection);

  function handleHeaderClick(fieldKey: keyof SecurityData) {
    const newSort = handleSortClick(sortField, fieldKey, sortDirection);
    sortField = newSort.sortField;
    sortDirection = newSort.sortDirection;
  }

  function getSortIndicatorForColumn(fieldKey: keyof SecurityData): string {
    return getSortIndicator(sortField, fieldKey, sortDirection);
  }

  // A missing value ("" or undefined) renders "-", never a default.
  function formatCellValue(row: SecurityData, key: keyof SecurityData): string {
    const value = row[key];
    return value != null && value !== "" ? String(value) : "-";
  }

  function detailHref(row: SecurityData): string | undefined {
    return row.uuidStr ? `/data/securities/${row.uuidStr}` : undefined;
  }

  // US-417: a click anywhere on the row opens its page. Selecting text in
  // a cell doesn't navigate; the Identifier link handles keyboard and
  // middle-click, and Delete stops propagation.
  function openRow(row: SecurityData) {
    const href = detailHref(row);
    if (!href || window.getSelection()?.toString()) return;
    goto(href);
  }

  function handleDeleteClick(row: SecurityData) {
    dispatch("requestDelete", {
      identifier: row.identifier || row.cusip,
      cusip: row.identifier || row.cusip,
      uuidHex: row.uuidHex,
      issuerName: row.issuerName,
    });
  }
</script>

<div class="portfolio_container mx-auto shadow px-10 py-7">
  <h2 class="text-3xl font-extrabold my-3">Security</h2>
  <div class="table-wrapper">
    <table class="text-left">
      <thead class="border-b border-slate-400">
        <tr>
          <th class="text-semibold text-lg px-4 py-2 action-col">Actions</th>
          {#each columns as column}
            <th
              class="text-semibold text-lg px-4 py-2 sortable-header"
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
          <!-- The Identifier link is the keyboard path to the same page. -->
          <tr
            class="table-row border-b border-slate-400"
            on:click={() => openRow(row)}
          >
            <td class="table-cell px-4 py-2 action-col">
              <button
                class="delete-btn"
                title="Delete {row.identifier || row.cusip}"
                on:click|stopPropagation={() => handleDeleteClick(row)}
              >
                Delete
              </button>
            </td>
            {#each columns as column}
              <td class="table-cell px-4 py-2">
                {#if column.key === "identifier" && detailHref(row)}
                  <a
                    class="row-link"
                    href={detailHref(row)}
                    on:click|stopPropagation
                    >{formatCellValue(row, column.key)}</a
                  >
                {:else}
                  {formatCellValue(row, column.key)}
                {/if}
              </td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
</div>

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

  .row-link {
    color: inherit;
    text-decoration: underline;
  }

  .action-col {
    min-width: 70px !important;
    width: 70px;
  }

  thead .action-col {
    background-color: #0c3a46;
  }

  .delete-btn {
    background-color: #c43d5a;
    border: none;
    color: white;
    font-size: 0.8rem;
    font-weight: 700;
    padding: 4px 8px;
    border-radius: 4px;
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.15s;

    &:hover {
      background-color: #a33049;
    }
  }
</style>
