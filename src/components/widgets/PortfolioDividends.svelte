<!-- US-475: one portfolio's dividends, one sentence each ("SPY: $1,628.89
     owed, due 29 Jan 2027"), then each holding's dividend income to date
     as loadIncome returns it. Nothing is added up here. The page leaves
     this card out when the portfolio has no dividends; a failed income
     call says so instead. -->
<script lang="ts">
  import type { Section } from "$lib/securityExtras";
  import { formatAmount } from "$lib/formatUtils";
  import {
    dividendLines,
    dividendParts,
    type PortfolioIncomeSummary,
  } from "$lib/income";

  export let section: Section<PortfolioIncomeSummary>;
  export let portfolioId: string;

  const shown = (value: string | null) =>
    value === null
      ? "—"
      : Number.isFinite(Number(value))
      ? formatAmount(value)
      : value;

  $: data = section.status === "ok" ? section.data : null;
  $: lines = data ? dividendLines(data, portfolioId) : [];
  $: rows = data ? data.rows.filter((r) => r.portfolioId === portfolioId) : [];
</script>

<section class="card" aria-labelledby="dividends-title">
  <h2 id="dividends-title" class="card-title">Dividends</h2>
  {#if data === null}
    <p class="unavailable" role="alert">Dividends could not be loaded.</p>
    <p class="sub">The rest of the page still shows.</p>
  {:else}
    <p class="sub">{lines.length} dividend{lines.length === 1 ? "" : "s"}</p>
    {#if lines.length}
      <ul class="lines" aria-label="Dividends">
        {#each lines as line}
          {@const parts = dividendParts(line)}
          <li>
            {parts.security}:
            <span class="amount">{parts.amount}</span>{parts.tail}
          </li>
        {/each}
      </ul>
    {/if}
    {#if data.owedPayments.status !== "ok"}
      <p class="unavailable" role="alert">Owed payments could not be loaded.</p>
    {:else if data.owedPayments.data.truncated}
      <p class="sub">
        The list hit its row limit: some payments may be missing.
      </p>
    {/if}
    {#if data.settledUnavailable}
      <p class="unavailable" role="alert">
        Paid dividends could not be loaded.
      </p>
    {/if}

    {#if rows.length}
      <h3 class="table-title">Dividend income to date</h3>
      <table aria-label="Dividend income to date">
        <thead>
          <tr>
            <th>Holding</th>
            <th class="num">Income to date</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r}
            <tr>
              <td class="name">{r.security}</td>
              <td class="num">{shown(r.income)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  .card {
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 24px 0;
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

  .unavailable {
    color: $error;
    font-weight: 600;
    margin-bottom: 4px;
  }

  .lines {
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .lines li {
    padding: 6px 0;
    border-bottom: 1px solid $border-color;
    overflow-wrap: anywhere;
  }

  // The sentence wraps between words; the amount itself never breaks.
  .amount {
    white-space: nowrap;
    overflow-wrap: normal;
    font-variant-numeric: tabular-nums;
  }

  .table-title {
    font-size: 0.8rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: $grey;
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

  @media screen and (max-width: 640px) {
    .card {
      margin: 12px 0;
      padding: 14px;
    }
  }
</style>
