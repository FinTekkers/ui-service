<script lang="ts">
  import { navigating } from "$app/stores";
  import { goto } from "$app/navigation";
  import Position from "../../../../components/widgets/PositionGrid.svelte";
  import PositionSelect from "../../../../components/widgets/PositionSelect.svelte";
  import { formatQuantity } from "$lib/formatUtils";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import {
    BUSINESS_DATE_OPERATOR,
    businessDateHeading,
  } from "$lib/filters/businessDate";
  import {
    combineBlocker,
    combineRows,
    matchKeys,
  } from "$lib/positionLookthrough";
  import { groupByStrategy } from "$lib/strategyView";
  export let data: import("./$types").PageData;

  // Split fields and measures into arrays
  const fieldMeasure = data.fieldMeasure;
  // Split fields and measures into arrays if fieldMeasure is defined
  const fields = fieldMeasure?.fields.split(",") ?? [];
  const measures = fieldMeasure?.measures.split(",") ?? [];

  console.log("here is the data", data);

  console.log({ fields, measures });

  // Check if requestData is available
  const hasRequestedData = data && data.requestData;

  // Log requestData if available
  if (hasRequestedData) {
    console.log(data.requestData);
  }

  // Function to handle sort changes and update URL
  function handleSortChange(sortBy: string, sortDirection: "asc" | "desc") {
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("sortBy", sortBy);
      url.searchParams.set("sortDirection", sortDirection);
      // Update URL without page reload (client-side sorting)
      window.history.pushState({}, "", url.toString());
    }
  }
  // Check if portfolioId filter is active
  const portfolioId = data.portfolioId ?? null;

  // US-523: the header lede, e.g. "As of the end of 31 Dec 2026: trades on
  // or before that day."
  $: lede = positionsLede();
  function positionsLede(): string {
    const heading = businessDateHeading("positions", data.businessDate);
    const sentence = heading.charAt(0).toUpperCase() + heading.slice(1);
    if (
      data.businessDate.mode === "date" &&
      data.businessDate.date !== null &&
      data.businessDate.tradeDateOperator === BUSINESS_DATE_OPERATOR
    ) {
      return `${sentence}: trades on or before that day.`;
    }
    return `${sentence}.`;
  }

  // Check if hideZeros is active
  let hideZeros = false;
  $: {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      hideZeros = urlParams.get("hideZeros") === "true";
    }
  }

  $: filteredPositions = (
    Array.isArray(data.positions) ? data.positions : [data.positions]
  ).filter((pos) => {
    if (!hideZeros) return true;
    if (!hasRequestedData) return true;

    // Check if all measures are zero
    const measures = data.requestData.measures || [];
    if (measures.length === 0) return true; // No measures to check

    // Check if every measure is zero (or effectively zero). An absent
    // measure is undefined, never zero, so its row stays (US-405).
    const allZeros = measures.every((m: string) => {
      const val = pos[m];
      return val === 0 || val === "0" || val === 0.0;
    });

    return !allZeros;
  });

  // US-393: "Look through ETFs" (?lookthrough=1). Turning it on or off
  // changes the request, so it reloads the data.
  $: lookthrough = data.lookthrough === true;

  function onLookthroughChange(event: Event) {
    const url = new URL(window.location.href);
    if ((event.currentTarget as HTMLInputElement).checked) {
      url.searchParams.set("lookthrough", "1");
    } else {
      url.searchParams.delete("lookthrough");
      url.searchParams.delete("combine");
      combine = false;
    }
    goto(url.pathname + url.search, { invalidateAll: true });
  }

  // Combine (?combine=1) is display only: it never reloads or changes the
  // request. It is off by default and kept in the URL like the sort.
  let combine =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("combine") === "1";

  $: blocker = data.metadata
    ? combineBlocker(data.metadata.fields, data.metadata.measures)
    : "To combine, choose fields and measures first.";

  function onCombineChange(event: Event) {
    combine = (event.currentTarget as HTMLInputElement).checked;
    const url = new URL(window.location.href);
    if (combine) url.searchParams.set("combine", "1");
    else url.searchParams.delete("combine");
    window.history.pushState({}, "", url.toString());
  }

  // The response's request-level warnings (errors_or_warnings), word for
  // word, once above the grid; each position's own warnings are badges in
  // the grid (US-405). A large book can carry one per security (e.g. stale
  // prices), so the rest fold away after the first few.
  const WARNINGS_SHOWN = 3;
  $: warnings = (data.warnings ?? []) as string[];

  $: displayPositions = combined(
    filteredPositions,
    lookthrough && combine && !blocker
  );

  // US-428: the strategy view (?view=strategy) is opt-in. It changes the
  // request (FetchPosition adds STRATEGY), so choosing it reloads the data.
  // Rows are grouped as shown, after Hide zeros and combine.
  $: strategyView = data.view === "strategy";
  $: strategyGroups =
    strategyView && data.strategyField != null
      ? groupByStrategy(displayPositions, data.strategyField)
      : null;

  function chooseView(next: "security" | "strategy") {
    if (next === (strategyView ? "strategy" : "security")) return;
    const url = new URL(window.location.href);
    if (next === "strategy") url.searchParams.set("view", "strategy");
    else url.searchParams.delete("view");
    goto(url.pathname + url.search, { invalidateAll: true });
  }

  function combined(rows: any[], on: boolean): any[] {
    const { requestData, metadata } = data;
    if (!on || !requestData || !metadata) return rows;
    return combineRows(
      rows,
      requestData.measures[metadata.measures.indexOf("DIRECTED_QUANTITY")],
      requestData.measures,
      matchKeys(metadata.fields, requestData.fields)
    );
  }
</script>

<ProPageHeader
  group="Holdings"
  title="Positions"
  {lede}
  backHref={portfolioId ? "/data/portfolios" : null}
  backLabel="Portfolios"
  headingId="positions-heading"
/>

<PositionSelect
  portfolioUniverse={data.portfolioUniverse ?? []}
  initialPortfolioId={data.portfolioId ?? ""}
  initialPortfolioName={data.portfolioName ?? ""}
  businessDate={data.businessDate}
>
  <svelte:fragment slot="toggles">
    <label class="lookthrough-check">
      <input
        type="checkbox"
        checked={lookthrough}
        on:change={onLookthroughChange}
      />
      Look through ETFs
    </label>
    {#if lookthrough}
      <label class="combine-check" class:disabled={!!blocker}>
        <input
          type="checkbox"
          checked={combine && !blocker}
          disabled={!!blocker}
          aria-describedby={blocker ? "combine-hint" : undefined}
          on:change={onCombineChange}
        />
        Combine direct and via-ETF holdings
      </label>
      {#if blocker}
        <span id="combine-hint" class="combine-hint">{blocker}</span>
      {/if}
    {/if}
    <span class="seg" role="group" aria-label="View">
      <button
        type="button"
        aria-pressed={!strategyView}
        on:click={() => chooseView("security")}>Security</button
      >
      <button
        type="button"
        aria-pressed={strategyView}
        on:click={() => chooseView("strategy")}>Strategy</button
      >
    </span>
  </svelte:fragment>
</PositionSelect>

{#if data.error}
  <div class="error-banner" role="alert">
    {data.error}
  </div>
{/if}

{#if warnings.length > 0}
  <div class="request-warning" role="status">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
      ><path
        d="M8 1.5L15 14H1z"
        fill="none"
        stroke="currentColor"
        stroke-width="1.4"
        stroke-linejoin="round"
      /><path d="M8 6v4" stroke="currentColor" stroke-width="1.6" /><circle
        cx="8"
        cy="12"
        r=".9"
        fill="currentColor"
      /></svg
    >
    <div class="warning-texts">
      {#each warnings.slice(0, WARNINGS_SHOWN) as warning}
        <p>{warning}</p>
      {/each}
      {#if warnings.length > WARNINGS_SHOWN}
        <details>
          <summary
            >{formatQuantity(warnings.length - WARNINGS_SHOWN)} more warnings</summary
          >
          {#each warnings.slice(WARNINGS_SHOWN) as warning}
            <p>{warning}</p>
          {/each}
        </details>
      {/if}
    </div>
  </div>
{/if}

{#if $navigating}
  <div class="loading-container">
    <div class="spinner" />
    <p>Loading positions…</p>
  </div>
{:else if hasRequestedData && filteredPositions.length === 0}
  <div class="empty-state">
    <p>No positions in this portfolio</p>
  </div>
{:else if hasRequestedData && strategyGroups}
  {#each strategyGroups as group, i (group.strategy)}
    <ProCard
      title={group.strategy}
      count="{formatQuantity(group.rows.length)} position{group.rows.length ===
      1
        ? ''
        : 's'}"
      headingId="strategy-group-{i}"
      scroll={false}
    >
      <Position
        positions={group.rows}
        requestData={data.requestData}
        metadata={data.metadata}
        unsupportedMeasures={data.unsupportedMeasures ?? []}
        onSortChange={handleSortChange}
        {lookthrough}
        totalRows={lookthrough ? group.rows : null}
        absentAsDash
        showPrice={data.priceUsed === true}
        warningsByPosition={data.warningsByPosition ?? null}
        warningLinks={false}
        bare
      />
    </ProCard>
  {/each}
{:else if hasRequestedData}
  <ProCard
    title="Results"
    count="{formatQuantity(
      displayPositions.length
    )} position{displayPositions.length === 1 ? '' : 's'}"
    headingId="positions-results"
    scroll={false}
  >
    <Position
      positions={displayPositions}
      requestData={data.requestData}
      metadata={data.metadata}
      unsupportedMeasures={data.unsupportedMeasures ?? []}
      onSortChange={handleSortChange}
      {lookthrough}
      totalRows={lookthrough ? filteredPositions : null}
      absentAsDash
      showPrice={data.priceUsed === true}
      warningsByPosition={data.warningsByPosition ?? null}
      warningLinks={false}
      pnlTotals={data.pnlTotals ?? null}
      bare
    />
  </ProCard>
{/if}

<style lang="scss">
  @import "../../../../style";

  .loading-container {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 4rem 1rem;
    // US-521: muted ink (the old #94a3b8 fails 4.5:1 on the page grey).
    color: var(--muted);
  }

  .spinner {
    width: 2.5rem;
    height: 2.5rem;
    border: 3px solid #334155;
    border-top-color: #3b82f6;
    border-radius: 50%;
    animation: spin 0.8s linear infinite;
    margin-bottom: 1rem;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .empty-state {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4rem 1rem;
    // US-521: muted ink (the old #94a3b8 fails 4.5:1 on the page grey).
    color: var(--muted);
    font-size: 1.1rem;
  }

  // US-523: the page's toggles sit in PositionSelect's toggles row; the
  // 18px boxes come from there. Look through ETFs is a tick box like the
  // rest (it was a switch); the handlers are unchanged.
  .lookthrough-check {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
  }

  // US-428: the Security | Strategy switch. The pressed side is ink, per
  // the US-523 design (it was accent blue).
  .seg {
    display: inline-flex;
    border: 1px solid #c9cfd8;
    border-radius: 8px;
    overflow: hidden;
    background: #fff;
    font-size: 14px;
    font-weight: 600;

    button {
      font: inherit;
      border: 0;
      background: #fff;
      color: #33404f;
      padding: 0 14px;
      min-height: 36px;
      display: inline-flex;
      align-items: center;
      cursor: pointer;

      & + button {
        border-left: 1px solid #c9cfd8;
      }

      &[aria-pressed="true"] {
        background: #0d1b2a;
        color: #fff;
      }

      &:focus-visible {
        outline: 2px solid #1e3a8a;
        outline-offset: -2px;
      }
    }
  }

  .combine-check {
    display: inline-flex;
    align-items: center;
    gap: 0.45rem;
    cursor: pointer;

    input {
      accent-color: #1d4ed8;
    }

    &.disabled {
      cursor: not-allowed;
      opacity: 0.6;
    }
  }

  .combine-hint {
    font-size: 0.85rem;
    opacity: 0.85;
    overflow-wrap: anywhere;
  }

  .request-warning {
    display: flex;
    align-items: flex-start;
    gap: 0.55rem;
    margin: 1rem;
    padding: 0.6rem 0.75rem;
    background: #fff8e6;
    border: 1px solid #e8c46a;
    color: #6b4a00;
    border-radius: 4px;
    font-size: 0.9rem;
    overflow-wrap: anywhere;

    svg {
      flex: none;
      margin-top: 2px;
    }

    .warning-texts {
      min-width: 0;

      p {
        margin: 0;
      }

      p + p,
      details {
        margin-top: 0.25rem;
      }
    }

    summary {
      cursor: pointer;
      text-decoration: underline;
    }
  }

  .error-banner {
    margin: 1rem;
    padding: 0.75rem 1rem;
    background-color: var(--error-bg);
    color: var(--error);
    border-radius: 4px;
    font-size: 0.9rem;
  }
</style>
