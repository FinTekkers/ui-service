<!-- /free/tech-vs-sp500 (US-339): tech's drawdown relative to the S&P 500,
     the XLK ÷ SPY ratio of daily closes against its 252-session high,
     inside the Free data explorer shell (../+layout.svelte). The server load
     (./+page.server.ts) reads the closes through the broker and computes
     the series, troughs and 'worst since' date; every figure is text here,
     and the two panels draw it with Plotly. US-396: the series come from
     Security.GetPriceSeries in both bases; one Price / Total return toggle
     picks the basis for every figure and panel together. -->
<script lang="ts">
  import DrawdownPanel from "../../../components/free/tech/DrawdownPanel.svelte";
  import BasisToggle from "../../../components/free/BasisToggle.svelte";
  import FreeCodeCard from "../../../components/free/FreeCodeCard.svelte";
  import {
    DEFAULT_BASIS,
    seriesBasis,
    type ByBasis,
    type PriceBasis,
  } from "$lib/free/basis";
  import { dateLabel } from "$lib/free/etf";
  import {
    SINCE_2004,
    TECH_VS_SP500_CODE_NOTE,
    TECH_VS_SP500_FORMULA,
    TECH_VS_SP500_SESSIONS,
    TECH_VS_SP500_SOURCE,
    percentLabel,
    type TechVsSp500PageData,
  } from "$lib/free/techVsSp500";
  import pySample from "$lib/free/samples/tech-vs-sp500.py?raw";
  import tsSample from "$lib/free/samples/tech-vs-sp500.ts?raw";

  export let data: ByBasis<TechVsSp500PageData>;

  let basis: PriceBasis = DEFAULT_BASIS;
  $: view = data[basis];
</script>

<svelte:head>
  <title
    >Tech's drawdown relative to the S&P 500 · Free data explorer · Fintekkers</title
  >
</svelte:head>

<!-- 1. Narrative and the latest figure -->
<article class="card narrative" aria-labelledby="tech-title">
  <h2 id="tech-title" class="section-title">
    Tech's drawdown relative to the S&P 500
  </h2>
  <p>
    How far technology stocks trail the market: the ratio of XLK (the Technology
    Select Sector SPDR fund) to SPY (the S&P 500), measured against its highest
    close over the past 252 trading sessions, about a year. 0% means tech is at
    a 52-week high relative to the S&P 500.
  </p>
  <BasisToggle bind:basis />
  {#if view.ok}
    <p class="headline" data-testid="tech-headline">
      {#if view.data.latest.dd === 0}
        On {dateLabel(view.data.latest.date)} the XLK ÷ SPY ratio was at a 52-week
        relative high.
      {:else if view.data.worstSince}
        On {dateLabel(view.data.latest.date)} the XLK ÷ SPY ratio was {percentLabel(
          view.data.latest.dd
        )} from its 52-week high: worst since {dateLabel(view.data.worstSince)}.
      {:else}
        On {dateLabel(view.data.latest.date)} the XLK ÷ SPY ratio was {percentLabel(
          view.data.latest.dd
        )} from its 52-week high: the deepest on record.
      {/if}
    </p>
    <p class="latest" data-testid="tech-latest">
      Latest: {percentLabel(view.data.latest.dd)} on {dateLabel(
        view.data.latest.date
      )}
    </p>
  {:else}
    <p class="status">{view.message}</p>
  {/if}
</article>

<!-- 2. Full history, 3. Since 2004 -->
<DrawdownPanel
  id="tech-full"
  title="Full history"
  data={view}
  {basis}
  dtick={10}
/>
<DrawdownPanel
  id="tech-2004"
  title="Since 2004"
  data={view}
  {basis}
  from={SINCE_2004}
  dtick={5}
/>

<!-- 4. Troughs, as the charts annotate them -->
<section aria-labelledby="tech-troughs-title" class="card block">
  <h2 id="tech-troughs-title" class="panel-title">Episodes deeper than 10%</h2>
  {#if !view.ok}
    <p class="status">{view.message}</p>
  {:else if view.data.troughs.length}
    <ol class="troughs" data-testid="tech-troughs">
      {#each view.data.troughs as t}
        <li>
          <span>{dateLabel(t.date)}</span>
          <span class="value">{percentLabel(t.dd)}</span>
        </li>
      {/each}
    </ol>
  {:else}
    <p class="status">No episode has been deeper than 10%.</p>
  {/if}
</section>

<!-- 5. Source note -->
<section aria-labelledby="tech-note-title" class="card block">
  <h2 id="tech-note-title" class="panel-title">Source and method</h2>
  <div class="note" data-testid="tech-note">
    <p>{TECH_VS_SP500_FORMULA}</p>
    <p>{seriesBasis(basis)}</p>
    <p>{TECH_VS_SP500_SESSIONS}</p>
    <p>{TECH_VS_SP500_SOURCE}</p>
  </div>
</section>

<!-- 6. US-422: Code -->
<section aria-labelledby="tech-code-title" class="code-section">
  <div class="code-intro">
    <p class="eyebrow-code">Use it in code</p>
    <h2 id="tech-code-title">Pull XLK and SPY from the API</h2>
    <p>
      This page searches each ticker, then makes one
      <code>Security.GetPriceSeries</code> call for it. The samples make the
      same calls and return the points. Put your key in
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
      note={TECH_VS_SP500_CODE_NOTE}
    />
    <FreeCodeCard
      title="Ticker search and price series"
      lang="Python"
      source={pySample}
      note={TECH_VS_SP500_CODE_NOTE}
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
    font-size: 17px;
    line-height: 1.65;
    color: #33404f;
  }
  .narrative .headline {
    font-weight: 600;
    color: var(--ink);
  }
  .narrative .latest {
    font-family: var(--mono);
    font-size: clamp(20px, 4vw, 26px);
    font-weight: 500;
    color: var(--accent);
    overflow-wrap: anywhere;
  }
  .block {
    padding: 22px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .status {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .troughs {
    margin: 0;
    padding: 0;
    list-style: none;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 8px 24px;
    font-size: 15px;
  }
  .troughs li {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    padding: 6px 0;
    border-bottom: 1px solid var(--line);
  }
  .value {
    font-family: var(--mono);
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
