<script lang="ts">
  // US-475: one portfolio's page. Sections in order: Summary, Holdings,
  // Dividends (left out when there are none), Amortization elections,
  // Recent transactions. Each one shows its own failure; the rest still
  // render. A missing figure shows "—", never 0.
  import PortfolioHoldings from "../../../../../components/widgets/PortfolioHoldings.svelte";
  import PortfolioDividends from "../../../../../components/widgets/PortfolioDividends.svelte";
  import ElectionsPanel from "../../../../../components/widgets/ElectionsPanel.svelte";
  import TransactionHistoryGrid from "../../../../../components/widgets/TransactionHistoryGrid.svelte";
  import { formatAmount } from "$lib/formatUtils";
  import { formatBusinessDate } from "$lib/filters/businessDate";
  import { hasDividends } from "$lib/income";
  import {
    portfolioPositionsHref,
    portfolioTransactionsHref,
  } from "$lib/links";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  $: id = data.portfolio.id;
  $: transactionsHref = portfolioTransactionsHref(id);
  $: positionsHref = portfolioPositionsHref(id, data.today);
  $: marketValue =
    data.summary.marketValue === null
      ? "—"
      : formatAmount(data.summary.marketValue);
  // Why the total is "—": the open holdings the page lists with none.
  $: missing = data.summary.missingMarketValue;
  $: missingText = `${missing} of ${data.summary.holdingCount} holdings ${
    missing === 1 ? "has" : "have"
  } no market value`;
  $: showDividends =
    data.income !== undefined &&
    (data.income.status !== "ok" || hasDividends(data.income.data, id));
</script>

<svelte:head>
  <title>{data.portfolio.name || "Portfolio"} · Portfolios</title>
</svelte:head>

<section class="card summary" aria-label="Summary">
  <div class="summary-main">
    <p class="eyebrow">Portfolio</p>
    <h1 class="name">{data.portfolio.name || "—"}</h1>
    <p class="links">
      <a href={transactionsHref}>All transactions →</a>
      <a href={positionsHref}>Positions →</a>
    </p>
  </div>
  <div class="summary-figure">
    <p class="label">Market value</p>
    <p class="figure" data-testid="summary-market-value">{marketValue}</p>
    {#if missing > 0}
      <p class="missing" data-testid="summary-market-value-missing">
        {missingText}
      </p>
    {/if}
    <p class="as-of">as of {formatBusinessDate(data.today)}</p>
  </div>
</section>

<PortfolioHoldings section={data.holdings} {positionsHref} />

{#if showDividends && data.income}
  <PortfolioDividends section={data.income} portfolioId={id} />
{/if}

<div id="elections" class="elections">
  <ElectionsPanel
    portfolioId={id}
    portfolioName={data.portfolio.name}
    elections={data.elections}
    result={form && "elections" in form ? form.elections : null}
  />
</div>

<TransactionHistoryGrid
  title="Recent transactions"
  portfolioId={id}
  transactions={data.recent.status === "ok" ? data.recent.data : []}
  unavailable={data.recent.status !== "ok"}
>
  <p class="all-link"><a href={transactionsHref}>All transactions →</a></p>
</TransactionHistoryGrid>

<style lang="scss">
  @import "../../../../../styles/variables";

  a {
    color: $tealwhite;
    text-decoration: underline;
  }

  .card {
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 24px 0;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
  }

  .summary {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
  }

  .summary-main {
    min-width: 0;
  }

  .eyebrow {
    font-size: 0.7rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $success;
    margin-bottom: 8px;
  }

  .name {
    font-size: 1.75rem;
    font-weight: 800;
    margin-bottom: 4px;
    overflow-wrap: anywhere;
  }

  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
  }

  .label,
  .as-of,
  .missing {
    font-size: 0.8rem;
    color: $grey;
  }

  .figure {
    font-size: 1.6rem;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .elections {
    margin: 24px 0;
    scroll-margin-top: 16px;
  }

  .all-link {
    margin-top: 12px;
  }

  @media screen and (max-width: 640px) {
    .card,
    .elections {
      margin: 12px 0;
    }
    .card {
      padding: 14px;
    }
  }
</style>
