<!-- US-509: where both yields end up: the Fed's and the Treasury's book
     yields over the next 30 years, one point a month, when maturing face
     is bought again at the same original length at today's par yields.
     The server load streams it from the latest data, whatever Business
     date is picked: `projection` is null while it loads. -->
<script lang="ts">
  import PlotlyChart from "../PlotlyChart.svelte";
  import {
    SOMA_PROJECTION_FED_COLOR,
    SOMA_PROJECTION_GROUP_NAMES,
    SOMA_PROJECTION_KEY,
    SOMA_PROJECTION_TREASURY_COLOR,
    somaProjectionSpec,
  } from "$lib/free/charts";
  import {
    SOMA_PROJECTION_ASSUMPTIONS,
    SOMA_PROJECTION_REGION,
    weekLabel,
    type BookYieldProjectionView,
    type ProjectionLineView,
    type Section,
  } from "$lib/free/soma";

  export let projection: Section<BookYieldProjectionView> | null;

  $: view = projection && projection.ok ? projection.data : null;
  $: spec = view ? somaProjectionSpec(view) : null;
  $: label =
    view != null
      ? `Where the Fed's and the Treasury's book yields settle over 30 years: ` +
        `the Fed from ${view.fed.points[0].pct.toFixed(2)}% to ` +
        `${view.fed.terminalPct.toFixed(2)}%, Treasury marketable debt from ` +
        `${view.treasury.points[0].pct.toFixed(2)}% to ` +
        `${view.treasury.terminalPct.toFixed(2)}%`
      : "";

  /** A time in years, or "more than 30 years" past the horizon. */
  function yearsText(years: number | null): string {
    return years === null ? "more than 30 years" : `${years.toFixed(1)} years`;
  }

  /** A yield in %, e.g. "4.01%". */
  function pct(value: number): string {
    return `${value.toFixed(2)}%`;
  }

  function lineFigures(
    line: ProjectionLineView,
    terminalWho: string,
    timeWho: string
  ) {
    const start = line.points[0].pct;
    const end = line.terminalPct;
    const within =
      Math.abs(end - start) > 0.25
        ? `for ${timeWho} to reach ${pct(
            end > start ? end - 0.25 : end + 0.25
          )}, within 0.25 points of the end`
        : `for ${timeWho} to get within 0.25 points`;
    return [
      {
        figure: `${line.terminalPct.toFixed(2)}%`,
        label: `terminal book yield, ${terminalWho}`,
      },
      {
        figure: yearsText(line.halfwayYears),
        label: `for ${timeWho} to reach ${pct(
          (start + end) / 2
        )}, halfway from ${pct(start)} today`,
      },
      {
        figure: yearsText(line.within025Years),
        label: within,
      },
    ];
  }

  $: fedFigures =
    view != null
      ? lineFigures(view.fed, "the Fed's bills, notes and bonds", "the Fed")
      : [];
  $: treasuryFigures =
    view != null
      ? lineFigures(
          view.treasury,
          "all Treasury marketable debt",
          "Treasury debt"
        )
      : [];
</script>

<section aria-labelledby="projection-title" class="projection">
  <h2 id="projection-title" class="panel-title">{SOMA_PROJECTION_REGION}</h2>
  {#if !projection}
    <p class="status">Loading where both yields end up…</p>
  {:else if !projection.ok}
    <p class="status">{projection.message}</p>
  {:else if view && spec}
    <div class="figure-groups">
      <div class="fig-group">
        <h3>
          <span
            class="swatch"
            style="background: {SOMA_PROJECTION_FED_COLOR}"
          />{SOMA_PROJECTION_GROUP_NAMES.fed}
        </h3>
        <div class="headline-grid">
          {#each fedFigures as entry}
            <div class="headline">
              <span class="figure">{entry.figure}</span>
              <p>{entry.label}</p>
            </div>
          {/each}
        </div>
      </div>
      <div class="fig-group">
        <h3>
          <span
            class="swatch"
            style="background: {SOMA_PROJECTION_TREASURY_COLOR}"
          />{SOMA_PROJECTION_GROUP_NAMES.treasury}
        </h3>
        <div class="headline-grid">
          {#each treasuryFigures as entry}
            <div class="headline">
              <span class="figure">{entry.figure}</span>
              <p>{entry.label}</p>
            </div>
          {/each}
        </div>
      </div>
    </div>
    <ul class="legend" data-testid="projection-key">
      {#each SOMA_PROJECTION_KEY as entry}
        <li>
          <span
            class="key-line {entry.dash}"
            style="--key-color: {entry.color}"
          />{entry.name}
        </li>
      {/each}
    </ul>
    <PlotlyChart {spec} {label} testid="projection-plot" />
    <div class="assumptions-block">
      <h3 id="projection-assumptions-title" class="assumptions-title">
        Assumptions
      </h3>
      <ul class="assumptions" aria-labelledby="projection-assumptions-title">
        {#each SOMA_PROJECTION_ASSUMPTIONS as assumption}
          <li>{assumption}</li>
        {/each}
      </ul>
    </div>
    <p class="caption">
      Fed holdings for the week of {weekLabel(view.dates.fedWeek)}; Treasury
      debt for {weekLabel(view.dates.mspd)}; par yields for {weekLabel(
        view.dates.curve
      )}.
    </p>
  {/if}
</section>

<style>
  .projection {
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
  .caption {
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
  .figure-groups {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 16px;
  }
  .fig-group {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .fig-group h3 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .fig-group .headline {
    border: 0;
    padding: 0;
  }
  .swatch {
    width: 18px;
    height: 3px;
    border-radius: 2px;
    flex: none;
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
  .assumptions-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }
  .assumptions-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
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
