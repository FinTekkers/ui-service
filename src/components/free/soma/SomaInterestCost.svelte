<!-- US-509: the interest cost: a year's interest on all Treasury bills,
     notes and bonds, the last 20 years and the next 30, with the real
     GDP growth needed for it to be no bigger a share of the economy.
     The server load streams it from the latest data, whatever Business
     date is picked: `interest` is null while it loads. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_GDP_SUB,
    SOMA_GDP_TITLE,
    SOMA_INTEREST_MAIN_SUB,
    SOMA_INTEREST_MAIN_TITLE,
    gdpKey,
    gdpNeededSpec,
    interestMainKey,
    newMoneyKey,
    newMoneySpec,
    treasuryInterestSpec,
  } from "$lib/free/charts";
  import {
    NEW_MONEY_TABLE_MONTHS,
    SOMA_INTEREST_ASSUMPTIONS,
    SOMA_INTEREST_REGION,
    SOMA_NEW_MONEY_SUB,
    SOMA_NEW_MONEY_TITLE,
    TREASURY_INTEREST_NOTES,
    hasNewMoneyM2,
    monthLabel,
    newMoneyAssumptions,
    newMoneyTableLead,
    shortMonthLabel,
    somaTrillions,
    weekLabel,
    type InterestCostView,
    type Section,
  } from "$lib/free/soma";

  export let interest: Section<InterestCostView> | null;

  $: view = interest && interest.ok ? interest.data : null;
  $: spec = view ? treasuryInterestSpec(view) : null;
  $: gdpSpec = view && view.needed ? gdpNeededSpec(view) : null;
  $: mainKey = view ? interestMainKey(view) : [];
  $: gdpKeyEntries = view ? gdpKey(view) : [];
  $: showMoney = view !== null && view.paths.some((p) => p.newMoney);
  $: moneySpec = view && showMoney ? newMoneySpec(view) : null;
  // US-517: the chart's own test, so the table line never mentions
  // M2 when the chart has no right axis.
  $: moneyWithM2 = hasNewMoneyM2(view);
  $: moneyKeyEntries = view ? newMoneyKey(view) : [];
  $: moneyAssumptions =
    showMoney && view?.gdp && view?.inflation
      ? newMoneyAssumptions(view.gdp.pct, view.inflation.pct)
      : [];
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

  /** The M2 caption, with its 12-month growth when that month was read. */
  $: m2Caption =
    view?.m2 && view.dates.m2
      ? `M2 was ${somaTrillions(String(view.m2.dollars))} in ${monthLabel(
          view.dates.m2
        )}` +
        (view.m2.growth12mPct === null
          ? "."
          : `, up ${view.m2.growth12mPct.toFixed(1)}% over the last 12 months.`)
      : null;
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
        <p>a year's interest in 10 years, at 3% a year debt growth</p>
      </div>
      {#if view.needed}
        {#each [5, 10, 30] as years}
          {@const pct = neededAt(years)}
          {#if pct !== null}
            <div class="headline">
              <span class="figure">{pct.toFixed(1)}%</span>
              <p>
                real GDP growth needed a year over the next {years} years, at 3%
                a year debt growth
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
      <h3 class="chart-title">At September 2036, by debt path</h3>
      <table data-testid="debt-paths-table" class="paths">
        <thead>
          <tr>
            <th scope="col">Source</th>
            <th scope="col">Debt growth a year</th>
            <th scope="col">A year's interest</th>
            <th scope="col">Real GDP growth needed a year</th>
          </tr>
        </thead>
        <tbody>
          {#each view.paths as path}
            <tr>
              <th scope="row">
                {#if path.url}
                  <a href={path.url} target="_blank" rel="noopener"
                    >{path.name}</a
                  >
                {:else}
                  {path.name}
                {/if}
                {#if path.published}
                  <span class="pub">{shortMonthLabel(path.published)}</span>
                {/if}
              </th>
              <td>
                {path.at ? `${path.at.debtGrowthPct.toFixed(1)}%` : "—"}
              </td>
              <td
                >{path.at
                  ? trillions(path.at.dollars)
                  : "—"}{#if path.at?.m2Pct != null}<span class="pub"
                    >{path.at.m2Pct.toFixed(1)}% of M2</span
                  >{/if}</td
              >
              <td>
                {path.at?.neededPct != null
                  ? `${path.at.neededPct.toFixed(1)}%`
                  : "—"}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <div class="chart-block">
      <h3 class="chart-title">{SOMA_INTEREST_MAIN_TITLE}</h3>
      <p class="chart-sub">{SOMA_INTEREST_MAIN_SUB}</p>
      <ul class="legend" data-testid="interest-key">
        {#each mainKey as entry}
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
          {#each gdpKeyEntries as entry}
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
    {#if showMoney && moneySpec}
      <div class="chart-block">
        <h3 class="chart-title">{SOMA_NEW_MONEY_TITLE}</h3>
        <p class="chart-sub">{SOMA_NEW_MONEY_SUB}</p>
        <ul class="legend" data-testid="new-money-key">
          {#each moneyKeyEntries as entry}
            <li>
              <span
                class="key-line {entry.dash}"
                style="--key-color: {entry.color}"
              />{entry.name}
            </li>
          {/each}
        </ul>
        <PlotlyChart
          spec={moneySpec}
          label="{SOMA_NEW_MONEY_TITLE}: {SOMA_NEW_MONEY_SUB}"
          testid="new-money-plot"
        />
        <!-- US-517: outside the scroll box, so it wraps at 375 px. -->
        <p class="chart-sub" data-testid="new-money-table-lead">
          {newMoneyTableLead(moneyWithM2)}
        </p>
        <div class="table-scroll" style="overflow-x:auto">
          <!-- The nowrap keeps "$0.00 trillion" on one line: on a
               narrow screen the box scrolls instead of crushing words. -->
          <table
            data-testid="new-money-table"
            class="paths money"
            style="min-width:820px"
          >
            <thead>
              <tr>
                <th scope="col">Source</th>
                {#each NEW_MONEY_TABLE_MONTHS as month}
                  <th scope="col">{shortMonthLabel(month)}</th>
                {/each}
              </tr>
            </thead>
            <tbody>
              {#each view.paths as path}
                <tr>
                  <th scope="row">{path.name}</th>
                  {#each path.newMoneyAt ?? NEW_MONEY_TABLE_MONTHS.map(() => null) as cell}
                    <td
                      >{cell
                        ? trillions(cell.dollars)
                        : "–"}{#if cell?.m2Pct != null}<span class="pub"
                          >{cell.m2Pct.toFixed(1)}% of M2</span
                        >{/if}</td
                    >
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}
    <div class="chart-block">
      <h3 id="interest-assumptions-title" class="chart-title">Assumptions</h3>
      <ul class="assumptions" aria-labelledby="interest-assumptions-title">
        {#each SOMA_INTEREST_ASSUMPTIONS as assumption}
          <li>{assumption}</li>
        {/each}
        {#each moneyAssumptions as assumption}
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
    {#if m2Caption}
      <p class="caption">{m2Caption}</p>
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
  .key-line.dashdot {
    height: 2px;
    background: repeating-linear-gradient(
      to right,
      var(--key-color) 0 5px,
      transparent 5px 7px,
      var(--key-color) 7px 8px,
      transparent 8px 10px
    );
  }
  .key-line.longdash {
    height: 2px;
    background: repeating-linear-gradient(
      to right,
      var(--key-color) 0 8px,
      transparent 8px 11px
    );
  }
  .key-line.longdashdot {
    height: 2px;
    background: repeating-linear-gradient(
      to right,
      var(--key-color) 0 8px,
      transparent 8px 10px,
      var(--key-color) 10px 11px,
      transparent 11px 13px
    );
  }
  .paths {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: 13px;
    line-height: 1.5;
  }
  .paths th,
  .paths td {
    padding: 8px 8px 8px 0;
    border-top: 1px solid var(--line);
    vertical-align: top;
    text-align: left;
    font-weight: 400;
    overflow-wrap: anywhere;
  }
  .paths thead th {
    border-top: 0;
    color: var(--muted);
  }
  .paths tbody th {
    color: var(--ink);
  }
  .paths td {
    font-family: var(--mono);
    color: var(--ink);
  }
  .paths a {
    color: var(--accent);
  }
  .paths .pub {
    display: block;
    color: var(--muted);
    font-size: 12px;
  }
  /* US-515: the new-money table's own box scrolls, so its cells
     never wrap: only this table gets the nowrap. */
  .money th,
  .money td {
    white-space: nowrap;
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
