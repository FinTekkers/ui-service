<!-- US-524: rebuilt on the shared ProList (/treasuries is gone since
     US-527, so no old copy stays). Default columns: Trade date, Settles,
     Portfolio only with 2+ portfolios listed, Security, Issuer, Side,
     Quantity, and a quiet Delete. The "Show bond details" tick box adds
     Issue date, Maturity, Term, Coupon frequency, Coupon type, Coupon
     rate and Product type. Gone, as the outcome allows: the Portfolio ID
     column with its expand toggle, and the Total row (it added buys,
     sales and cash together). Dates read "21 Dec 2026", Side in sentence
     case ("Deposit"); both sort on their raw values. -->
<script lang="ts" context="module">
  import type { TransactionData } from "$lib/transactions";
  import { formatQuantity } from "$lib/formatUtils";
  import { formatBusinessDate } from "$lib/filters/businessDate";
  import { labelOf } from "$lib/securityFilterTypes";
  import type { ProColumn } from "$lib/pro/rowWindow";

  /** "DEPOSIT" reads "Deposit"; "OPTION_ASSIGNMENT" reads "Option assignment". */
  export function sentenceCase(value: string): string {
    const words = value.toLowerCase().split("_");
    return words
      .map((word, i) =>
        i === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word
      )
      .join(" ");
  }

  function numericOrRaw(value: string): string | number {
    const n = Number(value);
    return value.trim() !== "" && Number.isFinite(n) ? n : value;
  }

  const BOND_COLUMNS: ProColumn<TransactionData>[] = [
    {
      key: "transactionIssueDate",
      label: "Issue date",
      text: (row) => formatBusinessDate(row.transactionIssueDate),
      sortValue: (row) => row.transactionIssueDate,
    },
    {
      key: "transactionMaturityDate",
      label: "Maturity",
      text: (row) => formatBusinessDate(row.transactionMaturityDate),
      sortValue: (row) => row.transactionMaturityDate,
    },
    {
      key: "transactionTenor",
      label: "Term",
      text: (row) => row.transactionTenor,
    },
    {
      key: "transactionCouponFrequency",
      label: "Coupon frequency",
      text: (row) => row.transactionCouponFrequency,
    },
    {
      key: "transactionCouponType",
      label: "Coupon type",
      text: (row) => row.transactionCouponType,
    },
    {
      key: "transactionCouponRate",
      label: "Coupon rate",
      align: "right",
      mono: true,
      text: (row) => row.transactionCouponRate,
      sortValue: (row) => numericOrRaw(row.transactionCouponRate),
    },
    {
      key: "transactionProductType",
      label: "Product type",
      text: (row) =>
        labelOf(row.transactionProductType) ?? row.transactionProductType,
      sortValue: (row) => row.transactionProductType,
    },
  ];

  /**
   * The grid's columns for `rows`: the defaults, a Portfolio column only
   * when 2+ portfolios are listed, and the seven bond columns when the
   * tick box is on. Pure, so tests call it directly.
   */
  export function transactionColumns(
    rows: TransactionData[],
    bondDetails: boolean
  ): ProColumn<TransactionData>[] {
    const names = new Set(rows.map((r) => r.transactionPortfolioName));
    const columns: ProColumn<TransactionData>[] = [
      {
        key: "transactionTradeDate",
        label: "Trade date",
        text: (row) => formatBusinessDate(row.transactionTradeDate),
        sortValue: (row) => row.transactionTradeDate,
      },
      {
        key: "transactionSettlementDate",
        label: "Settles",
        text: (row) => formatBusinessDate(row.transactionSettlementDate),
        sortValue: (row) => row.transactionSettlementDate,
      },
    ];
    if (names.size >= 2) {
      columns.push({
        key: "transactionPortfolioName",
        label: "Portfolio",
        text: (row) => row.transactionPortfolioName,
      });
    }
    columns.push(
      {
        key: "transactionId",
        label: "Security",
        text: (row) => row.transactionId,
      },
      {
        key: "transactionIssuerName",
        label: "Issuer",
        text: (row) => row.transactionIssuerName,
      },
      {
        key: "transactionSide",
        label: "Side",
        text: (row) => sentenceCase(row.transactionSide),
        sortValue: (row) => row.transactionSide,
      },
      {
        key: "transactionQuantity",
        label: "Quantity",
        align: "right",
        mono: true,
        text: (row) => formatQuantity(row.transactionQuantity),
        sortValue: (row) => numericOrRaw(row.transactionQuantity),
      }
    );
    if (bondDetails) columns.push(...BOND_COLUMNS);
    return columns;
  }
</script>

<script lang="ts">
  import ProList from "../pro/ProList.svelte";
  import { createEventDispatcher } from "svelte";

  export let rows: TransactionData[];
  export let showDelete: boolean = true;

  const dispatch = createEventDispatcher();

  // Page state only: unticked again after a reload, as before.
  let bondDetails = false;

  $: columns = transactionColumns(rows, bondDetails);

  function deleteTitle(row: TransactionData): string {
    return `Delete ${row.transactionId}`;
  }

  function handleRequestDelete(e: CustomEvent<unknown>) {
    const row = e.detail as TransactionData;
    dispatch("requestDelete", { id: row.transactionId, uuidHex: row.uuidHex });
  }
</script>

<ProList
  {rows}
  {columns}
  noun={{ one: "transaction", many: "transactions" }}
  label="Transactions"
  {showDelete}
  {deleteTitle}
  on:requestDelete={handleRequestDelete}
>
  <svelte:fragment slot="tools">
    <label class="bond-toggle">
      <input type="checkbox" bind:checked={bondDetails} />
      Show bond details
    </label>
  </svelte:fragment>
</ProList>

<style lang="scss">
  .bond-toggle {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
    color: var(--body);
    cursor: pointer;
    white-space: nowrap;
  }

  .bond-toggle input[type="checkbox"] {
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
  }
</style>
