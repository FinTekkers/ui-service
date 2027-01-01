<script lang="ts">
  import {
    formatAmount,
    formatOptionMeasure,
    formatPercent,
    formatQuantity,
    formatRatioPercent,
  } from "$lib/formatUtils";
  import { onMount } from "svelte";
  import { MEASURES, optionMeasures } from "$lib/measureCatalog";
  import type { AbsenceReason } from "$lib/optionValuation";
  import {
    sortPositions as sortPositionsUtil,
    getSortIndicator,
    type SortDirection,
  } from "$lib/sortUtils";
  import { warningAnchor, type PositionWarning } from "$lib/positionWarnings";
  import type { PnlTotals } from "$lib/pnlTotals";
  import { badgeText, labelColumn, lineLabel } from "$lib/positionLookthrough";

  export let positions: any[] = [];
  export let requestData: any;
  export let metadata;
  // US-242: measures the catalog marks not implemented; their cells say so
  // rather than stay blank.
  export let unsupportedMeasures: string[] = [];
  export let onSortChange:
    | ((sortBy: string, sortDirection: "asc" | "desc") => void)
    | undefined = undefined;
  // US-392 (LM-585 P&L preview), wired to /data/positions by US-405. All
  // off by default. showPrice adds a "Price used" column from each row's
  // `price`; warningsByPosition adds a "Warnings" column of badges keyed by
  // each row's `rowId`, each naming the measures it is about; pnlTotals
  // replaces the total row's P&L cells and says what it excludes (other
  // totals, e.g. duration, stay); absentAsDash shows an absent measure as —
  // instead of formatting it.
  export let showPrice = false;
  export let warningsByPosition: Record<string, PositionWarning[]> | null =
    null;
  export let pnlTotals: PnlTotals | null = null;
  export let absentAsDash = false;
  // US-405: badges link to a warnings panel's entries (the preview has
  // one). Without a panel (/data/positions) a badge carries its message.
  export let warningLinks = true;
  // US-393 ("Look through ETFs"). Off by default, so the grid renders as
  // before. lookthrough adds the "via SPY" badges and the cash & other and
  // premium/discount labels, and the P&L total reads "n/a with
  // look-through". totalRows, when given, are the rows the totals sum: the
  // server's rows, not the combined ones shown.
  export let lookthrough = false;
  export let totalRows: any[] | null = null;
  // US-523: bare renders just the scrollable table, with no container and
  // no heading, for embedding in a Pro card (which owns the title). Off
  // by default: preview/positions-pnl and every other caller render as
  // before, names included.
  export let bare = false;

  let fields = metadata.fields;
  let measures = metadata.measures;
  const labelIndex = labelColumn(fields);

  // Sort state - PositionGrid uses numeric indices with isField flag
  let sortField: number | null = null; // Field/measure index in requestData
  let sortDirection: SortDirection = "asc";
  let isField: boolean = true; // true if sorting by field, false if by measure

  // Initialize sort state from URL parameters
  onMount(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const sortBy = urlParams.get("sortBy");
      const sortDir = urlParams.get("sortDirection") || "asc";

      if (sortBy) {
        // Find the field or measure index
        const fieldIndex = fields.findIndex((f: string) => f === sortBy);
        if (fieldIndex !== -1) {
          sortField = fieldIndex;
          isField = true;
          sortDirection = (
            sortDir === "desc" ? "desc" : "asc"
          ) as SortDirection;
        } else {
          const measureIndex = measures.findIndex((m: string) => m === sortBy);
          if (measureIndex !== -1) {
            sortField = measureIndex;
            isField = false;
            sortDirection = (
              sortDir === "desc" ? "desc" : "asc"
            ) as SortDirection;
          }
        }
      }
    }
  });

  // US-471: option columns (strike, expiry, call/put, status, and the
  // price date with Price used on) show only when some row is an option.
  // Other rows leave them empty.
  $: hasOptions = positions.some((p) => p && p.option);

  // Sorted positions (reactive) - using universal sort utility
  $: sortedPositions = sortPositionsUtil(
    positions,
    sortField,
    sortDirection,
    isField,
    requestData
  );

  function formatName(fieldName: string) {
    return fieldName
      .split("_")
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(" ");
  }

  function handleHeaderClick(fieldIndex: number, isFieldColumn: boolean) {
    // Use universal sort click handler logic
    if (sortField === fieldIndex && isField === isFieldColumn) {
      // Toggle direction if clicking the same column
      sortDirection = sortDirection === "asc" ? "desc" : "asc";
    } else {
      // New column, start with ascending
      sortField = fieldIndex;
      isField = isFieldColumn;
      sortDirection = "asc";
    }

    // Call callback with sort information
    if (onSortChange) {
      const sortByField = isFieldColumn
        ? fields[fieldIndex]
        : measures[fieldIndex];
      onSortChange(sortByField, sortDirection);
    }
  }

  function getSortIndicatorForColumn(
    fieldIndex: number,
    isFieldColumn: boolean
  ): string {
    if (sortField === fieldIndex && isField === isFieldColumn) {
      return getSortIndicator(sortField, fieldIndex, sortDirection);
    }
    return "";
  }

  // US-278: labels come from the ledger-models measure catalog.
  const catalogDisplayNames = new Map<string, string>(
    MEASURES.map((m) => [m.name, m.display_name])
  );

  // Headers for measures the catalog doesn't list yet; catalog labels win.
  const measureDisplayNames: Record<string, string> = {
    PROFIT_LOSS: "Unrealized P&L",
    PROFIT_LOSS_PERCENT: "P&L %",
    ACCRUED_INTEREST: "Accr. Int.",
    DIRTY_PRICE: "Dirty Price",
    CLEAN_PRICE: "Clean Price",
    CONVEXITY: "Convexity",
    MODIFIED_DURATION: "Mod. Duration",
    DV01: "DV01",
  };

  const bondOnlyMeasures = new Set([
    "ACCRUED_INTEREST",
    "DIRTY_PRICE",
    "CLEAN_PRICE",
    "CONVEXITY",
    "MODIFIED_DURATION",
    "DV01",
    "YIELD_TO_MATURITY",
  ]);

  function getMeasureDisplayName(measureName: string): string {
    return (
      catalogDisplayNames.get(measureName) ??
      (Object.prototype.hasOwnProperty.call(measureDisplayNames, measureName)
        ? measureDisplayNames[measureName]
        : formatName(measureName))
    );
  }

  // Summary row computations
  $: summary = (() => {
    const mvIdx = measures.indexOf("MARKET_VALUE");
    const plIdx = measures.indexOf("PROFIT_LOSS");
    const mdIdx = measures.indexOf("MODIFIED_DURATION");

    let totalMV: number | null = null;
    let totalPL: number | null = null;
    let weightedMD: number | null = null;

    if (mvIdx !== -1) {
      const mvKey = requestData.measures[mvIdx];
      let sum = 0;
      for (const p of totalRows ?? sortedPositions) {
        const v = parseFloat(p[mvKey]);
        if (!isNaN(v)) sum += v;
      }
      totalMV = sum;
    }

    if (plIdx !== -1) {
      const plKey = requestData.measures[plIdx];
      let sum = 0;
      for (const p of totalRows ?? sortedPositions) {
        const v = p[plKey];
        if (v != null && v !== "" && !isNaN(parseFloat(v)))
          sum += parseFloat(v);
      }
      totalPL = sum;
    }

    if (mvIdx !== -1 && mdIdx !== -1) {
      const mvKey = requestData.measures[mvIdx];
      const mdKey = requestData.measures[mdIdx];
      let weightedSum = 0;
      let totalWeight = 0;
      for (const p of totalRows ?? sortedPositions) {
        const mv = parseFloat(p[mvKey]);
        const md = parseFloat(p[mdKey]);
        if (!isNaN(mv) && !isNaN(md)) {
          weightedSum += mv * md;
          totalWeight += mv;
        }
      }
      if (totalWeight !== 0) weightedMD = weightedSum / totalWeight;
    }

    return { totalMV, totalPL, weightedMD, mvIdx, plIdx, mdIdx };
  })();

  // US-472: the catalog's option-only measures (greeks, DELTA_SHARES). Their
  // headers carry the catalog units, their values print by measure
  // (US-487: formatOptionMeasure), and an absent one shows the reason the
  // response gave.
  const optionUnits = new Map<string, string | null>(
    optionMeasures().map((m) => [m.name, m.units])
  );

  function reasonOf(position: any, measure: number): AbsenceReason | null {
    const reasons = position.reasons;
    return reasons && Object.prototype.hasOwnProperty.call(reasons, measure)
      ? reasons[measure]
      : null;
  }

  function isAbsent(value: any): boolean {
    return value == null || value === "";
  }

  function warningsOf(position: any): PositionWarning[] {
    if (!warningsByPosition || typeof position.rowId !== "string") return [];
    return Object.prototype.hasOwnProperty.call(
      warningsByPosition,
      position.rowId
    )
      ? warningsByPosition[position.rowId]
      : [];
  }

  /** `NO_PRICE · PROFIT_LOSS`, or just the code for a whole-position warning. */
  function badgeLabel(warning: PositionWarning): string {
    return warning.measures.length > 0
      ? `${warning.code} · ${warning.measures.join(", ")}`
      : warning.code;
  }

  function signClass(value: number | null): string {
    if (value === null) return "";
    return value > 0 ? "pnl-gain" : value < 0 ? "pnl-loss" : "";
  }

  function getPnlClass(measureName: string, value: any): string {
    if (
      measureName !== "PROFIT_LOSS" &&
      measureName !== "PROFIT_LOSS_PERCENT" &&
      measureName !== "REALIZED_PROFIT_LOSS"
    )
      return "";
    if (value == null || value === undefined || value === "") return "";
    const num = parseFloat(value);
    if (isNaN(num)) return "";
    if (num > 0) return "pnl-gain";
    if (num < 0) return "pnl-loss";
    return "";
  }
</script>

<div
  class={bare
    ? undefined
    : "portfolio_container mx-auto shadow px-10 py-7 my-4"}
>
  {#if !bare}
    <!-- US-428: the strategy view titles each group's grid with its strategy. -->
    <slot name="heading"
      ><h2 class="my-3 font-extrabold grid-title">Positions</h2></slot
    >
  {/if}
  <div
    class={bare
      ? "table-wrapper scroll pro-results"
      : "table-wrapper ft-table-scroll scroll"}
  >
    <table class={bare ? "pro-table" : "text-left"}>
      <thead class="border-b border-slate-400">
        <tr>
          {#each fields as field, fieldIndex}
            <th
              class="text-semibold px-4 py-2 table-width sortable-header"
              role="button"
              tabindex="0"
              on:click={() => handleHeaderClick(fieldIndex, true)}
              on:keydown={(e) =>
                e.key === "Enter" && handleHeaderClick(fieldIndex, true)}
            >
              {formatName(field)}
              {getSortIndicatorForColumn(fieldIndex, true)}
            </th>
          {/each}
          {#if hasOptions}
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Strike</th
            >
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Expiry</th
            >
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Call / put</th
            >
          {/if}
          {#each measures as measure, measureIndex}
            <th
              class="text-semibold px-4 py-2 table-width sortable-header num"
              role="button"
              tabindex="0"
              on:click={() => handleHeaderClick(measureIndex, false)}
              on:keydown={(e) =>
                e.key === "Enter" && handleHeaderClick(measureIndex, false)}
            >
              {getMeasureDisplayName(measure)}
              {getSortIndicatorForColumn(measureIndex, false)}
              {#if optionUnits.get(measure)}
                <span class="header-unit">{optionUnits.get(measure)}</span>
              {/if}
            </th>
          {/each}
          {#if hasOptions && showPrice}
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Price date</th
            >
          {/if}
          {#if hasOptions}
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Status</th
            >
          {/if}
          {#if showPrice}
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Price used</th
            >
          {/if}
          {#if warningsByPosition}
            <th class="text-semibold px-4 py-2 table-width" scope="col"
              >Warnings</th
            >
          {/if}
        </tr>
      </thead>
      <tbody>
        {#each sortedPositions as position}
          <tr class="table-row border-b border-slate-400">
            {#each requestData.fields as field, fieldIndex}
              <td class="table-cell px-4 py-2">
                {#if lookthrough && fieldIndex === labelIndex}
                  {#if lineLabel(position)}
                    <span class="line-label">{lineLabel(position)}</span>
                  {:else if position[field] == null || position[field] === ""}
                    {fields[fieldIndex] === "STRATEGY" ? "Unassigned" : "—"}
                  {:else}
                    {position[field]}
                  {/if}
                  {#if badgeText(position)}
                    <span class="via-badge" class:both={position._combined}
                      >{badgeText(position)}</span
                    >
                  {/if}
                {:else if position[field] == null || position[field] === ""}
                  {fields[fieldIndex] === "STRATEGY" ? "Unassigned" : "—"}
                {:else}
                  {position[field]}
                {/if}
              </td>
            {/each}
            {#if hasOptions}
              <td class="table-cell px-4 py-2 option-cell"
                >{position.option?.strike ?? ""}</td
              >
              <td class="table-cell px-4 py-2 option-cell"
                >{position.option?.expiry ?? ""}</td
              >
              <td class="table-cell px-4 py-2"
                >{position.option?.putCall ?? ""}</td
              >
            {/if}
            {#each requestData.measures as measure, i}
              <td
                class="table-cell px-4 py-2 num {getPnlClass(
                  measures[i],
                  position[measure]
                )}"
              >
                {#if unsupportedMeasures.includes(measures[i])}
                  <span class="not-supported">Not supported yet</span>
                {:else if optionUnits.has(measures[i])}
                  {@const reason = reasonOf(position, measure)}
                  {#if !isAbsent(position[measure])}
                    <span class="as-returned"
                      >{formatOptionMeasure(
                        measures[i],
                        position[measure]
                      )}</span
                    >
                  {:else if reason}
                    <span class="absence-reason"
                      >{reason.message ||
                        reason.code}{#if reason.message}{" "}<code
                          >{reason.code}</code
                        >{/if}</span
                    >
                  {:else}
                    <span class="no-reason">No reason returned</span>
                  {/if}
                {:else if position.option && measures[i] === "MARKET_VALUE" && isAbsent(position[measure])}
                  <!-- US-471: the ledger sent no value (e.g. an expired option): an empty cell, never 0 or a quote. -->
                {:else if absentAsDash && isAbsent(position[measure])}
                  &mdash;
                {:else if measures[i] === "PROFIT_LOSS" || measures[i] === "PROFIT_LOSS_PERCENT" || measures[i] === "REALIZED_PROFIT_LOSS"}
                  {#if position[measure] == null || position[measure] === undefined || position[measure] === ""}
                    &mdash;
                  {:else if measures[i] === "PROFIT_LOSS_PERCENT"}
                    {formatRatioPercent(position[measure])}
                  {:else}
                    {formatAmount(position[measure])}
                  {/if}
                {:else if bondOnlyMeasures.has(measures[i])}
                  {#if position[measure] == null || position[measure] === undefined || position[measure] === ""}
                    &mdash;
                  {:else if measures[i] === "YIELD_TO_MATURITY"}
                    {formatPercent(position[measure])}
                  {:else}
                    {Number(position[measure]).toFixed(4)}
                  {/if}
                {:else if measures[i] === "CURRENT_YIELD"}
                  {formatPercent(position[measure])}
                {:else if measures[i] === "DIRECTED_QUANTITY"}
                  {formatQuantity(position[measure])}
                {:else}
                  {formatAmount(position[measure])}
                {/if}
              </td>
            {/each}
            {#if hasOptions && showPrice}
              <td class="table-cell px-4 py-2 option-cell"
                >{position.option?.priceDate ?? ""}</td
              >
            {/if}
            {#if hasOptions}
              <td class="table-cell px-4 py-2 option-status"
                >{position.option?.status ?? ""}</td
              >
            {/if}
            {#if showPrice}
              <td class="table-cell px-4 py-2 price-used">
                {position.price ?? "—"}
              </td>
            {/if}
            {#if warningsByPosition}
              <td class="table-cell px-4 py-2 warnings-cell">
                {#each warningsOf(position) as warning}
                  {#if warningLinks}
                    <a
                      class="warning-badge"
                      data-code={warning.code}
                      title={warning.message || undefined}
                      href="#{warningAnchor(position.rowId, warning.code)}"
                      >{badgeLabel(warning)}</a
                    >
                  {:else}
                    <span
                      class="warning-badge"
                      data-code={warning.code}
                      title={warning.message || undefined}
                      >{badgeLabel(warning)}{#if warning.message}<span
                          class="sr-only">: {warning.message}</span
                        >{/if}</span
                    >
                  {/if}
                {/each}
              </td>
            {/if}
          </tr>
        {/each}
        {#if sortedPositions.length > 0}
          <tr class="summary-row border-t-2 border-slate-500">
            {#each requestData.fields as field, fieldIndex}
              <td class="table-cell px-4 py-2">
                {#if fieldIndex === 0}
                  <strong>Portfolio Total</strong>
                  {#if pnlTotals && pnlTotals.excluded > 0}
                    <span class="excludes"
                      >excludes {formatQuantity(pnlTotals.excluded)} · {pnlTotals.excludedLabels.join(
                        ", "
                      )}</span
                    >
                  {/if}
                {:else}
                  —
                {/if}
              </td>
            {/each}
            {#if hasOptions}
              <td class="table-cell px-4 py-2" />
              <td class="table-cell px-4 py-2" />
              <td class="table-cell px-4 py-2" />
            {/if}
            {#each requestData.measures as measure, i}
              <td class="table-cell px-4 py-2 num">
                {#if pnlTotals}
                  {#if measures[i] === "MARKET_VALUE" && pnlTotals.marketValueRows === 0}
                    —
                  {:else if measures[i] === "PROFIT_LOSS" && pnlTotals.included === 0}
                    —
                  {:else if measures[i] === "MARKET_VALUE"}
                    <strong>{formatAmount(pnlTotals.marketValue)}</strong>
                  {:else if measures[i] === "PROFIT_LOSS"}
                    <strong class={signClass(pnlTotals.unrealised)}
                      >{formatAmount(pnlTotals.unrealised)}</strong
                    >
                  {:else if measures[i] === "PROFIT_LOSS_PERCENT" && pnlTotals.pnlPercent !== null}
                    <strong class={signClass(pnlTotals.pnlPercent)}
                      >{formatRatioPercent(pnlTotals.pnlPercent)}</strong
                    >
                  {:else if measures[i] === "REALIZED_PROFIT_LOSS" && pnlTotals.realised !== null}
                    <strong class={signClass(pnlTotals.realised)}
                      >{formatAmount(pnlTotals.realised)}</strong
                    >
                  {:else if measures[i] === "MODIFIED_DURATION" && summary.weightedMD !== null}
                    <strong>{summary.weightedMD.toFixed(4)}</strong>
                  {:else}
                    —
                  {/if}
                {:else if lookthrough && measures[i] === "PROFIT_LOSS"}
                  <span class="na">n/a with look-through</span>
                {:else if measures[i] === "MARKET_VALUE" && summary.totalMV !== null}
                  <strong>{formatAmount(summary.totalMV)}</strong>
                {:else if measures[i] === "PROFIT_LOSS" && summary.totalPL !== null}
                  <strong
                    class={summary.totalPL > 0
                      ? "pnl-gain"
                      : summary.totalPL < 0
                      ? "pnl-loss"
                      : ""}>{formatAmount(summary.totalPL)}</strong
                  >
                {:else if measures[i] === "MODIFIED_DURATION" && summary.weightedMD !== null}
                  <strong>{summary.weightedMD.toFixed(4)}</strong>
                {:else}
                  —
                {/if}
              </td>
            {/each}
            {#if hasOptions && showPrice}
              <td class="table-cell px-4 py-2" />
            {/if}
            {#if hasOptions}
              <td class="table-cell px-4 py-2" />
            {/if}
            {#if showPrice}
              <td class="table-cell px-4 py-2" />
            {/if}
            {#if warningsByPosition}
              <td class="table-cell px-4 py-2" />
            {/if}
          </tr>
        {/if}
      </tbody>
    </table>
  </div>
</div>

<style lang="scss">
  @import "../../styles/grid-table";

  // US-523: inside a Pro card (bare) the card owns the border and radius,
  // and the table takes the card's pro-table type so headers and cells
  // line up with the other Pro tables. The old width and slate row lines
  // are neutralised here; the default keeps every class, so
  // preview/positions-pnl renders as before.
  .pro-results {
    border: 0;
    border-radius: 0;
  }

  .pro-results .table-width {
    width: auto;
  }

  .pro-results thead,
  .pro-results tr {
    border: none;
  }

  // US-526: the default grid title at the Pro card-title size (19px):
  // the old 36px stood taller than the page title on the preview.
  .grid-title {
    font-size: 19px;
    letter-spacing: -0.01em;
    overflow-wrap: anywhere;
  }

  // US-521: .ft-table-scroll (src/styles/_pro.scss) owns sideways scroll
  // inside this card; the page never scrolls sideways.
  .table-wrapper {
    width: 100%;
  }

  table {
    width: max-content;
    min-width: 100%;
  }

  th,
  td {
    white-space: nowrap;
    min-width: 120px;
  }

  .summary-row {
    font-weight: bold;
    // US-521: neutral tint (was a teal tint).
    background-color: rgba(13, 27, 42, 0.05);
  }

  .sortable-header {
    cursor: pointer;
    user-select: none;
    transition: background-color 0.2s;

    &:hover {
      background-color: rgba(0, 0, 0, 0.05);
    }

    &:focus {
      outline: 2px solid #3b82f6;
      outline-offset: -2px;
    }
  }

  .price-used {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  .option-cell {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  // US-471: a long status ("underlier close missing for …") wraps rather
  // than widen the grid.
  .option-status {
    white-space: normal;
    overflow-wrap: anywhere;
    max-width: 320px;
  }

  .excludes {
    display: block;
    font-weight: 400;
    font-size: 0.85em;
    opacity: 0.85;
    white-space: normal;
  }

  // US-405: a row's badges wrap rather than widen the grid.
  .warnings-cell {
    white-space: normal;
    overflow-wrap: anywhere;
    max-width: 320px;
  }

  // The approved US-392 canvas's warning colours.
  .warning-badge {
    display: inline-block;
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 0.75rem;
    padding: 1px 6px;
    margin: 0 4px 2px 0;
    border-radius: 3px;
    border: 1px solid #f0c36d;
    background: #fff7e6;
    color: #7a4b00;
    text-decoration: none;

    &:hover,
    &:focus-visible {
      text-decoration: underline;
    }
  }

  // The approved US-393 canvas's badge colours, on the --accent token.
  .via-badge {
    display: inline-block;
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 0.75rem;
    line-height: 1;
    padding: 3px 6px;
    margin-left: 8px;
    border-radius: 3px;
    border: 1px solid #bfd0f6;
    background: #eef3fe;
    color: #1d4ed8;
    white-space: nowrap;

    &.both {
      border-color: #dde1e7;
      background: #f2f4f7;
      color: #4a5565;
    }
  }

  .line-label {
    font-weight: 600;
  }

  .na {
    font-weight: 400;
    font-size: 0.9em;
    opacity: 0.85;
  }

  // US-472: an option column's catalog units, under its label.
  .header-unit {
    display: block;
    max-width: 220px;
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 0.7rem;
    font-weight: 400;
    white-space: normal;
    opacity: 0.8;
  }

  .as-returned {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  .absence-reason {
    display: block;
    max-width: 220px;
    font-size: 0.8rem;
    white-space: normal;
    overflow-wrap: anywhere;
    opacity: 0.85;

    code {
      display: block;
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 0.7rem;
    }
  }

  // US-521: muted ink (was #94a3b8, unreadable on white).
  .no-reason {
    font-size: 0.8rem;
    font-style: italic;
    color: var(--muted);
  }

  .not-supported {
    color: var(--muted);
    font-style: italic;
  }

  // US-521: gain/loss ink at 4.5:1 or better on white (text-green-600
  // read 3.3:1).
  .pnl-gain {
    color: var(--gain);
  }

  .pnl-loss {
    color: var(--error);
  }
</style>
