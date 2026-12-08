<!-- /free/btc-vs-spy (US-382): a two-handle date-range slider over the
     page's aligned business days. Two native range inputs share one track,
     so each handle gets Tab focus, arrow and Home/End keys and its date
     announced as aria-valuetext. A handle steps one aligned date at a time
     (Page Up/Down: 21, about a month) and never crosses the other. It fires
     "change" when a handle settles (released, or a key press), never while
     dragging; the readout follows the drag live. No request here. -->
<script lang="ts">
  import { createEventDispatcher } from "svelte";
  import { dateLabel } from "$lib/free/etf";

  /** The aligned dates, oldest first: 2 or more. */
  export let dates: string[];
  export let fromIndex: number;
  export let toIndex: number;

  /** Page Up/Down moves a handle 21 business days, about a month. */
  const PAGE_STEP = 21;

  const dispatch = createEventDispatcher<{
    change: { fromIndex: number; toIndex: number };
  }>();

  type Handle = "from" | "to";
  /** The last-moved handle sits on top, so it stays grabbable where the
   * two overlap. */
  let front: Handle = "to";

  $: max = dates.length - 1;
  $: left = max > 0 ? (fromIndex / max) * 100 : 0;
  $: width = max > 0 ? ((toIndex - fromIndex) / max) * 100 : 0;

  /** Moves `handle` to `value`, kept in bounds and off the other handle. */
  function move(handle: Handle, value: number, input: HTMLInputElement) {
    front = handle;
    if (handle === "from") {
      fromIndex = Math.max(0, Math.min(value, toIndex - 1));
      input.value = String(fromIndex);
    } else {
      toIndex = Math.min(max, Math.max(value, fromIndex + 1));
      input.value = String(toIndex);
    }
  }

  function onInput(handle: Handle, e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    move(handle, Number(input.value), input);
  }

  function settle() {
    dispatch("change", { fromIndex, toIndex });
  }

  function onKeydown(handle: Handle, e: KeyboardEvent) {
    if (e.key !== "PageUp" && e.key !== "PageDown") return;
    e.preventDefault();
    const input = e.currentTarget as HTMLInputElement;
    const step = e.key === "PageUp" ? PAGE_STEP : -PAGE_STEP;
    move(handle, Number(input.value) + step, input);
    settle();
  }
</script>

<div class="slider" data-testid="btc-date-range">
  <p class="readout" aria-hidden="true">
    {dateLabel(dates[fromIndex])} – {dateLabel(dates[toIndex])}
  </p>
  <div class="dual">
    <div class="track">
      <div class="fill" style="left: {left}%; width: {width}%" />
    </div>
    <input
      type="range"
      min="0"
      {max}
      step="1"
      value={fromIndex}
      class:front={front === "from"}
      aria-label="Start date"
      aria-valuetext={dateLabel(dates[fromIndex])}
      on:input={(e) => onInput("from", e)}
      on:change={settle}
      on:keydown={(e) => onKeydown("from", e)}
    />
    <input
      type="range"
      min="0"
      {max}
      step="1"
      value={toIndex}
      class:front={front === "to"}
      aria-label="End date"
      aria-valuetext={dateLabel(dates[toIndex])}
      on:input={(e) => onInput("to", e)}
      on:change={settle}
      on:keydown={(e) => onKeydown("to", e)}
    />
  </div>
  <div class="ends">
    <span>{dateLabel(dates[0])}</span>
    <span>{dateLabel(dates[max])}</span>
  </div>
</div>

<style>
  .slider {
    --thumb: 20px;
    --row: 32px;
    width: 100%;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .readout {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .dual {
    position: relative;
    height: var(--row);
  }
  .track {
    position: absolute;
    left: calc(var(--thumb) / 2);
    right: calc(var(--thumb) / 2);
    top: calc(var(--row) / 2 - 2px);
    height: 4px;
    border-radius: 2px;
    background: var(--line);
  }
  .fill {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: 2px;
    background: var(--accent);
  }
  /* Both inputs span the track; only their thumbs take the pointer. */
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: var(--row);
    margin: 0;
    padding: 0;
    background: none;
    -webkit-appearance: none;
    appearance: none;
    pointer-events: none;
    outline: none;
  }
  input.front {
    z-index: 1;
  }
  input::-webkit-slider-runnable-track {
    height: var(--row);
    border: 0;
    background: none;
  }
  input::-moz-range-track {
    border: 0;
    background: none;
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    pointer-events: auto;
    width: var(--thumb);
    height: var(--thumb);
    margin-top: calc((var(--row) - var(--thumb)) / 2);
    border-radius: 50%;
    border: 2px solid var(--accent);
    background: #ffffff;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
    cursor: grab;
  }
  input::-moz-range-thumb {
    pointer-events: auto;
    width: var(--thumb);
    height: var(--thumb);
    border-radius: 50%;
    border: 2px solid var(--accent);
    background: #ffffff;
    box-shadow: 0 1px 3px rgba(15, 23, 42, 0.25);
    cursor: grab;
  }
  input:focus-visible::-webkit-slider-thumb {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  input:focus-visible::-moz-range-thumb {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .ends {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 12px;
    color: var(--muted);
  }
  /* Touch: bigger handles in a 44 px row. */
  @media (max-width: 640px) {
    .slider {
      --thumb: 28px;
      --row: 44px;
    }
  }
</style>
