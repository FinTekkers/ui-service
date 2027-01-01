<script lang="ts">
  // US-475: one portfolio's page. US-523 restyles it: a header with the
  // name and two actions, three headline figures, then Holdings, Dividends,
  // Recent transactions and Amortization elections last. Each section shows
  // its own failure; the rest still render. A missing figure shows "—",
  // never 0.
  import PortfolioHoldings from "../../../../../components/widgets/PortfolioHoldings.svelte";
  import PortfolioDividends from "../../../../../components/widgets/PortfolioDividends.svelte";
  import ElectionsPanel from "../../../../../components/widgets/ElectionsPanel.svelte";
  import TransactionHistoryGrid from "../../../../../components/widgets/TransactionHistoryGrid.svelte";
  import ProPageHeader from "../../../../../components/pro/ProPageHeader.svelte";
  import FigureCard from "../../../../../components/pro/FigureCard.svelte";
  import { formatAmount, formatQuantity } from "$lib/formatUtils";
  import { formatBusinessDate } from "$lib/filters/businessDate";
  import { hasDividends, owedTotal } from "$lib/income";
  import {
    portfolioPositionsHref,
    portfolioTransactionsHref,
  } from "$lib/links";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  $: id = data.portfolio.id;
  $: transactionsHref = portfolioTransactionsHref(id);
  $: positionsHref = portfolioPositionsHref(id, data.today);
  $: count = data.summary.holdingCount;
  // US-523: a failed holdings load is unknown, not zero: no "0 open
  // positions" lede and no "0 securities" note.
  $: holdingsFailed = data.holdings.status !== "ok";
  $: lede = holdingsFailed
    ? "Holdings could not be loaded."
    : `${formatQuantity(count)} open position${
        count === 1 ? "" : "s"
      }, valued at the latest prices.`;
  $: marketValue =
    data.summary.marketValue === null
      ? "—"
      : formatAmount(data.summary.marketValue);
  // Why the total is "—": the open holdings the page lists with none.
  $: missing = data.summary.missingMarketValue;
  $: missingText = `${formatQuantity(missing)} of ${formatQuantity(
    data.summary.holdingCount
  )} holdings ${missing === 1 ? "has" : "have"} no market value`;
  $: profitLoss =
    data.summary.profitLoss === null
      ? "—"
      : Number(data.summary.profitLoss) > 0
      ? `+${formatAmount(data.summary.profitLoss)}`
      : formatAmount(data.summary.profitLoss);
  $: profitLossCount = data.summary.profitLossCount;
  $: profitLossNote = holdingsFailed
    ? null
    : `${formatQuantity(profitLossCount)} securit${
        profitLossCount === 1 ? "y" : "ies"
      }`;
  $: owed =
    data.income?.status === "ok"
      ? owedTotal(data.income.data, id)
      : { amount: null, next: null };
  $: owedValue = owed.amount === null ? "—" : formatAmount(owed.amount);
  $: owedNote =
    owed.next === null
      ? null
      : `${owed.next.security} due ${formatBusinessDate(owed.next.date)}`;
  $: showDividends =
    data.income !== undefined &&
    (data.income.status !== "ok" || hasDividends(data.income.data, id));
</script>

<svelte:head>
  <title>{data.portfolio.name || "Portfolio"} · Portfolios</title>
</svelte:head>

<ProPageHeader
  group="Portfolio"
  title={data.portfolio.name || "—"}
  {lede}
  backHref="/data/portfolios"
  backLabel="Portfolios"
>
  <svelte:fragment slot="actions">
    <a class="ft-btn--secondary" href={transactionsHref}>All transactions</a>
    <a class="ft-btn" href={positionsHref}>Positions</a>
  </svelte:fragment>
</ProPageHeader>

<div class="figures">
  <FigureCard
    label="Market value"
    value={marketValue}
    note="as of {formatBusinessDate(data.today)}"
    testid="summary-market-value"
  >
    {#if missing > 0}
      <p class="missing" data-testid="summary-market-value-missing">
        {missingText}
      </p>
    {/if}
  </FigureCard>
  <FigureCard
    label="P&L on open positions"
    value={profitLoss}
    note={profitLossNote}
    testid="summary-profit-loss"
  />
  <FigureCard
    label="Dividends owed"
    value={owedValue}
    note={owedNote}
    testid="summary-dividends-owed"
  />
</div>

<PortfolioHoldings section={data.holdings} {positionsHref} />

{#if showDividends && data.income}
  <PortfolioDividends section={data.income} portfolioId={id} />
{/if}

<TransactionHistoryGrid
  title="Recent transactions"
  portfolioId={id}
  transactions={data.recent.status === "ok" ? data.recent.data : []}
  unavailable={data.recent.status !== "ok"}
>
  <a href={transactionsHref}>All transactions →</a>
</TransactionHistoryGrid>

<div id="elections" class="elections">
  <ElectionsPanel
    portfolioId={id}
    portfolioName={data.portfolio.name}
    elections={data.elections}
    result={form && "elections" in form ? form.elections : null}
  />
</div>

<style lang="scss">
  .figures {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 16px;
    margin: 0 0 24px;
  }

  .missing {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }

  .elections {
    scroll-margin-top: 16px;
  }

  @media screen and (max-width: 640px) {
    .figures {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
