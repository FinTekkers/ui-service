<script lang="ts">
  import ChartKey from "../../../../components/pro/ChartKey.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import PlotlyChart from "../../../../components/free/PlotlyChart.svelte";
  import {
    ALLOWED_FORWARD_TERMS,
    type ForwardTermYears,
  } from "$lib/curveForwardTerm";
  import { curvesSpec, keyFor } from "$lib/pro/charts";
  import { eventDateText } from "$lib/priceEvents";
  export let data: import("./$types").PageData;

  type CurvePoint = { tenor: string; years: number; yield: number };

  $: par = (data.par ?? []) as CurvePoint[];
  $: spot = (data.spot ?? []) as CurvePoint[];
  // For the term-forward trace each point's `years` is the *starting* year t
  // and `yield` is f(t, t+T). Server populated this via
  // CurveRequestProto.forward_term_years = data.termYears.
  $: forward = (data.forward ?? []) as CurvePoint[];
  $: curveDate = (data.curveDate ?? "") as string;
  // The lede's date reads "30 Dec 2026", as the settled design has it.
  $: curveDateText = eventDateText(curveDate);
  $: termYears = ((data as any).termYears ?? 10) as ForwardTermYears;

  let asofInput: string =
    data.curveDate ?? new Date().toISOString().slice(0, 10);

  function buildQuery(asof: string, term: ForwardTermYears): string {
    return `/data/curves?asof=${asof}&term=${term}`;
  }

  function handleAsofChange() {
    if (asofInput) {
      window.location.href = buildQuery(asofInput, termYears);
    }
  }

  function handleTerm(term: ForwardTermYears) {
    window.location.href = buildQuery(asofInput, term);
  }

  $: spec = curvesSpec(par, spot, forward, termYears);
  $: key = keyFor(spec);

  // Build merged par/spot table by tenor (years). Forward gets its own
  // table below since its x-axis means starting year, not maturity tenor.
  $: parSpotTable = par.map((p) => {
    const s = spot.find((sp) => sp.years === p.years);
    return {
      tenor: p.tenor,
      years: p.years,
      parYield: p.yield,
      spotRate: s?.yield,
    };
  });

  $: forwardTable = forward.map((f) => ({
    startYear: f.tenor, // decimal-year label of t
    years: f.years,
    forwardRate: f.yield,
  }));
</script>

<ProPageHeader
  group="Rates"
  title="Treasury yield curves"
  lede="Par, spot and forward curves fitted from the most recently issued Treasuries, as of {curveDateText}."
/>

<section
  class="pro-card pro-card--pad pro-choices"
  aria-label="Choices"
  data-testid="choices-card"
>
  <div class="pro-field">
    <label for="asofDate">As of</label>
    <input
      id="asofDate"
      type="date"
      bind:value={asofInput}
      on:change={handleAsofChange}
      max={new Date().toISOString().slice(0, 10)}
    />
    {#if data.latestBuildableDate && data.latestBuildableDate !== curveDate}
      <span class="pro-hint" data-testid="latest-hint">
        Latest fully-priced: <a
          href={buildQuery(data.latestBuildableDate, termYears)}
          >{data.latestBuildableDate}</a
        >
      </span>
    {:else if data.latestBuildableDate}
      <span class="pro-hint" data-testid="latest-hint"
        >Latest fully-priced: {data.latestBuildableDate}</span
      >
    {/if}
  </div>
  <div class="pro-field">
    <span class="pro-field-label" id="forwardTermLabel">Forward term</span>
    <div class="pro-seg-row">
      <div class="pro-seg" role="group" aria-labelledby="forwardTermLabel">
        {#each ALLOWED_FORWARD_TERMS as t}
          <button
            type="button"
            aria-pressed={t === termYears}
            on:click={() => handleTerm(t)}>{t}Y</button
          >
        {/each}
      </div>
    </div>
  </div>
</section>

{#if data.error}
  <div class="error-banner">{data.error}</div>
{/if}
{#if (data.warnings ?? []).length > 0}
  <details class="warnings">
    <summary>{(data.warnings ?? []).length} warning(s)</summary>
    <ul>
      {#each data.warnings ?? [] as w}
        <li>{w}</li>
      {/each}
    </ul>
  </details>
{/if}

<ProCard
  title="Yield by maturity"
  count="% a year"
  headingId="curves-chart-title"
  scroll={false}
>
  <ChartKey items={key} />
  <div class="pro-chart curves-chart">
    {#if par.length > 0}
      <PlotlyChart
        {spec}
        label="Par, spot and {termYears}-year forward Treasury rates by maturity"
        testid="curves-plot"
      />
    {:else}
      <p class="pro-empty">No curve data for {curveDate}.</p>
    {/if}
  </div>
</ProCard>

<ProCard title="Par and spot rates" count="% a year" headingId="par-spot-title">
  <table class="pro-table" aria-label="Par and spot rates">
    <thead>
      <tr>
        <th scope="col">Maturity</th>
        <th scope="col" class="num">Par yield</th>
        <th scope="col" class="num">Spot rate</th>
      </tr>
    </thead>
    <tbody>
      {#each parSpotTable as row}
        <tr>
          <td>{row.tenor}</td>
          <td class="num">{row.parYield.toFixed(3)}</td>
          <td class="num">{row.spotRate?.toFixed(3) ?? "—"}</td>
        </tr>
      {/each}
    </tbody>
  </table>
</ProCard>

<ProCard
  title="{termYears}Y Forward Rate by Start Year"
  count="% a year"
  headingId="forward-title"
>
  <p class="table-note">
    Market-implied {termYears}-year rate starting at each future year — i.e.
    f(t, t+{termYears}).
  </p>
  <table class="pro-table" aria-label="{termYears}-year forward rates">
    <thead>
      <tr>
        <th scope="col">Starting Year</th>
        <th scope="col" class="num">{termYears}Y Fwd Rate</th>
      </tr>
    </thead>
    <tbody>
      {#each forwardTable as row}
        <tr>
          <td>{row.startYear}</td>
          <td class="num">{row.forwardRate.toFixed(3)}</td>
        </tr>
      {/each}
      {#if forwardTable.length === 0}
        <tr>
          <td colspan="2">No forward points returned for {termYears}Y term.</td>
        </tr>
      {/if}
    </tbody>
  </table>
</ProCard>

<style lang="scss">
  .error-banner {
    background-color: var(--error-bg);
    color: var(--error);
    padding: 8px 16px;
    border-radius: 8px;
    font-size: 0.85rem;
    margin-bottom: 24px;
  }

  .warnings {
    background-color: #fff8e6;
    border: 1px solid #e8c46a;
    border-radius: 8px;
    padding: 8px 16px;
    font-size: 0.8rem;
    color: #6b4a00;
    margin-bottom: 24px;

    summary {
      cursor: pointer;
      font-weight: 600;
    }
    ul {
      margin-top: 6px;
      padding-left: 20px;
    }
    li {
      margin: 2px 0;
    }
  }

  .pro-empty {
    margin: 0;
    padding: 24px 8px;
    color: var(--muted);
    font-size: 0.9rem;
  }

  .table-note {
    margin: 0;
    padding: 0 16px 4px;
    font-size: 0.8rem;
    color: var(--muted);
  }
</style>
