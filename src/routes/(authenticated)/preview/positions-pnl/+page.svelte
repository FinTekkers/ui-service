<script lang="ts">
  /**
   * US-392: positions with P&L from hard-coded LM-585 fixtures. Sample data
   * only: this route has no load, and nothing here calls a service.
   */
  import PositionGrid from "../../../../components/widgets/PositionGrid.svelte";
  import {
    AS_OF,
    gridShape,
    pnlInput,
    rowLabel,
    taxLotResponse,
    toPreviewRows,
    transactionResponse,
    type PreviewViewName,
  } from "$lib/preview/positionsPnlFixtures";
  import {
    PORTFOLIO_KEY,
    warningAnchor,
    warningsByPosition,
  } from "$lib/positionWarnings";
  import { pnlTotals } from "$lib/pnlTotals";

  const VIEWS: PreviewViewName[] = ["TAX_LOT", "TRANSACTION"];

  function buildView(name: PreviewViewName) {
    const response =
      name === "TAX_LOT" ? taxLotResponse() : transactionResponse();
    const rows = toPreviewRows(response, name);
    const warnings = warningsByPosition(
      response,
      rows.map((r) => r.rowId)
    );
    const panel = [
      ...rows.map((row) => ({ id: row.rowId, label: rowLabel(row) })),
      { id: PORTFOLIO_KEY, label: "Portfolio" },
    ].flatMap(({ id, label }) =>
      (Object.prototype.hasOwnProperty.call(warnings, id)
        ? warnings[id]
        : []
      ).map((w) => ({ ...w, label, anchor: warningAnchor(id, w.code) }))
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

<div class="preview-page">
  <div role="note" class="preview-banner">Preview · sample data, not live</div>
  <p class="banner-sub">
    Hard-coded fixtures. Nothing on this page comes from the ledger.
  </p>

  <p class="eyebrow">Preview</p>
  <h1>Preview · Positions with P&amp;L</h1>
  <p class="lede">
    Positions with unrealized and realized P&amp;L, the price each value used,
    and the warnings behind any gap. Fixture data built with the ledger-models
    P&amp;L types.
  </p>

  <div class="controls">
    <span class="as-of">As of {AS_OF} · Sample portfolio</span>
    <div class="toggle" role="group" aria-label="Position view">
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
      showPriceUsed
      absentAsDash
      warningsByPosition={current.warnings}
      pnlTotals={current.totals}
    />
  {/key}

  <section class="warnings" aria-label="Warnings">
    <h2 class="section-title">
      Warnings <span class="meta"
        >{current.panel.length} · from errors_or_warnings</span
      >
    </h2>
    {#if current.panel.length === 0}
      <p class="empty">No warnings in this view.</p>
    {:else}
      <ul>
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
  </section>
</div>

<style lang="scss">
  // Tokens from src/lib/styles/ft-theme.css and the approved US-392 canvas.
  // The canvas's light page (--bg, --ink), so the tokens below keep their
  // contrast on the signed-in shell's teal content area.
  .preview-page {
    margin: 1rem;
    padding: 1.5rem;
    border-radius: 6px;
    background: #f5f6f8;
    color: #0d1b2a;
  }

  .preview-banner {
    background: #fff7e6;
    border: 1px solid #f0c36d;
    color: #7a4b00;
    padding: 10px 14px;
    border-radius: 4px;
    font-weight: 600;
  }

  .banner-sub {
    color: #7a4b00;
    margin: 4px 0 20px;
    font-size: 0.875rem;
  }

  .eyebrow {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 12px;
    color: #1d4ed8;
    margin: 0 0 6px;
  }

  h1 {
    font-size: 28px;
    line-height: 1.2;
    margin: 0 0 8px;
    font-weight: 600;
  }

  .lede {
    color: #4a5565;
    max-width: 760px;
    margin: 0 0 18px;
  }

  .controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .as-of,
  .meta,
  .measure {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 12px;
    color: #4a5565;
  }

  .toggle {
    display: inline-flex;
    border: 1px solid #dde1e7;
    border-radius: 4px;
    overflow: hidden;
    background: #fff;

    button {
      font-family: "IBM Plex Mono", ui-monospace, monospace;
      font-size: 12px;
      letter-spacing: 0.04em;
      background: #fff;
      color: #4a5565;
      padding: 7px 14px;

      & + button {
        border-left: 1px solid #dde1e7;
      }

      &[aria-pressed="true"] {
        background: #1d4ed8;
        color: #fff;
      }

      &:focus-visible {
        outline: 2px solid #1e3a8a;
        outline-offset: -2px;
      }
    }
  }

  .warnings {
    background: #fff;
    border: 1px solid #dde1e7;
    border-radius: 4px;
    margin-top: 16px;

    .section-title {
      font-size: 16px;
      font-weight: 600;
      margin: 0;
      padding: 12px 16px;
      border-bottom: 1px solid #dde1e7;
    }

    ul {
      list-style: none;
      margin: 0;
      padding: 0;
    }

    li {
      display: grid;
      grid-template-columns: 190px 1fr;
      gap: 4px 16px;
      padding: 10px 16px;
      border-bottom: 1px solid #dde1e7;
      overflow-wrap: anywhere;

      &:last-child {
        border-bottom: 0;
      }
    }

    .empty {
      padding: 10px 16px;
      margin: 0;
      color: #4a5565;
    }
  }

  .badge {
    justify-self: start;
    font-family: "IBM Plex Mono", ui-monospace, monospace;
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
    .preview-page {
      margin: 0.5rem;
      padding: 1rem;
    }

    h1 {
      font-size: 22px;
    }

    .warnings li {
      grid-template-columns: 1fr;
    }

    .msg {
      grid-column: 1;
    }
  }
</style>
