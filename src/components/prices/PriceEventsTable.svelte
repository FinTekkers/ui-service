<!-- US-460: the chart's events as a table, newest first, so nothing
     depends on hovering. A missing amount reads "—". US-525: the page
     shows it in its own ProCard after the chart card, which owns the
     card, the title and the sideways scroller. -->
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

<table class="pro-table events-table" aria-label={title}>
  <thead>
    <tr>
      <th scope="col">Date</th>
      <th scope="col">Event</th>
      <th scope="col">{family === "coupons" ? "Amount" : "Amount or ratio"}</th>
    </tr>
  </thead>
  <tbody>
    {#each events as e}
      <tr>
        <td>{e.dateText}</td>
        <td>{EVENT_NAMES[e.kind]}</td>
        <td class="amount">{e.amountText}</td>
      </tr>
    {/each}
  </tbody>
</table>

<style lang="scss">
  .amount {
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }

  // Narrow screens: dates and amounts wrap rather than widen the card, so
  // the table fits at 390 px (prices-events.spec.ts pins the fit). The
  // :global prefix outranks .auth-shell .content-area .pro-table td there.
  :global(.auth-shell .content-area) .events-table td {
    white-space: normal;
    overflow-wrap: anywhere;
  }
</style>
