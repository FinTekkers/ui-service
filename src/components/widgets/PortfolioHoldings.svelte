<!-- US-475: a portfolio's open positions with quantity, market value and
     P&L, largest market value first, as $lib/server/portfolio-detail sends
     them. Every figure is the ledger's; a missing one shows "—", never 0.
     A failed positions call says so and the rest of the page still shows. -->
<script lang="ts">
  import type { Section } from "$lib/securityExtras";
  import type { HoldingRow } from "$lib/server/portfolio-detail";
  import { formatAmount } from "$lib/formatUtils";

  export let section: Section<{ rows: HoldingRow[]; total: number }>;
  /** The positions page for this portfolio. */
  export let positionsHref: string;

  const quantity = (value: string | null) => {
    if (value === null) return "—";
    const n = Number(value);
    return Number.isFinite(n)
      ? new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 }).format(n)
      : value;
  };
  const amount = (value: string | null) => {
    if (value === null) return "—";
    return Number.isFinite(Number(value)) ? formatAmount(value) : value;
  };
  const signed = (value: string | null) => {
    const shown = amount(value);
    return value !== null && Number(value) > 0 ? `+${shown}` : shown;
  };

  $: data = section.status === "ok" ? section.data : null;
  $: more = data !== null && data.total > data.rows.length;
</script>

<section class="card" aria-labelledby="holdings-title">
  <h2 id="holdings-title" class="card-title">Holdings</h2>
  {#if data === null}
    <p class="unavailable" role="alert">Holdings could not be loaded.</p>
    <p class="sub">The rest of the page still shows.</p>
  {:else if data.rows.length === 0}
    <p class="sub">No open positions.</p>
  {:else}
    <p class="sub">
      {more
        ? `${data.rows.length} largest of ${data.total} open positions, by market value`
        : `${data.total} open position${data.total === 1 ? "" : "s"}`}
    </p>
    <table aria-label="Holdings">
      <thead>
        <tr>
          <th>Security</th>
          <th class="num">Quantity</th>
          <th class="num">Market value</th>
          <th class="num">P&amp;L</th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as row}
          <tr>
            <td class="name">{row.security}</td>
            <td class="num" data-label="Quantity">{quantity(row.quantity)}</td>
            <td class="num" data-label="Market value"
              >{amount(row.marketValue)}</td
            >
            <td
              class="num"
              class:loss={row.profitLoss !== null && Number(row.profitLoss) < 0}
              data-label="P&L">{signed(row.profitLoss)}</td
            >
          </tr>
        {/each}
      </tbody>
    </table>
    {#if more}
      <p class="sub more">
        Showing the {data.rows.length} largest.
        <a href={positionsHref}>See all {data.total} positions →</a>
      </p>
    {/if}
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  .card {
    margin: 24px 40px;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
  }

  .card-title {
    font-size: 1.25rem;
    font-weight: 700;
    margin: 0 0 2px;
  }

  .sub {
    font-size: 0.8rem;
    color: $grey;
    margin-bottom: 12px;
  }

  .more {
    margin: 12px 0 0;
  }

  a {
    color: $tealwhite;
    text-decoration: underline;
  }

  .unavailable {
    color: $error;
    font-weight: 600;
    margin-bottom: 4px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }

  th,
  td {
    padding: 6px 8px;
    border-bottom: 1px solid $border-color;
    text-align: left;
  }

  th {
    color: $grey;
    font-weight: 600;
  }

  .name {
    overflow-wrap: anywhere;
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .loss {
    color: $error;
  }

  // One block per holding on phones: no sideways scroll.
  @media screen and (max-width: 640px) {
    .card {
      margin: 12px;
      padding: 14px;
    }
    thead {
      display: none;
    }
    tr,
    td {
      display: block;
    }
    tr {
      padding: 8px 0;
      border-bottom: 1px solid $border-color;
    }
    td {
      border: none;
      padding: 2px 0;
    }
    td.num {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    td.num::before {
      content: attr(data-label);
      color: $grey;
    }
  }
</style>
