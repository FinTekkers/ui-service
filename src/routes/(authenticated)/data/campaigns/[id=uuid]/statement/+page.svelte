<script lang="ts">
  // US-428: the approved canvas's campaign statement: loaded, empty (no
  // flows) and broker-error states. Every value shows as the load returns
  // it; nothing is summed, sorted or filtered here.
  export let data: import("./$types").PageData;
</script>

<div class="statement-page">
  <p class="eyebrow">Campaign statement</p>
  <h1>Campaign {data.campaign.tradeName}</h1>
  <p class="lede">
    Every flow booked for this campaign, from the first gift to the payout. The
    totals are this portfolio's positions for the campaign.
  </p>

  <div class="card">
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
      <div class="table-wrap">
        <table>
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
              {#each data.totals as total}
                <tr>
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
      </div>
    {/if}
  </div>
</div>

<style lang="scss">
  // Tokens from src/lib/styles/ft-theme.css and the approved US-428 canvas,
  // on the canvas's light page, as /preview/positions-pnl does (US-392).
  .statement-page {
    margin: 1rem;
    padding: 1.5rem;
    border-radius: 6px;
    background: #f5f6f8;
    color: #0d1b2a;
    font-size: 15px;
    line-height: 1.5;
  }

  .eyebrow {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 12px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #1d4ed8;
    margin: 0 0 6px;
  }

  h1 {
    font-size: 26px;
    line-height: 1.25;
    font-weight: 700;
    margin: 0 0 8px;
    overflow-wrap: anywhere;
  }

  .lede {
    color: #4a5565;
    margin: 0 0 18px;
    max-width: 70ch;
  }

  .card {
    background: #fff;
    border: 1px solid #dde1e7;
    border-radius: 4px;
    padding: 16px;
  }

  .as-of {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 12px;
    color: #4a5565;
    margin: 0 0 12px;
    overflow-wrap: anywhere;
  }

  .finding {
    border-left: 3px solid #dde1e7;
    padding: 10px 14px;
    background: #fff;

    p {
      margin: 0 0 4px;
      overflow-wrap: anywhere;
    }

    &.error {
      border-left-color: #b42318;
    }

    &.warning {
      border-left-color: #e8c46a;
      background: #fff8e6;
      color: #6b4a00;
      margin-bottom: 12px;
    }

    .muted {
      color: #4a5565;
      font-size: 14px;
    }
  }

  .table-wrap {
    overflow-x: auto;
  }

  table {
    border-collapse: collapse;
    width: 100%;
    font-size: 14px;
  }

  th {
    text-align: left;
    font-weight: 600;
    color: #4a5565;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    border-bottom: 1px solid #dde1e7;
    padding: 8px 10px;
    white-space: nowrap;
  }

  td {
    border-bottom: 1px solid #dde1e7;
    padding: 8px 10px;
    vertical-align: top;
    overflow-wrap: anywhere;
  }

  .num {
    text-align: right;
  }

  .figure {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    white-space: nowrap;
  }

  .role {
    font-size: 13px;
    color: #4a5565;
  }

  tfoot td {
    border-bottom: none;
    font-weight: 600;
  }

  tfoot tr:first-child td {
    border-top: 2px solid #0d1b2a;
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

  @media (max-width: 520px) {
    .statement-page {
      margin: 0.5rem;
      padding: 18px 14px;
    }

    h1 {
      font-size: 22px;
    }

    th,
    td {
      padding: 7px 6px;
    }
  }
</style>
