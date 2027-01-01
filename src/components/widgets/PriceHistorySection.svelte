<!-- US-418: a security's stored price series (PRICE_RETURN closes from the
     existing getPriceSeries path), on any security type. The page renders
     this only when the series has points; a failed read says so. -->
<script lang="ts">
  import PlotlyChart from "../free/PlotlyChart.svelte";
  import { priceHistorySpec } from "$lib/free/charts";
  import type { Close } from "$lib/free/techVsSp500";
  import type { Section } from "$lib/securityExtras";

  export let section: Section<Close[]>;

  $: closes = section.status === "ok" ? section.data : null;
  $: span =
    closes && closes.length
      ? closes.length === 1
        ? `${closes[0].date} · 1 point`
        : `${closes[0].date} to ${closes[closes.length - 1].date} · ${
            closes.length
          } points`
      : "";
</script>

<section class="ph-section pro-card pro-card--pad" data-testid="price-history">
  <h3 class="card-title">Price history</h3>
  {#if closes === null}
    <p class="sub">Stored price series</p>
    <p class="unavailable" role="alert">Price history unavailable</p>
  {:else}
    <p class="sub">Stored price series · {span}</p>
    <PlotlyChart
      spec={priceHistorySpec(closes)}
      label="Price history, {span}"
      testid="price-history-chart"
    />
  {/if}
</section>

<style lang="scss">
  // US-524: the shell is the shared .pro-card--pad.
  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--muted);
    margin-bottom: 4px;
  }

  .sub {
    font-size: 0.8rem;
    color: var(--muted);
    margin-bottom: 12px;
  }

  .unavailable {
    color: var(--error);
    font-weight: 600;
  }
</style>
