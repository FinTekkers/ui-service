<!-- /free/ant-vs-big-tech (US-458): does Anthropic (ANT) move more each day
     than the ten biggest US tech companies? Inside the Free data explorer
     shell (../+layout.svelte). The server load (./+page.server.ts) reads
     the closes through the broker and computes every figure; this page
     only formats them. The timeframe lives in ?range=: the presets are
     links, and the custom form's ?n=&unit= is redirected to ?range= by the
     load, so both work without JavaScript. -->
<script lang="ts">
  import FreeCodeCard from "../../../components/free/FreeCodeCard.svelte";
  import {
    ANT_LISTING_NOTE,
    ANT_VS_BIG_TECH_CODE_NOTE,
    CUSTOM_UNITS,
    MEASURE_NOTE,
    PAST_ONLY_NOTE,
    PICK_NOTE,
    PRESETS,
    barRows,
    dayLabel,
    dayMonth,
    pct,
    type AntVsBigTechPage,
    type Row,
  } from "$lib/free/antVsBigTech";
  // The samples as text (?raw): the page shows them, it never runs them.
  import pySample from "$lib/free/samples/ant-vs-big-tech.py?raw";
  import tsSample from "$lib/free/samples/ant-vs-big-tech.ts?raw";

  export let data: AntVsBigTechPage;

  $: range = data.range;
  // The custom form shows a custom range; a preset leaves it empty.
  $: custom =
    !PRESETS.some((p) => p.id === range.id) &&
    (range.unit === "d" || range.unit === "w" || range.unit === "m");
  $: customN = custom ? range.n : "";
  $: customUnit = custom ? range.unit : "d";
  $: bars = data.ok ? barRows(data.rows, data.average) : [];
  $: widest = data.ok
    ? Math.max(
        data.average ?? 0,
        ...data.rows.map((r) => (r.available ? (r.avgMove as number) : 0))
      )
    : 0;

  const width = (v: number) => (widest > 0 ? (v / widest) * 100 : 0);

  /** "−7.10% on 18 Dec 2026", or the intraday day with its time. */
  function biggestLabel(row: Row): string {
    if (!row.biggest) return "—";
    const { date, ret } = row.biggest;
    const sign = ret > 0 ? "+" : ret < 0 ? "−" : "";
    const when =
      data.ok && data.today && date === data.today.date
        ? `${dayMonth(date)} (as of ${data.today.time})`
        : dayLabel(date);
    return `${sign}${pct(Math.abs(ret), 2)} on ${when}`;
  }
</script>

<svelte:head>
  <title>Anthropic vs big tech · Free data explorer · Fintekkers</title>
</svelte:head>

<!-- 1. The answer, the timeframe and the dates covered -->
<article class="card narrative" aria-labelledby="ant-title">
  <h2 id="ant-title" class="section-title">
    Anthropic vs big tech: average daily move
  </h2>
  {#if data.ok}
    <p class="headline" data-testid="ant-headline">{data.headline}</p>
  {:else}
    <p class="status">{data.message}</p>
  {/if}

  <div class="controls">
    <nav class="group" aria-label="Timeframe">
      {#each PRESETS as p (p.id)}
        <a
          class="toggle"
          href="?range={p.id}"
          data-sveltekit-reload
          aria-current={p.id === range.id ? "true" : undefined}>{p.label}</a
        >
      {/each}
    </nav>
    <form class="custom" method="GET" data-sveltekit-reload>
      <label>
        <span>Number</span>
        <input
          name="n"
          type="number"
          min="1"
          max="1260"
          step="1"
          required
          value={customN}
        />
      </label>
      <label>
        <span>Unit</span>
        <select name="unit">
          {#each CUSTOM_UNITS as u (u.id)}
            <option value={u.id} selected={u.id === customUnit}
              >{u.label}</option
            >
          {/each}
        </select>
      </label>
      <button type="submit">Show</button>
    </form>
  </div>

  {#if data.ok}
    <p class="covered" data-testid="ant-covered">
      Dates covered: {dayLabel(data.covered.from)} to {dayLabel(
        data.covered.to
      )} ({range.label}).
    </p>
    {#if data.today}
      <p class="covered" data-testid="ant-as-of">
        Today's prices are as of {data.today.label}. They are not a close.
      </p>
    {/if}
  {/if}
</article>

{#if data.ok}
  <!-- 2. One bar per company, the average as its own row -->
  <section aria-labelledby="ant-bars-title" class="card block">
    <h2 id="ant-bars-title" class="panel-title">Average daily move</h2>
    <ol class="bars">
      {#each bars as bar}
        {#if bar.kind === "average"}
          <li class="bar average" data-testid="ant-bar-row">
            <span class="name">Big tech average</span>
            {#if bar.value === null}
              <span class="value na">Not available yet</span>
            {:else}
              <span class="track" aria-hidden="true"
                ><span class="fill" style="width: {width(bar.value)}%" /></span
              >
              <span class="value">{pct(bar.value, 2)}</span>
            {/if}
          </li>
        {:else}
          <li class="bar {bar.row.kind}" data-testid="ant-bar-row">
            <span class="name"
              >{bar.row.name}
              <span class="ticker">{bar.row.ticker}</span>
              {#if bar.row.since}
                <span class="since">since {dayLabel(bar.row.since)}</span>
              {/if}</span
            >
            {#if bar.row.available && bar.row.avgMove !== null}
              <span class="track" aria-hidden="true"
                ><span
                  class="fill"
                  style="width: {width(bar.row.avgMove)}%"
                /></span
              >
              <span class="value">{pct(bar.row.avgMove, 2)}</span>
            {:else}
              <span class="value na">Not available yet</span>
            {/if}
          </li>
        {/if}
      {/each}
    </ol>
  </section>

  <!-- 3. The table -->
  <section aria-labelledby="ant-table-title" class="card block">
    <h2 id="ant-table-title" class="panel-title">Daily moves</h2>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th scope="col">Company</th>
            <th scope="col" class="num">Average daily move</th>
            <th scope="col" class="num">Biggest single-day move</th>
            <th scope="col" class="num">Annualised volatility</th>
          </tr>
        </thead>
        <tbody>
          {#each data.rows as row (row.ticker)}
            <tr class={row.kind}>
              <th scope="row"
                >{row.name}
                {#if row.since}
                  <span class="since">since {dayLabel(row.since)}</span>
                {/if}</th
              >
              {#if row.available && row.avgMove !== null}
                <td class="num">{pct(row.avgMove, 2)}</td>
                <td class="num">{biggestLabel(row)}</td>
                <td class="num"
                  >{row.annVol === null ? "—" : pct(row.annVol, 1)}</td
                >
              {:else}
                <td class="num na" colspan="3">Not available yet</td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  </section>
{/if}

<!-- 4. How it works -->
<section aria-labelledby="ant-note-title" class="card block">
  <h2 id="ant-note-title" class="panel-title">How this is measured</h2>
  <div class="note" data-testid="ant-note">
    {#if data.ok}
      <p>
        Dates covered: {dayLabel(data.covered.from)} to {dayLabel(
          data.covered.to
        )}.
      </p>
    {/if}
    <p>{MEASURE_NOTE}</p>
    <p>{PICK_NOTE}</p>
    <p>{ANT_LISTING_NOTE}</p>
    <p>{PAST_ONLY_NOTE}</p>
  </div>
</section>

<!-- 5. Code -->
<section aria-labelledby="ant-code-title" class="code-section">
  <div class="code-intro">
    <p class="eyebrow-code">Use it in code</p>
    <h2 id="ant-code-title">Pull the twelve closes from the API</h2>
    <p>
      This page searches each ticker, then makes one
      <code>Security.GetPriceSeries</code> call for it. The samples make the
      same calls and return the closes. Put your key in
      <code>$FINTEKKERS_API_KEY</code>.
    </p>
    <a href="https://github.com/FinTekkers/ledger-models"
      >See the ledger-models docs</a
    >
  </div>
  <div class="code-cards">
    <FreeCodeCard
      title="Ticker search and price series"
      lang="TypeScript"
      source={tsSample}
      note={ANT_VS_BIG_TECH_CODE_NOTE}
    />
    <FreeCodeCard
      title="Ticker search and price series"
      lang="Python"
      source={pySample}
      note={ANT_VS_BIG_TECH_CODE_NOTE}
    />
  </div>
</section>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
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
    font-size: 18px;
  }
  .narrative {
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .narrative p {
    margin: 0;
    max-width: 72ch;
    overflow-wrap: anywhere;
  }
  .headline {
    font-family: var(--mono);
    font-size: clamp(16px, 3vw, 20px);
    font-weight: 500;
    line-height: 1.5;
    color: var(--ink);
  }
  .status,
  .covered {
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 24px;
  }
  .group {
    display: inline-flex;
    flex-wrap: wrap;
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
  }
  .toggle {
    min-width: 48px;
    padding: 8px 12px;
    border-right: 1px solid var(--line);
    background: #f0f2f5;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    text-align: center;
    text-decoration: none;
  }
  .toggle:last-child {
    border-right: 0;
  }
  .toggle[aria-current="true"] {
    background: #ffffff;
    font-weight: 600;
    box-shadow: inset 0 -2px 0 var(--accent);
  }
  .toggle:focus-visible,
  .custom input:focus-visible,
  .custom select:focus-visible,
  .custom button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .custom {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 8px;
  }
  .custom label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    color: var(--muted);
  }
  .custom input,
  .custom select,
  .custom button {
    min-height: 38px;
    padding: 0 10px;
    border: 1px solid #c9cfd8;
    border-radius: 8px;
    background: #ffffff;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
  }
  .custom input {
    width: 90px;
  }
  .custom button {
    cursor: pointer;
  }
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .bars {
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .bar {
    display: grid;
    grid-template-columns: minmax(0, 14rem) minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 12px;
    font-size: 14px;
  }
  .bar .name {
    overflow-wrap: anywhere;
  }
  .ticker,
  .since {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
  }
  .track {
    height: 14px;
    background: #f0f2f5;
    border-radius: 4px;
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: #9aa7b8;
  }
  .value {
    font-family: var(--mono);
    text-align: right;
  }
  .na {
    grid-column: 2 / 4;
    color: var(--muted);
  }
  .bar.ant {
    font-weight: 700;
  }
  .bar.ant .fill {
    background: var(--accent);
  }
  .bar.average .fill {
    background: var(--ink);
  }
  .bar.average {
    font-style: italic;
  }
  .bar.spy {
    color: var(--muted);
  }
  .bar.spy .fill {
    background: var(--line);
  }
  @media (max-width: 520px) {
    .bar {
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .bar .name {
      grid-column: 1 / 3;
    }
    .na {
      grid-column: 1 / 3;
      text-align: left;
    }
  }
  .table-scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 14px;
    min-width: 560px;
  }
  thead tr {
    background: #f8f9fb;
    text-align: left;
  }
  th {
    padding: 12px 16px;
    font-weight: 600;
    color: var(--muted);
    font-size: 13px;
  }
  tbody th {
    color: var(--ink);
    font-size: 14px;
    text-align: left;
  }
  tbody td {
    font-family: var(--mono);
  }
  tbody tr {
    border-top: 1px solid #eef0f3;
  }
  td {
    padding: 14px 16px;
  }
  tbody tr.ant th {
    font-weight: 700;
  }
  tbody tr.spy,
  tbody tr.spy th {
    color: var(--muted);
  }
  .num {
    text-align: right;
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .note p {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .code-section {
    background: var(--ink);
    color: #e6eaf0;
    border-radius: 12px;
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
  }
  .code-intro {
    flex: 1 1 280px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .code-intro .eyebrow-code {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #8fb8ff;
  }
  .code-intro h2 {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
    color: #ffffff;
  }
  .code-intro p {
    margin: 0;
    font-size: 16px;
    line-height: 1.6;
    color: #c3ccd8;
  }
  .code-intro code {
    font-family: var(--mono);
    font-size: 14px;
    color: #ffffff;
  }
  .code-intro a {
    color: #8fb8ff;
    font-weight: 600;
  }
  .code-cards {
    flex: 2 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
