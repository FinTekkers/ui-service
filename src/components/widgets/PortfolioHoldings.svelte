<!-- US-475: a portfolio's open positions with quantity, market value and
     P&L, largest market value first, as $lib/server/portfolio-detail sends
     them. Every figure is the ledger's; a missing one shows "—", never 0.
     A failed positions call says so and the rest of the page still shows.
     US-523: restyled as a Pro card; when fewer rows show than there are,
     the count says "20 of N open positions". -->
<script lang="ts">
  import ProCard from "../pro/ProCard.svelte";
  import type { Section } from "$lib/securityExtras";
  import type { HoldingRow } from "$lib/server/portfolio-detail";
  import { formatAmount, formatQuantity } from "$lib/formatUtils";

  export let section: Section<{ rows: HoldingRow[]; total: number }>;
  /** The positions page for this portfolio. */
  export let positionsHref: string;

  const quantity = (value: string | null) => {
    if (value === null) return "—";
    return formatQuantity(value);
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
  $: count =
    data === null
      ? null
      : more
      ? `${formatQuantity(data.rows.length)} of ${formatQuantity(
          data.total
        )} open positions`
      : `${formatQuantity(data.total)} open position${
          data.total === 1 ? "" : "s"
        }`;
</script>

<ProCard title="Holdings" {count} headingId="holdings-title" showFooter={more}>
  {#if data === null}
    <p class="unavailable" role="alert">Holdings could not be loaded.</p>
    <p class="sub">The rest of the page still shows.</p>
  {:else if data.rows.length === 0}
    <p class="sub">No open positions.</p>
  {:else}
    <table class="pro-table" aria-label="Holdings">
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
            <td>{row.security}</td>
            <td class="num">{quantity(row.quantity)}</td>
            <td class="num">{amount(row.marketValue)}</td>
            <td class="num">
              {#if row.profitLoss !== null && Number(row.profitLoss) > 0}
                <span class="gain">{signed(row.profitLoss)}</span>
              {:else if row.profitLoss !== null && Number(row.profitLoss) < 0}
                <span class="loss">{signed(row.profitLoss)}</span>
              {:else}
                {signed(row.profitLoss)}
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <svelte:fragment slot="footer">
    {#if data}
      <a class="see-all" href={positionsHref}
        >See all {formatQuantity(data.total)} positions →</a
      >
    {/if}
  </svelte:fragment>
</ProCard>

<style lang="scss">
  .unavailable {
    padding: 4px 16px 0;
    color: var(--error);
    font-weight: 600;
  }

  .sub {
    padding: 4px 16px 20px;
    font-size: 14px;
    color: var(--muted);
  }

  p.unavailable + .sub {
    padding-top: 0;
  }

  .see-all {
    color: var(--accent);
    font-weight: 600;
    text-decoration: none;

    &:hover {
      text-decoration: underline;
    }
  }
</style>
