<script lang="ts">
  import fieldsData from "$lib/data/fields.json";
  import {
    DEFAULT_EXPANDED_NODE,
    MEASURES,
    measureByName,
  } from "$lib/measureCatalog";
  import MeasureProductMatrix from "../../../../components/catalog/MeasureProductMatrix.svelte";
  import MeasureDetailPanel from "../../../../components/catalog/MeasureDetailPanel.svelte";

  export let data: import("./$types").PageData;

  let activeTab: "measures" | "fields" = "measures";
  // US-297: Measures tab view, and the measure shown in the detail panel.
  let measureView: "list" | "product" = "list";
  let selectedMeasure: string | null = null;
  $: selectedDetail = selectedMeasure
    ? measureByName(selectedMeasure) ?? null
    : null;
  let searchQuery = "";
  let selectedCategory = "";

  $: measureCategories = [
    ...new Set(
      MEASURES.filter((m) => m.category !== "sentinel").map((m) => m.category)
    ),
  ].sort();
  $: fieldCategories = [
    ...new Set(
      fieldsData.fields
        .filter((f) => f.category !== "sentinel")
        .map((f) => f.category)
    ),
  ].sort();
  $: categories =
    activeTab === "measures" ? measureCategories : fieldCategories;

  function switchTab(tab: "measures" | "fields") {
    activeTab = tab;
    selectedCategory = "";
    searchQuery = "";
  }

  $: filteredMeasures = MEASURES.filter((m) => m.category !== "sentinel")
    .filter((m) => !selectedCategory || m.category === selectedCategory)
    .filter((m) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        m.display_name.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.name.toLowerCase().includes(q) ||
        (m.formula && m.formula.toLowerCase().includes(q))
      );
    });

  $: filteredFields = fieldsData.fields
    .filter((f) => f.category !== "sentinel")
    .filter((f) => !selectedCategory || f.category === selectedCategory)
    .filter((f) => {
      if (!searchQuery) return true;
      const q = searchQuery.toLowerCase();
      return (
        f.display_name.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.name.toLowerCase().includes(q)
      );
    });

  $: groupedMeasures = groupBy(filteredMeasures, (m) => m.category);
  $: groupedFields = groupBy(filteredFields, (f) => f.category);

  function groupBy<T>(
    items: T[],
    keyFn: (item: T) => string
  ): Record<string, T[]> {
    const groups: Record<string, T[]> = {};
    for (const item of items) {
      const key = keyFn(item);
      (groups[key] ??= []).push(item);
    }
    return groups;
  }

  function formatCategory(cat: string): string {
    return cat.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function formatAppliesTo(items: string[]): string {
    return items
      .map((s) => s.replace(/_SECURITY/g, "").replace(/_/g, " "))
      .join(", ");
  }

  let expandedMeasure: string | null = null;
  let expandedField: string | null = null;

  function toggleMeasure(name: string) {
    expandedMeasure = expandedMeasure === name ? null : name;
  }
  function toggleField(name: string) {
    expandedField = expandedField === name ? null : name;
  }
</script>

<div class="portfolio_container px-10 py-7">
  <h2 class="text-3xl font-extrabold my-3">Data Catalog</h2>

  <!-- Tab bar — same pattern as calculators page -->
  <div class="tab-bar">
    <button
      class="tab-btn"
      class:active={activeTab === "measures"}
      on:click={() => switchTab("measures")}
    >
      Measures ({MEASURES.length})
    </button>
    <button
      class="tab-btn"
      class:active={activeTab === "fields"}
      on:click={() => switchTab("fields")}
    >
      Fields ({fieldsData.fields.length - 1})
    </button>
  </div>

  <!-- Filters row -->
  <div class="filter-row">
    <input
      type="text"
      class="filter-input"
      placeholder="Search {activeTab}..."
      bind:value={searchQuery}
    />
    <select class="filter-input filter-select" bind:value={selectedCategory}>
      <option value="">All Categories</option>
      {#each categories as cat}
        <option value={cat}>{formatCategory(cat)}</option>
      {/each}
    </select>
  </div>

  {#if activeTab === "measures"}
    <div class="view-toggle" role="group" aria-label="Measures view">
      <button
        type="button"
        class="view-btn"
        aria-pressed={measureView === "list"}
        on:click={() => (measureView = "list")}>List</button
      >
      <button
        type="button"
        class="view-btn"
        aria-pressed={measureView === "product"}
        on:click={() => (measureView = "product")}>By product type</button
      >
    </div>
  {/if}

  <!-- US-297: By product type view -->
  {#if activeTab === "measures" && measureView === "product"}
    <div class="product-view">
      <div class="matrix-pane">
        {#if filteredMeasures.length > 0}
          <MeasureProductMatrix
            measures={filteredMeasures}
            selected={selectedMeasure}
            initiallyExpanded={[DEFAULT_EXPANDED_NODE]}
            on:select={(e) => (selectedMeasure = e.detail.name)}
          />
        {:else}
          <p class="empty-msg">No measures match your search.</p>
        {/if}
      </div>
      <MeasureDetailPanel
        measure={selectedDetail}
        on:select={(e) => (selectedMeasure = e.detail.name)}
      />
    </div>
  {/if}

  <!-- Measures view -->
  {#if activeTab === "measures" && measureView === "list"}
    {#each Object.entries(groupedMeasures) as [category, measures]}
      <h3 class="group-label">{formatCategory(category)}</h3>
      <div class="table-wrapper">
        <table class="text-left">
          <thead class="border-b border-slate-400">
            <tr>
              <th class="text-semibold px-4 py-2">Measure</th>
              <th class="text-semibold px-4 py-2">Applies To</th>
              <th class="text-semibold px-4 py-2">Units</th>
              <th class="text-semibold px-4 py-2">Description</th>
            </tr>
          </thead>
          <tbody>
            {#each measures as m}
              <tr
                class="table-row border-b border-slate-400 clickable-row"
                on:click={() => toggleMeasure(m.name)}
              >
                <td class="table-cell px-4 py-2 name-cell">
                  <strong>{m.display_name}</strong>
                  {#if !m.implemented}<span class="badge-planned">Planned</span
                    >{/if}
                  <br /><span class="mono-sub">{m.name}</span>
                </td>
                <td class="table-cell px-4 py-2"
                  >{formatAppliesTo(m.applies_to)}</td
                >
                <td class="table-cell px-4 py-2 units-cell">{m.units ?? "—"}</td
                >
                <td class="table-cell px-4 py-2">{m.description}</td>
              </tr>
              {#if expandedMeasure === m.name}
                <tr class="detail-row">
                  <td class="table-cell px-4 py-2" colspan="4">
                    {#if m.formula}
                      <div class="detail-block">
                        <span class="detail-label">Formula:</span>
                        <code class="detail-code">{m.formula}</code>
                      </div>
                    {/if}
                    {#if m.model_assumptions && m.model_assumptions.length > 0}
                      <div class="detail-block">
                        <span class="detail-label">Model Assumptions:</span>
                        <ul class="detail-list">
                          {#each m.model_assumptions as assumption}
                            <li>{assumption}</li>
                          {/each}
                        </ul>
                      </div>
                    {/if}
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {/each}

    {#if filteredMeasures.length === 0}
      <p class="empty-msg">No measures match your search.</p>
    {/if}
  {/if}

  <!-- Fields view -->
  {#if activeTab === "fields"}
    {#each Object.entries(groupedFields) as [category, fields]}
      <h3 class="group-label">{formatCategory(category)}</h3>
      <div class="table-wrapper">
        <table class="text-left">
          <thead class="border-b border-slate-400">
            <tr>
              <th class="text-semibold px-4 py-2">Field</th>
              <th class="text-semibold px-4 py-2">Data Type</th>
              <th class="text-semibold px-4 py-2">Applies To</th>
              <th class="text-semibold px-4 py-2">Description</th>
            </tr>
          </thead>
          <tbody>
            {#each fields as f}
              <tr class="table-row border-b border-slate-400">
                <td class="table-cell px-4 py-2 name-cell">
                  <strong>{f.display_name}</strong>
                  <br /><span class="mono-sub">{f.name}</span>
                </td>
                <td class="table-cell px-4 py-2">{f.data_type ?? "—"}</td>
                <td class="table-cell px-4 py-2">{f.applies_to.join(", ")}</td>
                <td class="table-cell px-4 py-2">{f.description}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/each}

    {#if filteredFields.length === 0}
      <p class="empty-msg">No fields match your search.</p>
    {/if}
  {/if}
</div>

<style lang="scss">
  @import "../../../../styles/grid-table";

  /* Tab bar — matches calculators page exactly */
  .tab-bar {
    display: flex;
    gap: 0.25rem;
    border-bottom: 2px solid var(--line);
    margin-bottom: 16px;
  }

  .tab-btn {
    padding: 8px 20px;
    background: none;
    border: none;
    border-bottom: 3px solid transparent;
    margin-bottom: -2px;
    font-size: 0.9rem;
    font-weight: 500;
    // US-521: muted ink, no opacity wash (opacity 0.7 read 4.23:1).
    color: var(--muted);
    cursor: pointer;
    transition: all 0.15s;

    &.active {
      color: var(--accent);
      border-bottom-color: var(--accent);
      font-weight: 700;
    }
  }

  /* Filter row */
  .filter-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    margin-bottom: 16px;
  }

  // US-521: control fill, border, height and text come from ft-form.css.
  .filter-input {
    box-sizing: border-box;
    min-width: 0;

    &::placeholder {
      color: var(--muted);
    }
  }

  .filter-select {
    flex: 0 1 200px;
  }

  .filter-input:not(.filter-select) {
    flex: 1 1 14rem;
    max-width: 320px;
  }

  /* Category group heading */
  .group-label {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--accent);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin: 20px 0 4px 0;
  }

  /* Table wrapper — matches SecurityGrid. No overflow-x: page-level
     wrapper owns scrolling (second-brain#223). */
  .table-wrapper {
    width: 100%;
    margin-bottom: 8px;
  }

  /* Use _pro.scss's th/td styles as-is. Only add minor overrides: */
  td {
    vertical-align: top;
    white-space: normal;
  }

  .name-cell {
    min-width: 160px;
    white-space: nowrap;
  }

  .units-cell {
    font-size: 0.8rem;
    color: var(--muted);
  }

  .mono-sub {
    font-size: 0.7rem;
    color: var(--muted);
    font-family: monospace;
  }

  .badge-planned {
    display: inline-block;
    font-size: 0.65rem;
    padding: 1px 6px;
    border-radius: 3px;
    background-color: var(--error-bg);
    color: var(--error);
    margin-left: 6px;
    vertical-align: middle;
  }

  .clickable-row {
    cursor: pointer;
  }

  /* Expanded detail row */
  .detail-row td {
    background-color: #f8f9fb;
    border-bottom: 1px solid var(--line);
  }

  .detail-block {
    margin-bottom: 8px;
    &:last-child {
      margin-bottom: 0;
    }
  }

  .detail-label {
    font-size: 0.75rem;
    font-weight: 700;
    color: var(--muted);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .detail-code {
    display: block;
    font-size: 0.8rem;
    color: var(--ink);
    background: #ffffff;
    border: 1px solid var(--line);
    padding: 6px 10px;
    border-radius: 3px;
    margin-top: 4px;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .detail-list {
    margin: 4px 0 0 0;
    padding-left: 1.2em;
    list-style: disc;

    li {
      font-size: 0.8rem;
      margin-bottom: 2px;
    }
  }

  /* US-297: List / By product type toggle */
  .view-toggle {
    display: inline-flex;
    border: 1px solid var(--control-line);
    border-radius: 8px;
    overflow: hidden;
    margin-bottom: 12px;
    background-color: #ffffff;
  }

  .view-btn {
    padding: 6px 14px;
    background: none;
    border: none;
    font-size: 0.85rem;
    color: var(--body);
    cursor: pointer;

    &[aria-pressed="true"] {
      background-color: var(--accent);
      color: #ffffff;
      font-weight: 700;
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: -2px;
    }
  }

  .product-view {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(260px, 340px);
    gap: 16px;
    align-items: start;
  }

  .matrix-pane {
    min-width: 0;
  }

  @media (max-width: 768px) {
    .product-view {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .empty-msg {
    color: var(--muted);
    font-size: 0.875rem;
    padding: 2rem 0;
    text-align: center;
  }

  // US-523: below 900px each measure or field is a stacked block instead
  // of a table row — style rules only, the markup is untouched. Order:
  // name and code, then Applies to, units or data type, then the
  // description at full width. Measures rows carry .clickable-row, so the
  // fields rows (without it) swap their middle cells into the same order.
  @media (max-width: 899px) {
    .table-wrapper thead {
      display: none;
    }

    .table-wrapper table,
    .table-wrapper tbody,
    .table-wrapper tr.detail-row,
    .table-wrapper tr.detail-row td {
      display: block;
      width: auto;
    }

    .table-wrapper tr.clickable-row,
    .table-wrapper tr.table-row:not(.clickable-row) {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 12px 0;
      border-bottom: 1px solid var(--line);
    }

    .table-wrapper td {
      display: block;
      min-width: 0;
      border: none;
      padding: 2px 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }

    .table-wrapper .name-cell {
      white-space: normal;
      min-width: 0;
    }

    // Fields rows list Data Type before Applies To; show Applies To first.
    .table-wrapper tr.table-row:not(.clickable-row) > td:nth-child(2) {
      order: 3;
    }

    .table-wrapper tr.table-row:not(.clickable-row) > td:nth-child(3) {
      order: 2;
    }

    // Small labels for the middle cells, which lost their column heads.
    .table-wrapper tr.clickable-row > td:nth-child(2)::before,
    .table-wrapper tr.table-row:not(.clickable-row) > td:nth-child(3)::before {
      content: "Applies to: ";
      font-family: var(--mono);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }

    .table-wrapper tr.clickable-row > td:nth-child(3)::before {
      content: "Units: ";
      font-family: var(--mono);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }

    .table-wrapper tr.table-row:not(.clickable-row) > td:nth-child(2)::before {
      content: "Data type: ";
      font-family: var(--mono);
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }
  }
</style>
