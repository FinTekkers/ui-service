<!-- US-460: the chart's events as a table, newest first, so nothing
     depends on hovering. A missing amount reads "—". -->
<script lang="ts">
  import {
    EVENT_NAMES,
    type PriceEvent,
    type PriceEventsFamily,
  } from "$lib/priceEvents";

  export let family: PriceEventsFamily;
  /** Already newest first. */
  export let events: PriceEvent[];

  $: title = family === "coupons" ? "Coupon payments" : "Dividends and splits";
</script>

<div class="events-table-wrapper pro-table-scroll">
  <h3 class="events-title">{title}</h3>
  <table class="events-table text-left" aria-label={title}>
    <thead class="border-b border-slate-400">
      <tr>
        <th class="text-semibold px-1.5 py-2">Date</th>
        <th class="text-semibold px-1.5 py-2">Event</th>
        <th class="text-semibold px-1.5 py-2"
          >{family === "coupons" ? "Amount" : "Amount or ratio"}</th
        >
      </tr>
    </thead>
    <tbody>
      {#each events as e}
        <tr class="border-b border-slate-400">
          <td class="px-1.5 py-2">{e.dateText}</td>
          <td class="px-1.5 py-2">{EVENT_NAMES[e.kind]}</td>
          <td class="px-1.5 py-2 amount">{e.amountText}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style lang="scss">
  .events-table-wrapper {
    width: 100%;
    max-width: 100%;
    overflow-x: auto;
    margin-top: 16px;
  }

  .events-title {
    font-size: 0.9rem;
    font-weight: 700;
    color: var(--ink);
    margin-bottom: 8px;
  }

  .events-table {
    font-size: 0.8rem;
    color: var(--body);

    th,
    td {
      hyphens: auto;
    }

    // The shell leaves this card ~160 px at 390 px wide.
    th {
      overflow-wrap: anywhere;
    }
  }

  // US-521: keep the tight 6px side padding (px-1.5) the 390 px layout
  // needs — _pro.scss's 12px would push this table past its card. The
  // :global prefix outranks .auth-shell .content-area th/td there.
  :global(.auth-shell .content-area) .events-table th,
  :global(.auth-shell .content-area) .events-table td {
    padding-left: 6px;
    padding-right: 6px;
  }

  // Narrow screens: dates and amounts wrap rather than widen the page.
  .amount {
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
</style>
