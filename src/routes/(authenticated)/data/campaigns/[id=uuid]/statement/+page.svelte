<script lang="ts">
  // US-428: the approved canvas's campaign statement: loaded, empty (no
  // flows) and broker-error states. Every value shows as the load returns
  // it; nothing is summed, sorted or filtered here.
  import ProCard from "../../../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../../../components/pro/ProPageHeader.svelte";

  export let data: import("./$types").PageData;
</script>

<ProPageHeader
  group="Holdings"
  title="Campaign {data.campaign.tradeName}"
  lede="Every flow booked for this campaign, from the first gift to the payout. The totals are this portfolio's positions for the campaign."
/>

<ProCard title="Flows" headingId="campaign-statement-title">
  <p class="as-of">
    Portfolio {data.campaign.portfolioId} · strategy {data.campaign
      .strategy}{#if !data.error}&nbsp;· as of {data.asOf}{/if}
  </p>

  {#if data.error}
    <div class="finding error" role="alert">
      <p><strong>The statement could not be loaded.</strong></p>
      <p class="muted">{data.error}. Reload the page to try again.</p>
    </div>
  {:else if data.rows.length === 0}
    <div class="finding">
      <p><strong>No flows booked for this campaign yet.</strong></p>
      <p class="muted">
        Gifts, sweeps, income, fees, margin and the payout will be listed here
        once they are booked.
      </p>
    </div>
  {:else}
    {#if data.truncated}
      <div class="finding warning" role="status">
        <p>
          Showing the first {data.rows.length} flows. This campaign may have more.
        </p>
      </div>
    {/if}
    <table class="pro-table">
      <caption class="sr-only"
        >Flows for campaign {data.campaign.tradeName}</caption
      >
      <thead>
        <tr>
          <th scope="col">Date</th>
          <th scope="col">Flow</th>
          <th scope="col">Strategy role</th>
          <th scope="col" class="num">Amount</th>
        </tr>
      </thead>
      <tbody>
        {#each data.rows as row}
          <tr>
            <td class="figure">{row.date}</td>
            <td>{row.type}</td>
            <td class="role">{row.role}</td>
            <td class="num figure">{row.amount}</td>
          </tr>
        {/each}
      </tbody>
      {#if data.totals.length > 0}
        <tfoot>
          {#each data.totals as total, i}
            <tr class:first-total={i === 0}>
              <td colspan="3"
                >Total · {#if total.strategy}{total.strategy} ·
                {/if}{total.label}</td
              >
              <td class="num figure">{total.directedQuantity}</td>
            </tr>
          {/each}
        </tfoot>
      {/if}
    </table>
  {/if}
</ProCard>

<style lang="scss">
  // US-526: the header and card are shared now; only the as-of line, the
  // finding blocks and the statement table's extras keep local rules.
  .as-of {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
    margin: 0;
    padding: 0 16px 12px;
    overflow-wrap: anywhere;
  }

  .finding {
    border-left: 3px solid var(--line);
    padding: 10px 14px;
    margin: 0 16px 16px;
    background: #ffffff;

    p {
      margin: 0 0 4px;
      overflow-wrap: anywhere;
    }

    &.error {
      border-left-color: var(--error);
    }

    &.warning {
      border-left-color: #e8c46a;
      background: #fff8e6;
      color: #6b4a00;
      margin-bottom: 12px;
    }

    .muted {
      color: var(--muted);
      font-size: 14px;
    }
  }

  .figure {
    font-family: var(--mono);
    white-space: nowrap;
  }

  .role {
    font-size: 13px;
    color: var(--muted);
  }

  tfoot td {
    border-bottom: none;
    font-weight: 600;
  }

  // The line above the first Total row. An explicit class, not
  // tfoot tr:first-child: Svelte gives no scoping class to each-block
  // rows for positional selectors, so that rule never matches.
  .first-total td {
    border-top: 2px solid var(--ink);
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
</style>
