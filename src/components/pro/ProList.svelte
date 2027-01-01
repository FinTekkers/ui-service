<!-- US-524: the pro pages' shared results list, built on item 3's ProCard
     (never a second card). It draws the "Results" title, the full count, a
     pro-table with click-to-sort headers, a quiet Delete cell per row, and
     "Show 100 more" while rows remain. The window is cut after sorting, so
     the button keeps the order; it shows the first 100 again when `rows`
     changes. A `rowHref` makes rows open their page (securities); without
     one rows are inert (transactions). Svelte 3 has no component generics,
     so the boundary takes rows as unknown and columns as ProColumn<unknown>
     (bivariant by method shorthand); each caller keeps its own row type. -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { createEventDispatcher } from "svelte";
  import ProCard from "./ProCard.svelte";
  import ShowMore from "./ShowMore.svelte";
  import {
    ROW_STEP,
    countText,
    showMore,
    windowRows,
    type ProColumn,
  } from "$lib/pro/rowWindow";
  import {
    compareValues,
    getSortIndicator,
    handleSortClick,
    type SortDirection,
  } from "$lib/sortUtils";

  export let rows: unknown[];
  export let columns: ProColumn<unknown>[];
  export let noun: { one: string; many: string };
  export let label: string;
  export let showDelete: boolean = true;
  // (row: never): a caller's (row: ItsRow) => string stays assignable
  // (never flows into any parameter), and the casts below stay in here.
  export let deleteTitle: (row: never) => string = () => "";
  export let rowHref: ((row: never) => string | undefined) | undefined =
    undefined;
  export let minWidth: number = 860;

  const dispatch = createEventDispatcher();

  let sortKey: string | null = null;
  let sortDirection: SortDirection = "asc";
  let shown = ROW_STEP;
  let seen: unknown[] | null = null;

  // Fresh rows (a new Filter) show the first 100, unsorted, again.
  $: if (rows !== seen) {
    seen = rows;
    shown = ROW_STEP;
    sortKey = null;
    sortDirection = "asc";
  }

  function sortValueOf(
    column: ProColumn<unknown>,
    row: unknown
  ): string | number {
    return column.sortValue?.(row) ?? column.text(row);
  }

  $: sorted = (() => {
    if (sortKey === null) return rows;
    const column = columns.find((c) => c.key === sortKey);
    if (!column) return rows;
    return [...rows].sort((a, b) =>
      compareValues(
        sortValueOf(column, a),
        sortValueOf(column, b),
        sortDirection
      )
    );
  })();

  $: visible = windowRows(sorted, shown);

  $: headingId = `pro-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-title`;

  function handleHeaderClick(key: string) {
    const next = handleSortClick(sortKey, key, sortDirection);
    sortKey = next.sortField;
    sortDirection = next.sortDirection;
  }

  // The row click from SecurityGrid: selecting text never navigates.
  function openRow(row: unknown) {
    const href = rowHref?.(row as never);
    if (!href || window.getSelection()?.toString()) return;
    goto(href);
  }

  // Markup expressions take no `as` casts, so the never-typed props are
  // called through these.
  function titleOf(row: unknown): string {
    return deleteTitle(row as never);
  }
</script>

<ProCard
  title="Results"
  count={countText(rows.length, noun.one, noun.many)}
  {headingId}
  showFooter={shown < rows.length}
>
  <svelte:fragment slot="link">
    <slot name="tools" />
  </svelte:fragment>
  {#if rows.length === 0}
    <p class="empty">No {noun.many}.</p>
  {:else}
    <table class="pro-table" style:min-width="{minWidth}px" aria-label={label}>
      <thead>
        <tr>
          {#each columns as column (column.key)}
            <th
              scope="col"
              class:num={column.align === "right"}
              aria-sort={sortKey === column.key
                ? sortDirection === "asc"
                  ? "ascending"
                  : "descending"
                : "none"}
            >
              <button
                type="button"
                class="sort-btn"
                on:click={() => handleHeaderClick(column.key)}
              >
                {column.label}
                {getSortIndicator(sortKey, column.key, sortDirection)}
              </button>
            </th>
          {/each}
          {#if showDelete}
            <th scope="col" class="delete-head"
              ><span class="sr-only">Delete</span></th
            >
          {/if}
        </tr>
      </thead>
      <tbody>
        {#each visible as row}
          <tr
            class:rowlink={rowHref !== undefined}
            on:click={() => rowHref !== undefined && openRow(row)}
          >
            {#each columns as column (column.key)}
              <td
                class:num={column.mono}
                style:text-align={column.align ?? "left"}
              >
                {#if column.href?.(row)}
                  <a
                    class="row-link"
                    href={column.href(row)}
                    on:click|stopPropagation>{column.text(row) || "–"}</a
                  >
                {:else}
                  {column.text(row) || "–"}
                {/if}
              </td>
            {/each}
            {#if showDelete}
              <td class="delete-cell">
                <button
                  type="button"
                  class="delete-btn ft-btn--quiet"
                  title={titleOf(row)}
                  on:click|stopPropagation={() =>
                    dispatch("requestDelete", row)}>Delete</button
                >
              </td>
            {/if}
          </tr>
        {/each}
      </tbody>
    </table>
  {/if}
  <svelte:fragment slot="footer">
    {#if shown < rows.length}
      <ShowMore
        {shown}
        total={rows.length}
        on:more={() => (shown = showMore(shown, rows.length))}
      />
    {/if}
  </svelte:fragment>
</ProCard>

<style lang="scss">
  .empty {
    padding: 4px 16px 20px;
    color: var(--muted);
    font-style: italic;
  }

  // The sort control fills its header but keeps the header's mono look.
  .sort-btn {
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-transform: inherit;
    text-align: inherit;
    cursor: pointer;
    white-space: nowrap;

    &:hover {
      color: var(--ink);
    }

    &:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
  }

  .delete-head,
  .delete-cell {
    text-align: right;
  }

  .rowlink {
    cursor: pointer;
  }

  .row-link {
    color: var(--accent);
    text-decoration: none;
    font-weight: 600;

    &:hover {
      text-decoration: underline;
    }
  }

  // US-521: the quiet look comes from .ft-btn--quiet (ft-form.css); the
  // handler and the requestDelete event are unchanged.
  .delete-btn {
    white-space: nowrap;
  }
</style>
