<script lang="ts">
  /**
   * US-392: positions with P&L from hard-coded LM-585 fixtures. Sample data
   * only: this route has no load, and nothing here calls a service.
   */
  import PositionGrid from "../../../../components/widgets/PositionGrid.svelte";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import {
    AS_OF,
    gridShape,
    pnlInput,
    previewRows,
    rowLabel,
    type PreviewViewName,
  } from "$lib/preview/positionsPnlFixtures";
  import { warningAnchor, warningsByPosition } from "$lib/positionWarnings";
  import { pnlTotals } from "$lib/pnlTotals";

  const VIEWS: PreviewViewName[] = ["TAX_LOT", "TRANSACTION"];

  function buildView(name: PreviewViewName) {
    const rows = previewRows(name);
    const warnings = warningsByPosition(rows);
    const panel = rows.flatMap((row) =>
      (Object.prototype.hasOwnProperty.call(warnings, row.rowId)
        ? warnings[row.rowId]
        : []
      ).map((w) => ({
        ...w,
        label: rowLabel(row),
        anchor: warningAnchor(row.rowId, w.code),
      }))
    );
    return {
      ...gridShape(name),
      rows,
      warnings,
      panel,
      totals: pnlTotals(rows.map(pnlInput)),
    };
  }

  const views = {
    TAX_LOT: buildView("TAX_LOT"),
    TRANSACTION: buildView("TRANSACTION"),
  };

  let view: PreviewViewName = "TAX_LOT";
  $: current = views[view];
</script>

<svelte:head>
  <title>Preview · Positions with P&L</title>
</svelte:head>

<div role="note" class="preview-banner">Preview · sample data, not live</div>
<p class="banner-sub">
  Hard-coded fixtures. Nothing on this page comes from the ledger.
</p>

<ProPageHeader
  group="Preview"
  title="Preview · Positions with P&L"
  lede="Positions with unrealized and realized P&L, the price each value used, and the warnings behind any gap. Fixture data built with the ledger-models P&L types."
/>

<div class="controls">
  <span class="as-of">As of {AS_OF} · Sample portfolio</span>
  <div class="pro-seg" role="group" aria-label="Position view">
    {#each VIEWS as name}
      <button
        type="button"
        aria-pressed={view === name}
        on:click={() => (view = name)}>{name}</button
      >
    {/each}
  </div>
</div>

{#key view}
  <PositionGrid
    positions={current.rows}
    requestData={current.requestData}
    metadata={current.metadata}
    showPrice
    absentAsDash
    warningsByPosition={current.warnings}
    pnlTotals={current.totals}
  />
{/key}

<ProCard
  title="Warnings"
  count="{current.panel.length} · from errors_or_warnings"
  headingId="preview-warnings"
  scroll={false}
>
  {#if current.panel.length === 0}
    <p class="empty">No warnings in this view.</p>
  {:else}
    <ul class="warning-list">
      {#each current.panel as warning}
        <li id={warning.anchor}>
          <span class="badge" data-code={warning.code}>{warning.code}</span>
          <span>
            <span class="where">{warning.label}</span>
            <span class="measure">{warning.measures.join(", ")}</span>
          </span>
          <span class="msg">{warning.message}</span>
        </li>
      {/each}
    </ul>
  {/if}
</ProCard>

<style lang="scss">
  // US-526: the header, switch and warnings card are shared now; only the
  // sample-data banner, the controls row and the warning rows keep rules.
  .preview-banner {
    background: #fff7e6;
    border: 1px solid #f0c36d;
    color: #7a4b00;
    padding: 10px 14px;
    border-radius: 4px;
    font-weight: 600;
    margin-bottom: 4px;
  }

  .banner-sub {
    color: #7a4b00;
    margin: 0 0 20px;
    font-size: 0.875rem;
  }

  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    margin-bottom: 16px;
  }

  .as-of,
  .measure {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
  }

  .warning-list {
    list-style: none;
    margin: 0;
    padding: 4px 16px 20px;
  }

  .warning-list li {
    display: grid;
    grid-template-columns: 190px 1fr;
    gap: 4px 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--line);
    overflow-wrap: anywhere;

    &:last-child {
      border-bottom: 0;
    }
  }

  .empty {
    padding: 4px 16px 20px;
    margin: 0;
    color: var(--muted);
  }

  .badge {
    justify-self: start;
    font-family: var(--mono);
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 3px;
    border: 1px solid #f0c36d;
    background: #fff7e6;
    color: #7a4b00;
  }

  .where {
    font-weight: 600;
  }

  .msg {
    grid-column: 2;
  }

  @media (max-width: 640px) {
    .warning-list li {
      grid-template-columns: 1fr;
    }

    .msg {
      grid-column: 1;
    }
  }
</style>
