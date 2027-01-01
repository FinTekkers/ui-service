<!-- US-525: the text key above a pro chart: one 26x6 SVG swatch per line,
     in the trace's colour and dash, with its name. It sits above the chart
     in text, never on top of the lines. -->
<script lang="ts">
  import type { ChartKeyEntry } from "$lib/free/charts";

  export let items: ChartKeyEntry[];

  /** A Plotly dash as an SVG stroke-dasharray. Named dashes map to the
   * design's swatches; custom strings ("7px,5px") pass through as numbers. */
  function svgDash(dash: string): string {
    if (dash === "solid") return "none";
    if (dash === "dash") return "7 5";
    if (dash === "dot") return "2 5";
    if (dash === "dashdot") return "7 3 2 3";
    if (dash === "longdash") return "12 5";
    if (dash === "longdashdot") return "12 5 2 5";
    return dash.replace(/px/g, "").replace(/,/g, " ").trim() || "none";
  }
</script>

<div class="pro-key" data-testid="chart-key">
  {#each items as item}
    <span class="pro-key-item">
      <svg width="26" height="6" aria-hidden="true">
        <line
          x1="1"
          x2="25"
          y1="3"
          y2="3"
          stroke={item.color}
          stroke-width="2.5"
          stroke-dasharray={svgDash(item.dash)}
        />
      </svg>
      {item.name}
    </span>
  {/each}
</div>
