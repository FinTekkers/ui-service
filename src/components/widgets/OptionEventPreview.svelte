<script context="module" lang="ts">
  /** One built leg, as $lib/server/optionEvents' previewRows returns it. */
  export type PreviewRow = {
    role: "PARENT" | "STOCK" | "CASH";
    transactionType: string;
    positionEffect: "OPEN" | "CLOSE" | null;
    security: string;
    quantity: string;
    price: string;
    cashAmount: string;
  };
</script>

<script lang="ts">
  // US-473's option event preview, shared with US-474's expired options
  // review row: the parent, then each child ledger-models built, shown as
  // sent. Display only: it sends nothing.
  export let rows: PreviewRow[];

  const cell = (value: string) => value || "—";

  function typeOf(row: PreviewRow): string {
    if (row.role === "STOCK") return `Stock ${row.transactionType}`;
    if (row.role === "CASH") return `Cash ${row.transactionType}`;
    return row.positionEffect
      ? `${row.transactionType} ${row.positionEffect}`
      : row.transactionType;
  }
</script>

<div class="table-scroll">
  <table class="preview">
    <caption>Preview (dry run)</caption>
    <thead>
      <tr>
        <th scope="col">Leg</th>
        <th scope="col">Type</th>
        <th scope="col">Security</th>
        <th scope="col">Qty</th>
        <th scope="col">Price</th>
        <th scope="col">Cash</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as row, i (i)}
        <tr>
          <td data-label="Leg">
            {row.role === "PARENT" ? "Parent" : "Child"}
          </td>
          <td data-label="Type">{typeOf(row)}</td>
          <td data-label="Security">{cell(row.security)}</td>
          <td data-label="Qty">
            {row.role === "CASH" ? "—" : cell(row.quantity)}
          </td>
          <td data-label="Price">
            {row.role === "CASH" ? "—" : cell(row.price)}
          </td>
          <td data-label="Cash">{cell(row.cashAmount)}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>
<p class="preview-note">
  {rows.length > 1 ? "children: ledger-models builder" : "no children"} · dry run,
  nothing booked
</p>

<style lang="scss">
  @import "../../styles/variables";

  .table-scroll {
    overflow-x: auto;
    max-width: 100%;
  }

  .preview {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;

    caption {
      text-align: left;
      color: $ltgrey;
      margin-bottom: 0.35rem;
    }

    th,
    td {
      padding: 6px 10px;
      border-bottom: 1px solid $border-color;
      text-align: left;
      white-space: nowrap;
    }

    th {
      color: $ltgrey;
      font-weight: 600;
    }
  }

  .preview-note {
    font-size: 0.8rem;
    color: $ltgrey;
    margin-top: 0.35rem;
  }

  @media (max-width: $breakingpoint_mobile) {
    // Each row becomes label/value pairs, so nothing runs off the page.
    .preview {
      thead {
        display: none;
      }

      tr,
      td {
        display: block;
      }

      tr {
        border-bottom: 1px solid $border-color;
        padding: 4px 0;
      }

      td {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        border: none;
        padding: 2px 0;
        white-space: normal;
        overflow-wrap: anywhere;

        &::before {
          content: attr(data-label);
          color: $ltgrey;
        }
      }
    }
  }
</style>
