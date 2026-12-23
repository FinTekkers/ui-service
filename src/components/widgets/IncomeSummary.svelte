<!-- US-453: each portfolio's dividend income, owed (PENDING) and settled
     cash, by holding, from $lib/server/income. Every figure is the
     ledger's, as sent: nothing is added up here. A figure that is not
     known shows "—", never 0; a failed income read says so and the
     portfolio list above still renders. -->
<script lang="ts">
  import type { Section } from "$lib/securityExtras";
  import type { OwedPayment, PortfolioIncomeSummary } from "$lib/income";

  export let section: Section<PortfolioIncomeSummary>;
  /** Portfolio names by id, from the page's portfolio list. */
  export let portfolioNames: Record<string, string> = {};

  const shown = (value: string | null) => value ?? "—";

  $: data = section.status === "ok" ? section.data : null;
  $: names = {
    ...Object.fromEntries(
      (data?.rows ?? [])
        .filter((r) => r.portfolioName)
        .map((r) => [r.portfolioId, r.portfolioName as string])
    ),
    ...portfolioNames,
  };

  function nameOf(p: OwedPayment): string {
    return Object.hasOwn(names, p.portfolioId)
      ? names[p.portfolioId]
      : p.portfolioId || "Portfolio not known";
  }
</script>

<section class="income-section" aria-labelledby="income-title">
  <h3 id="income-title" class="card-title">Dividend income and owed cash</h3>
  {#if data === null}
    <p class="unavailable" role="alert">Dividend income unavailable</p>
    <p class="note">
      Dividend income and owed cash could not be loaded from broker-service. The
      other figures are current. Try again later.
    </p>
  {:else}
    <p class="sub">
      Dividend income is its own figure, not part of price P&amp;L. Owed and
      settled show each credit's current status.
    </p>
    {#if data.owedUnavailable || data.settledUnavailable}
      <p class="unavailable" role="alert">
        {data.owedUnavailable && data.settledUnavailable
          ? "Owed and settled cash"
          : data.owedUnavailable
          ? "Owed cash"
          : "Settled cash"} could not be loaded. Those figures show —.
      </p>
    {/if}
    {#if data.rows.length}
      <div class="scroll">
        <table aria-label="Dividend income">
          <thead>
            <tr>
              <th>Portfolio</th>
              <th>Security</th>
              <th class="num">Dividend income</th>
              <th class="num">Owed (PENDING)</th>
              <th class="num">Settled</th>
            </tr>
          </thead>
          <tbody>
            {#each data.rows as r}
              <tr>
                <td class="name">{r.portfolioName ?? r.portfolioId}</td>
                <td class="name">{r.security}</td>
                <td class="num">{shown(r.income)}</td>
                <td class="num">{shown(r.owed)}</td>
                <td class="num">{shown(r.settled)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="empty">No equity or ETF holdings</p>
    {/if}

    <h4 class="table-title">Owed payments</h4>
    {#if data.owedPayments.status !== "ok"}
      <p class="unavailable" role="alert">Owed payments unavailable</p>
    {:else if data.owedPayments.data.payments.length}
      <ul class="payments" aria-label="Owed payments">
        {#each data.owedPayments.data.payments as p}
          <li>
            <span class="name">{nameOf(p)}</span>
            <span class="num">{shown(p.amount)}</span>
            <span class="pay-date"
              >{p.payDate
                ? `Pay date ${p.payDate}`
                : "Pay date not known yet"}</span
            >
          </li>
        {/each}
      </ul>
      {#if data.owedPayments.data.truncated}
        <p class="note">
          The list hit its row limit: some payments may be missing.
        </p>
      {/if}
    {:else}
      <p class="none">No owed dividend payments</p>
    {/if}
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  .income-section {
    margin: 24px 40px;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
  }

  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $grey;
    margin-bottom: 4px;
  }

  .sub,
  .note,
  .none,
  .empty {
    font-size: 0.8rem;
    color: $grey;
  }

  .sub {
    margin-bottom: 12px;
  }

  .unavailable {
    color: $error;
    font-weight: 600;
    margin-bottom: 4px;
  }

  .scroll {
    overflow-x: auto;
  }

  .table-title {
    font-size: 0.8rem;
    font-weight: 700;
    margin: 16px 0 6px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }

  th,
  td {
    padding: 4px 8px 4px 0;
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
  }

  .payments {
    list-style: none;
    margin: 0;
    padding: 0;
    font-size: 0.85rem;
  }

  .payments li {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    padding: 4px 0;
    border-bottom: 1px solid $border-color;
  }

  .pay-date {
    color: $grey;
  }
</style>
