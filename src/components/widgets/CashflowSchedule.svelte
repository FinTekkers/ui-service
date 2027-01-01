<script lang="ts">
  import type { CashflowSchedule } from "$lib/valuation";

  // US-419: the security page's Cashflows card, one component for every
  // product. Amounts show exactly as valuation returned them; a missing one
  // shows "—", never 0. Unavailable is a muted note, not an error.
  export let schedule: CashflowSchedule;

  const UNAVAILABLE_REASONS = {
    "none-returned": "valuation returned no cashflows for this security.",
    "not-computed":
      "valuation does not compute cashflows for this security type.",
  };

  $: price =
    schedule.state === "rows" || schedule.state === "unavailable"
      ? schedule.price
      : undefined;
</script>

{#if schedule.state !== "not-applicable"}
  <section class="cashflows" aria-labelledby="cashflows-title">
    <h2 id="cashflows-title" class="card-title">Cashflows</h2>
    {#if price}
      <p class="as-of">
        Valued at stored price {price.value} · price as of {price.date}
      </p>
    {/if}

    {#if schedule.state === "rows"}
      <!-- Focusable so keyboard users can scroll a long schedule. -->
      <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
      <div
        class="table-scroll"
        tabindex="0"
        role="region"
        aria-label="Cashflow schedule"
      >
        <table aria-labelledby="cashflows-title">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col" class="num">Coupon / interest</th>
              <th scope="col" class="num">Principal</th>
            </tr>
          </thead>
          <tbody>
            {#each schedule.rows as row}
              <tr>
                <td class="date">{row.date}</td>
                <td class="num" class:none={!row.coupon}>{row.coupon ?? "—"}</td
                >
                <td class="num" class:none={!row.principal}
                  >{row.principal ?? "—"}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if schedule.state === "no-price"}
      <div class="unavailable" role="status">
        <strong>Cashflows unavailable: no price</strong>
      </div>
    {:else if schedule.state === "unavailable"}
      <div class="unavailable" role="status">
        <strong>Cashflows unavailable:</strong>
        {UNAVAILABLE_REASONS[schedule.reason]}
      </div>
    {:else if schedule.state === "error"}
      <div class="error-banner" role="alert">
        <strong>Cashflows could not be loaded:</strong>
        {schedule.message}
      </div>
    {/if}
  </section>
{/if}

<style lang="scss">
  @import "../../styles/variables";

  .cashflows {
    margin: 0 0 24px;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    // US-524: the shared card shell (12px, like .pro-card).
    border-radius: 12px;
  }

  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $grey;
    margin-bottom: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid $border-color;
  }

  .as-of {
    font-family: monospace;
    font-size: 0.75rem;
    color: $grey;
    margin: 0 0 12px;
    overflow-wrap: anywhere;
  }

  // US-524: no capped height — the page is the only thing that scrolls
  // up and down, so a long schedule extends the page instead of scrolling
  // in its own box. Sideways scroll stays in the card.
  .table-scroll {
    overflow-x: auto;
    border: 1px solid $border-color;
    border-radius: 3px;

    &:focus-visible {
      outline: 2px solid $success;
      outline-offset: 2px;
    }
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }

  th {
    position: sticky;
    top: 0;
    text-align: left;
    font-size: 0.75rem;
    font-weight: 600;
    color: $grey;
    background-color: $bgc-color;
    border-bottom: 1px solid $border-color;
    padding: 6px 8px;
  }

  td {
    color: $white;
    border-bottom: 1px solid $border-color;
    padding: 6px 8px;
  }

  tr:last-child td {
    border-bottom: none;
  }

  .num {
    text-align: right;
    font-family: monospace;
    white-space: nowrap;
  }

  .date {
    font-family: monospace;
    white-space: nowrap;
  }

  .none {
    color: $grey;
  }

  .unavailable {
    border: 1px dashed $border-color;
    border-radius: 3px;
    padding: 14px 16px;
    color: $grey;
    font-size: 0.85rem;

    strong {
      color: $white;
      font-weight: 600;
    }
  }

  .error-banner {
    background-color: var(--error-bg);
    color: var(--error);
    padding: 10px 16px;
    border-radius: 3px;
    font-size: 0.85rem;
    overflow-wrap: anywhere;
  }

  @media (max-width: $breakingpoint_mobile) {
    .cashflows {
      margin: 0 0 24px;
      padding: 14px;
    }

    th,
    td {
      padding: 6px 5px;
    }
  }
</style>
