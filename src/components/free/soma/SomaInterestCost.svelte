<!-- US-509: the interest cost: a year's interest on all Treasury bills,
     notes and bonds, the last 20 years and the next 30, with the real
     GDP growth needed for it to be no bigger a share of the economy.
     The server load streams it from the latest data, whatever Business
     date is picked: `interest` is null while it loads. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_GDP_KEY,
    SOMA_GDP_SUB,
    SOMA_GDP_TITLE,
    SOMA_INTEREST_MAIN_KEY,
    SOMA_INTEREST_MAIN_SUB,
    SOMA_INTEREST_MAIN_TITLE,
    gdpNeededSpec,
    treasuryInterestSpec,
  } from "$lib/free/charts";
  import {
    SOMA_INTEREST_ASSUMPTIONS,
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
  $: gdpKey = view?.gdp ? SOMA_GDP_KEY : SOMA_GDP_KEY.slice(0, 1);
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

  /** The data dates as one line, so no markup whitespace lands before a ";". */
  $: datesLine = view
    ? [
        `Debt face and average rate for ${monthLabel(view.dates.face)}`,
        `par yields for ${weekLabel(view.dates.curve)}`,
        ...(view.inflation
          ? [`expected inflation for ${weekLabel(view.inflation.date)}`]
          : []),
        ...(view.gdp ? [`real GDP for ${quarterLabel(view.gdp.date)}`] : []),
      ].join("; ") + "."
    : "";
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
    <div class="chart-block">
      <h3 class="chart-title">{SOMA_INTEREST_MAIN_TITLE}</h3>
      <p class="chart-sub">{SOMA_INTEREST_MAIN_SUB}</p>
      <ul class="legend" data-testid="interest-key">
        {#each SOMA_INTEREST_MAIN_KEY as entry}
          <li>
            <span
              class="key-line {entry.dash}"
              style="--key-color: {entry.color}"
            />{entry.name}
          </li>
        {/each}
      </ul>
      <PlotlyChart {spec} {label} testid="interest-plot" />
    </div>
    {#if view.needed && gdpSpec}
      <div class="chart-block">
        <h3 class="chart-title">{SOMA_GDP_TITLE}</h3>
        <p class="chart-sub">{SOMA_GDP_SUB}</p>
        <ul class="legend" data-testid="gdp-key">
          {#each gdpKey as entry}
            <li>
              <span
                class="key-line {entry.dash}"
                style="--key-color: {entry.color}"
              />{entry.name}
            </li>
          {/each}
        </ul>
        <PlotlyChart spec={gdpSpec} label={gdpLabel} testid="gdp-plot" />
      </div>
    {/if}
    <div class="chart-block">
      <h3 id="interest-assumptions-title" class="chart-title">Assumptions</h3>
      <ul class="assumptions" aria-labelledby="interest-assumptions-title">
        {#each SOMA_INTEREST_ASSUMPTIONS as assumption}
          <li>{assumption}</li>
        {/each}
      </ul>
    </div>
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
    <p class="caption">{datesLine}</p>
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
  .chart-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .chart-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
  }
  .chart-sub {
    margin: 0;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }
  .legend {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    font-size: 14px;
  }
  .legend li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .key-line {
    width: 18px;
    flex: none;
  }
  .key-line.solid {
    height: 3px;
    border-radius: 2px;
    background: var(--key-color);
  }
  .key-line.dash {
    height: 0;
    border-top: 2px dashed var(--key-color);
  }
  .key-line.dot {
    height: 0;
    border-top: 2px dotted var(--key-color);
  }
  .assumptions {
    margin: 0;
    padding-left: 20px;
    list-style: disc;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .assumptions li + li {
    margin-top: 4px;
  }
</style>
