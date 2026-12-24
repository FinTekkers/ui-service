<!-- US-444: /free/soma-pnl's ledger blocks, in the approved design's order:
     the top sentence with the period picker and the four parts, Year by
     year, Market value against cost beside the split by type, and the
     comparison with the Fed's figures. Every figure and every sentence
     with a number comes from $lib/free/somaPnl. The picker is client
     state: every period's dates are already in `pnl`. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import SomaPnlCompare from "./SomaPnlCompare.svelte";
  import {
    resultTick,
    somaPnlMarketSpec,
    somaPnlYearTicks,
    somaPnlYearsSpec,
  } from "$lib/free/charts";
  import { weekLabel } from "$lib/free/soma";
  import {
    NOT_AVAILABLE,
    SOMA_PNL_PARTS,
    amountText,
    comparisonNotes,
    comparisonRows,
    headline,
    headlineDetail,
    marketVsCost,
    marketVsCostSentence,
    missingNotes,
    periodPhrase,
    periodResult,
    somaPnlDateViews,
    somaPnlPeriods,
    splitByType,
    tableBillions,
    yearBars,
    yearSentence,
    FRN_LEFT_OUT,
    type SomaPnlPageData,
    type SomaPnlResult,
  } from "$lib/free/somaPnl";

  export let pnl: SomaPnlPageData;

  $: views = somaPnlDateViews(pnl.dates);
  $: periods = somaPnlPeriods(pnl);
  let selected = "all";
  $: period = periods.find((p) => p.id === selected) ?? periods[0] ?? null;
  $: result =
    period && periodResult(views.get(period.start)!, views.get(period.end)!);
  // No period at all (every date failed): the four parts still show, as
  // not available.
  $: shown = result ?? {
    parts: Object.fromEntries(
      SOMA_PNL_PARTS.map((p) => [p.key, { ok: false, missing: [] }])
    ) as SomaPnlResult["parts"],
    total: null,
  };
  $: notes = SOMA_PNL_PARTS.flatMap((p) =>
    missingNotes(p.label, shown.parts[p.key])
  );

  $: bars = yearBars(views);
  $: gains = marketVsCost(views);
  // US-467: each chart's plot area width, once drawn. Until then the
  // labels are the wide ones; too narrow for those, the axis shows short
  // years and the results are listed under the chart.
  let yearsWidth = 0;
  let marketWidth = 0;
  $: compact = somaPnlYearTicks(bars, yearsWidth).compact;
  $: latest = views.get(pnl.latestWeek) ?? null;
  $: split = latest && splitByType(latest);
  $: compareRows = comparisonRows(views);
  $: compareNotes = comparisonNotes(compareRows, views);

  /** A part's bar: its share of the largest part, drawn by flex-grow so the
   * page does no division. */
  $: biggest = Math.max(
    ...SOMA_PNL_PARTS.map((p) => {
      const a = shown.parts[p.key];
      return a.ok ? Math.abs(a.value) : 0;
    })
  );
</script>

<section class="card summary" aria-labelledby="pnl-question">
  <div class="top">
    <div class="answer">
      <h2 id="pnl-question" class="question">
        Did the Fed’s Treasury portfolio make or lose money?
      </h2>
      {#if period && result}
        <p class="headline" data-testid="pnl-headline">
          {headline(period, result)}
        </p>
        <p class="detail">{headlineDetail(result)}</p>
      {:else}
        <p class="headline" data-testid="pnl-headline">
          The result can’t be stated yet: the ledger’s figures didn’t load.
        </p>
      {/if}
    </div>
    <div class="picker">
      <label for="pnl-period">Period</label>
      <select id="pnl-period" bind:value={selected} disabled={!periods.length}>
        {#each periods as p}
          <option value={p.id}>{p.label}</option>
        {/each}
      </select>
    </div>
  </div>

  <ul
    class="parts"
    aria-label="The four parts{period ? `, ${periodPhrase(period)}` : ''}"
  >
    {#each SOMA_PNL_PARTS as part}
      {@const a = shown.parts[part.key]}
      <li class="part">
        <div class="part-text">
          <span class="part-label"
            ><span
              class="swatch"
              style="background: {part.color}"
              aria-hidden="true"
            />{part.label}</span
          >
          <span class="part-about">{part.about}</span>
        </div>
        <div class="part-bar" aria-hidden="true">
          <div class="half left">
            {#if a.ok && a.value < 0}
              <span style="flex-grow: {-a.value / 1e9}" class="fill" />
              <span
                style="flex-grow: {(biggest + a.value) / 1e9}"
                class="space"
              />
            {/if}
          </div>
          <div class="half right">
            {#if a.ok && a.value > 0}
              <span
                style="flex-grow: {a.value / 1e9}; background: {part.color}"
                class="fill"
              />
              <span
                style="flex-grow: {(biggest - a.value) / 1e9}"
                class="space"
              />
            {/if}
          </div>
        </div>
        <span class="part-amount" class:missing={!a.ok}>{amountText(a)}</span>
      </li>
    {/each}
    <li class="total">
      <span>Made or lost{period ? `, ${period.label}` : ""}</span>
      <span class="part-amount" class:missing={shown.total === null}
        >{shown.total === null
          ? NOT_AVAILABLE
          : amountText({ ok: true, value: shown.total })}</span
      >
    </li>
  </ul>
  {#if !result}
    <div class="notes" aria-label="Why some parts are not available yet">
      <p>No date loaded from the ledger, so no part can be worked out yet.</p>
    </div>
  {:else if notes.length}
    <div class="notes" aria-label="Why some parts are not available yet">
      {#each notes as note}
        <p>
          <b>{note.label}:</b> not available yet. On {note.dateLabel}, the
          ledger left out {note.par} of face value, because {note.reasons.join(
            " and "
          )}.{#each note.codes as code}{" "}<code>{code}</code>{/each}
        </p>
      {/each}
    </div>
  {/if}
</section>

<section class="card" aria-labelledby="years-title">
  <div class="intro">
    <h2 id="years-title" class="section-title">Year by year</h2>
    <p>{yearSentence(bars)}</p>
  </div>
  <ul class="legend">
    {#each SOMA_PNL_PARTS as part}
      <li>
        <span class="swatch" style="background: {part.color}" />{part.label}
      </li>
    {/each}
    <li><span class="dot" />Result for the year</li>
  </ul>
  <PlotlyChart
    spec={somaPnlYearsSpec(bars, yearsWidth)}
    label="Each year's four parts and its result, 2011 to 2025, in $ billions"
    testid="soma-pnl-years"
    onPlotWidth={(w) => (yearsWidth = w)}
  />
  {#if compact}
    <dl
      class="year-results"
      aria-label="Each year's result, $ billions"
      data-testid="soma-pnl-year-results"
    >
      {#each bars as bar}
        <div>
          <dt>{bar.year}</dt>
          <dd>{resultTick(bar)}</dd>
        </div>
      {/each}
    </dl>
    <p class="caption">
      $ billions. The list under the chart gives each year’s result; “n/a” means
      a part isn’t available yet.
    </p>
  {:else}
    <p class="caption">
      $ billions. The number under each year is its result; “n/a” means a part
      isn’t available yet.
    </p>
  {/if}
</section>

<div class="pair">
  <section class="card" aria-labelledby="market-title">
    <h2 id="market-title" class="panel-title">
      Market value against cost, each year-end
    </h2>
    <p>{marketVsCostSentence(gains)}</p>
    <PlotlyChart
      spec={somaPnlMarketSpec(gains, marketWidth)}
      label="Market value less cost at each year-end, 2010 to 2025, in $ billions"
      testid="soma-pnl-market"
      onPlotWidth={(w) => (marketWidth = w)}
    />
    <p class="caption">$ billions, 31 December</p>
  </section>

  <section class="card" aria-labelledby="types-title">
    <h2 id="types-title" class="panel-title">
      Long bonds carry most of the loss
    </h2>
    {#if split}
      <p>{split.sentence}</p>
      <div class="share">
        <span class="share-label">Share of face value</span>
        <div class="share-bar" aria-hidden="true">
          {#each split.rows as row, i}
            {#if row.par !== null && row.par > 0}
              <span style="flex-grow: {row.par / 1e9}" class="type-{i}" />
            {/if}
          {/each}
        </div>
      </div>
      {#if split.profitLoss !== null && split.profitLoss !== 0}
        <div class="share">
          <span class="share-label"
            >Share of {split.profitLoss < 0 ? "loss" : "gain"}</span
          >
          <div class="share-bar" aria-hidden="true">
            {#each split.rows as row, i}
              {#if row.profitLoss !== null && Math.sign(row.profitLoss) === Math.sign(split.profitLoss)}
                <span
                  style="flex-grow: {Math.abs(row.profitLoss) / 1e9}"
                  class="type-{i}"
                />
              {/if}
            {/each}
          </div>
        </div>
      {/if}
      <div class="table-scroll">
        <table aria-label="Face value and gain or loss by Treasury type">
          <thead>
            <tr>
              <th scope="col">Type</th>
              <th scope="col" class="num">Face value</th>
              <th scope="col" class="num">Gain or loss</th>
            </tr>
          </thead>
          <tbody>
            {#each split.rows as row, i}
              <tr>
                <th scope="row"
                  ><span
                    class="swatch type-{i}"
                    aria-hidden="true"
                  />{row.label}</th
                >
                <td class="num" class:missing={row.par === null}
                  >{row.par === null
                    ? NOT_AVAILABLE
                    : tableBillions(row.par)}</td
                >
                <td class="num" class:missing={row.profitLoss === null}
                  >{row.profitLoss === null
                    ? NOT_AVAILABLE
                    : tableBillions(row.profitLoss)}</td
                >
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <p class="caption">
        $ billions, {weekLabel(pnl.latestWeek)}. Gain or loss is market value
        less what was paid.
      </p>
      <p class="frn-note" data-testid="frn-note">{split.frnNote}</p>
    {:else}
      <p class="caption">
        Unavailable: the holdings for {weekLabel(pnl.latestWeek)} didn’t load.
      </p>
      <p class="frn-note" data-testid="frn-note">{FRN_LEFT_OUT}</p>
    {/if}
  </section>
</div>

<SomaPnlCompare rows={compareRows} notes={compareNotes} />

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: clamp(20px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 20px;
    line-height: 1.25;
  }
  .card p {
    margin: 0;
    font-size: 16px;
    line-height: 1.6;
    color: #33404f;
  }
  .intro {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .intro p {
    max-width: 64ch;
  }
  .caption,
  .card p.caption {
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
  }

  .summary {
    gap: 28px;
  }
  .top {
    display: flex;
    flex-wrap: wrap;
    gap: 20px 40px;
    justify-content: space-between;
    align-items: flex-start;
  }
  .answer {
    flex: 1 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .question {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--muted);
  }
  .card .headline {
    font-size: clamp(28px, 4.2vw, 48px);
    line-height: 1.12;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--ink);
  }
  .card .detail {
    max-width: 64ch;
    font-size: 17px;
  }
  .picker {
    flex: 0 1 220px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .picker label {
    font-size: 14px;
    font-weight: 600;
  }
  .picker select {
    height: 44px;
    padding: 0 12px;
    border: 1px solid #8a94a3;
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--sans);
    font-size: 16px;
    color: var(--ink);
  }

  .parts {
    margin: 0;
    padding: 0;
    list-style: none;
    border-top: 1px solid var(--line);
  }
  .part {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto;
    gap: 8px 24px;
    align-items: center;
    padding: 18px 0;
    border-bottom: 1px solid var(--line);
  }
  .part-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .part-label {
    font-weight: 600;
    font-size: 16px;
  }
  .part-about {
    padding-left: 22px;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .swatch {
    display: inline-block;
    width: 12px;
    height: 12px;
    margin-right: 10px;
    border-radius: 2px;
    vertical-align: -1px;
  }
  .part-bar {
    display: flex;
    min-width: 0;
    height: 24px;
  }
  .half {
    flex: 1 1 0;
    display: flex;
    min-width: 0;
  }
  .half.left {
    flex-direction: row;
    justify-content: flex-end;
    border-right: 1px solid var(--muted);
  }
  .half.left .fill {
    order: 2;
    background: #1b3a7a;
  }
  .half.left .space {
    order: 1;
  }
  .fill,
  .space {
    flex-basis: 0;
    min-width: 0;
  }
  .part-amount {
    justify-self: end;
    font-family: var(--mono);
    font-size: 18px;
    font-weight: 500;
    white-space: nowrap;
  }
  .part-amount.missing {
    font-size: 15px;
    color: #8a5a00;
  }
  .total {
    display: flex;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    padding: 20px 0 0;
    border-top: 2px solid var(--ink);
    margin-top: -1px;
    font-weight: 700;
  }
  .total .part-amount {
    font-size: 22px;
  }
  .notes {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card .notes p {
    font-size: 14px;
    line-height: 1.55;
  }
  code {
    font-family: var(--mono);
    font-size: 12px;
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
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 8px;
    border: 2px solid var(--ink);
    border-radius: 50%;
    vertical-align: -1px;
  }

  .year-results {
    margin: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
    gap: 6px 16px;
    font-family: var(--mono);
    font-size: 14px;
  }
  .year-results div {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 0;
    border-bottom: 1px solid var(--line);
    min-width: 0;
  }
  .year-results dt {
    color: var(--muted);
  }
  .year-results dd {
    margin: 0;
    font-weight: 600;
    color: var(--ink);
    text-align: right;
  }

  .pair {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
    gap: 24px;
  }
  .share {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .share-label {
    font-size: 14px;
    font-weight: 600;
  }
  .share-bar {
    display: flex;
    height: 32px;
    gap: 2px;
  }
  .share-bar span {
    flex-basis: 0;
    min-width: 0;
  }
  .type-0 {
    background: #b9d0fa;
  }
  .type-1 {
    background: #5b8def;
  }
  .type-2 {
    background: #1b3a7a;
  }
  .type-3 {
    background: #e8a33d;
  }
  .table-scroll {
    overflow-x: auto;
    min-width: 0;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 10px 6px;
    text-align: left;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  thead th {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  tbody th {
    font-weight: 400;
  }
  .num {
    text-align: right;
    font-family: var(--mono);
  }
  td.missing {
    color: #8a5a00;
    font-size: 12px;
  }
  .card .frn-note {
    font-size: 14px;
    padding: 12px 14px;
    border-left: 3px solid var(--line);
    background: var(--bg);
  }

  @media (max-width: 640px) {
    .part {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .part-text {
      grid-column: 1 / -1;
    }
  }
</style>
