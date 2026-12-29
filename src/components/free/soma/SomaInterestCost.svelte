<!-- US-509: the interest cost: a year's interest on all Treasury bills,
     notes and bonds, the last 20 years and the next 30, with the real
     GDP growth needed for it to be no bigger a share of the economy.
     The server load streams it from the latest data, whatever Business
     date is picked: `interest` is null while it loads. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import { gdpNeededSpec, treasuryInterestSpec } from "$lib/free/charts";
  import {
    SOMA_INTEREST_REGION,
    TREASURY_INTEREST_NOTES,
    monthLabel,
    weekLabel,
    type InterestCostView,
    type Section,
  } from "$lib/free/soma";

  export let interest: Section<InterestCostView> | null;

  $: view = interest && interest.ok ? interest.data : null;
  $: spec = view ? treasuryInterestSpec(view) : null;
  $: gdpSpec = view && view.needed ? gdpNeededSpec(view) : null;
  $: label =
    view != null
      ? `A year's interest on Treasury bills, notes and bonds, last 20 years and next 30: ` +
        `${trillions(view.nowDollars)} now, ${trillions(
          view.in10YearsDollars
        )} in 10 years`
      : "";
  $: gdpLabel =
    view != null && view.needed != null
      ? "The average yearly real GDP growth needed to each year, 1 to 30" +
        (view.gdp != null
          ? `, against ${view.gdp.pct.toFixed(1)}% over the last four quarters`
          : "")
      : "";

  /** Dollars a year in $ trillions, e.g. "$1.07 trillion". */
  function trillions(dollars: number): string {
    return `$${(dollars / 1e12).toFixed(2)} trillion`;
  }

  /** "2026-07-01" → "Q3 2026". */
  function quarterLabel(iso: string): string {
    const [year, month] = iso.split("-").map(Number);
    return `Q${Math.floor((month - 1) / 3) + 1} ${year}`;
  }

  /** The real GDP growth needed over `years` years, in %. */
  function neededAt(years: number): number | null {
    return view?.needed?.find((p) => p.years === years)?.pct ?? null;
  }
</script>

<section aria-labelledby="interest-title" class="interest">
  <h2 id="interest-title" class="panel-title">{SOMA_INTEREST_REGION}</h2>
  {#if !interest}
    <p class="status">Loading the interest cost…</p>
  {:else if !interest.ok}
    <p class="status">{interest.message}</p>
  {:else if view && spec}
    <div class="headline-grid">
      <div class="headline">
        <span class="figure">{trillions(view.nowDollars)}</span>
        <p>a year's interest now, {monthLabel(view.dates.face)}</p>
      </div>
      <div class="headline">
        <span class="figure">{trillions(view.in10YearsDollars)}</span>
        <p>a year's interest in 10 years</p>
      </div>
      {#if view.needed}
        {#each [5, 10, 30] as years}
          {@const pct = neededAt(years)}
          {#if pct !== null}
            <div class="headline">
              <span class="figure">{pct.toFixed(1)}%</span>
              <p>
                real GDP growth needed a year over the next {years} years
              </p>
            </div>
          {/if}
        {/each}
      {/if}
      {#if view.gdp}
        <div class="headline">
          <span class="figure">{view.gdp.pct.toFixed(1)}%</span>
          <p>real GDP growth over the last four quarters</p>
        </div>
      {/if}
    </div>
    <PlotlyChart {spec} {label} testid="interest-plot" />
    {#if view.needed && gdpSpec}
      <PlotlyChart spec={gdpSpec} label={gdpLabel} testid="gdp-plot" />
    {/if}
    {#each view.missing as line}
      <p class="missing">{line}</p>
    {/each}
    {#if view.inflation}
      <p class="caption">
        Expected inflation is {view.inflation.pct.toFixed(2)}% a year ({`FRED T10YIE, ${weekLabel(
          view.inflation.date
        )}`}); it is taken off because interest is in ordinary dollars.
      </p>
    {/if}
    <p class="caption">{TREASURY_INTEREST_NOTES.budget}</p>
    <p class="caption">{TREASURY_INTEREST_NOTES.rate}</p>
    <p class="caption">{TREASURY_INTEREST_NOTES.leftOut}</p>
    <p class="caption">
      Debt face and average rate for {monthLabel(view.dates.face)}; par yields
      for {weekLabel(view.dates.curve)}
      {#if view.inflation}; expected inflation for {weekLabel(
          view.inflation.date
        )}{/if}
      {#if view.gdp}; real GDP for {quarterLabel(view.gdp.date)}{/if}.
    </p>
  {/if}
</section>

<style>
  .interest {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .status,
  .caption,
  .missing {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .status {
    font-family: var(--mono);
    overflow-wrap: anywhere;
  }
  .headline-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 16px;
  }
  .headline {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .figure {
    font-family: var(--mono);
    font-size: 24px;
    font-weight: 500;
    color: var(--accent);
    overflow-wrap: anywhere;
  }
  .headline p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
  }
</style>
