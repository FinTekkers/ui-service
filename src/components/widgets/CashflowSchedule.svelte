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
  <section
    class="cashflows pro-card pro-card--pad"
    aria-labelledby="cashflows-title"
  >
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

  // US-524: the shell is the shared .pro-card--pad; the table sits in
  // it with no second border. No capped height either — the page is the
  // only thing that scrolls up and down, so a long schedule extends the
  // page instead of scrolling in its own box. Sideways scroll stays.
  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }

  .as-of {
    font-family: monospace;
    font-size: 0.75rem;
    color: var(--muted);
    margin: 0 0 12px;
    overflow-wrap: anywhere;
  }

  .table-scroll {
    overflow-x: auto;

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }

  th {
    text-align: left;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--muted);
    background-color: #ffffff;
    border-bottom: 1px solid var(--line);
    padding: 6px 8px;
  }

  td {
    color: var(--body);
    border-bottom: 1px solid var(--line);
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
    color: var(--muted);
  }

  .unavailable {
    border: 1px dashed var(--line);
    border-radius: 3px;
    padding: 14px 16px;
    color: var(--muted);
    font-size: 0.85rem;

    strong {
      color: var(--ink);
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
    th,
    td {
      padding: 6px 5px;
    }
  }
</style>
