<script lang="ts">
  // US-474: expired options awaiting exercise. The list is the position
  // query's rows that LS-332 marks "expired, awaiting exercise". Confirm
  // exercise, Confirm assignment and Record expiry only open the review
  // row; its Book button is the one control that sends anything, one
  // position per click, disabled while a request runs and until the list
  // has been read again after the answer.
  import type { SubmitFunction } from "@sveltejs/kit";
  import { applyAction, enhance } from "$app/forms";
  import { goto, invalidateAll } from "$app/navigation";
  import BusinessDateFilter from "../../../../../components/filters/BusinessDateFilter.svelte";
  import OptionEventPreview, {
    type PreviewRow,
  } from "../../../../../components/widgets/OptionEventPreview.svelte";
  import {
    businessDateHeading,
    businessDateUrlOverrides,
    formatBusinessDate,
    type BusinessDateMode,
  } from "$lib/filters/businessDate";
  import {
    allowedKinds,
    answerOf,
    bookSubmit,
    canBook,
    INITIAL_BOOK_STATE,
    reloadDone,
    startBooking,
    type AwaitingRow,
    type BookKind,
    type BookState,
  } from "$lib/optionExpiry";

  export let data: import("./$types").PageData;

  type Review =
    | { status: "loading" }
    | { status: "ready"; rows: PreviewRow[] }
    | { status: "error"; error: string };

  const BUTTON: Record<BookKind, string> = {
    exercise: "Confirm exercise",
    assignment: "Confirm assignment",
    expiry: "Record expiry",
  };
  const TITLE: Record<BookKind, string> = {
    exercise: "Exercise",
    assignment: "Assignment",
    expiry: "Expiry",
  };

  let state: BookState = INITIAL_BOOK_STATE;
  let open: { positionKey: string; kind: BookKind } | null = null;
  let review: Review = { status: "loading" };
  let reviewToken = 0;

  $: rows = data.rows ?? [];
  $: businessDateValue =
    data.businessDate.mode === "all" ? "all" : data.businessDate.date ?? "";
  // A row that left the list closes its review.
  $: if (open && !rows.some((r) => r.positionKey === open?.positionKey)) {
    open = null;
  }
  $: pageNotice = state.notice?.positionKey === null ? state.notice : null;

  const optionLabel = (row: AwaitingRow) =>
    [row.osi || row.securityId, row.putCall].filter(Boolean).join(" · ");

  async function openReview(row: AwaitingRow, kind: BookKind) {
    if (!canBook(state)) return;
    const token = ++reviewToken;
    open = { positionKey: row.positionKey, kind };
    review = { status: "loading" };
    const params = new URLSearchParams({
      portfolioId: row.portfolioId,
      securityId: row.securityId,
      kind,
      businessDate: businessDateValue,
    });
    let next: Review;
    try {
      const res = await fetch(`/data/options/expired/review?${params}`);
      const body = await res.json().catch(() => ({}));
      next =
        res.ok && Array.isArray(body.rows)
          ? { status: "ready", rows: body.rows }
          : {
              status: "error",
              error: body.error || `The server answered ${res.status}.`,
            };
    } catch {
      next = {
        status: "error",
        error: "No reply from the server. Nothing was booked: try again.",
      };
    }
    if (token === reviewToken) review = next;
  }

  function closeReview() {
    reviewToken++;
    open = null;
  }

  function onBusinessDateChange(
    event: CustomEvent<{ mode: BusinessDateMode; date: string | null }>
  ) {
    const { businessDate } = businessDateUrlOverrides(
      event.detail.mode,
      event.detail.date
    );
    const query = businessDate
      ? `?${new URLSearchParams({ businessDate })}`
      : "";
    closeReview();
    goto(`/data/options/expired${query}`);
  }

  // Book: one request per click. A click while a request runs, or before
  // the list has been read again, is cancelled before it is sent.
  const submitBook =
    (positionKey: string): SubmitFunction =>
    ({ cancel }) => {
      const started = startBooking(state);
      if (!started) {
        cancel();
        return;
      }
      state = started;
      return async ({ result }) => {
        if (result.type === "redirect") {
          state = INITIAL_BOOK_STATE;
          await applyAction(result);
          return;
        }
        const after = bookSubmit(state, answerOf(result, positionKey));
        state = after.state;
        closeReview();
        try {
          await invalidateAll();
        } finally {
          state = reloadDone(state);
        }
      };
    };
</script>

<section class="expired-options" aria-labelledby="expired-options-heading">
  <h1 id="expired-options-heading" class="title">
    Expired options awaiting exercise
  </h1>
  <p class="lede">
    These options have expired and need a decision. Confirm an exercise or an
    assignment, or record the expiry. Nothing is booked until you click Book.
  </p>

  <div class="date-control">
    <BusinessDateFilter
      state={data.businessDate}
      inputClass="expired-options-date text-black"
      inputId="expired-options-business-date"
      on:change={onBusinessDateChange}
    />
  </div>
  <p class="as-of">
    Positions {businessDateHeading("positions", data.businessDate)}
  </p>

  {#if data.error}
    <div class="message error" role="alert">
      <p>
        Positions could not be loaded, so nothing is shown. Reload the page to
        try again.
      </p>
      <p class="message-source">{data.error}</p>
    </div>
  {:else}
    {#each data.warnings ?? [] as warning}
      <p class="message warning" role="status">{warning}</p>
    {/each}

    {#if pageNotice}
      <p class="message notice" role="status">{pageNotice.text}</p>
    {/if}

    {#if data.closeMissing > 0}
      <p class="close-missing">
        {data.closeMissing}
        {data.closeMissing === 1
          ? "expired option has"
          : "expired options have"}
        no underlier close, so
        {data.closeMissing === 1 ? "it is" : "they are"} not listed here. Record
        {data.closeMissing === 1 ? "its" : "their"} expiry on
        <a href="/data/transactions">Transactions</a>.
      </p>
    {/if}

    {#if rows.length === 0}
      <div class="empty" role="status">
        <p class="empty-title">No expired options are waiting.</p>
        <p>
          Every expired option has been exercised, assigned or recorded as
          expired.
        </p>
      </div>
    {:else}
      <div class="table-scroll">
        <table class="expired-table">
          <thead>
            <tr>
              <th scope="col">Option</th>
              <th scope="col">Portfolio</th>
              <th scope="col">Side</th>
              <th scope="col" class="num">Quantity</th>
              <th scope="col" class="num">Strike</th>
              <th scope="col">Expiry</th>
              <th scope="col">Status</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.positionKey)}
              {@const isOpen = open?.positionKey === row.positionKey}
              {@const notice =
                state.notice?.positionKey === row.positionKey
                  ? state.notice
                  : null}
              <tr
                class:open-row={isOpen}
                class:refused-row={notice}
                data-position-key={row.positionKey}
              >
                <th scope="row" class="option-cell mono">{optionLabel(row)}</th>
                <td>{row.portfolioName || row.portfolioId}</td>
                <td>{row.side === "LONG" ? "Long" : "Short"}</td>
                <td class="num mono">{row.quantity}</td>
                <td class="num mono">{row.strike || "—"}</td>
                <td class="mono nowrap"
                  >{formatBusinessDate(row.expiry) || "—"}</td
                >
                <td class="status-cell">{row.status}</td>
                <td class="actions-cell">
                  {#each allowedKinds(row.side) as kind (kind)}
                    <button
                      type="button"
                      class="btn-secondary"
                      aria-label="{BUTTON[kind]}: {optionLabel(row)}"
                      aria-expanded={isOpen && open?.kind === kind}
                      disabled={!canBook(state)}
                      on:click={() => openReview(row, kind)}
                      >{BUTTON[kind]}</button
                    >
                  {/each}
                </td>
              </tr>
              {#if notice}
                <tr class="refused-row">
                  <td colspan="8">
                    <div class="message error" role="alert">
                      <p class="message-head">Not booked.</p>
                      <p
                        class="message-text"
                        data-testid="expired-option-refusal"
                      >
                        {notice.text}
                      </p>
                      {#if notice.source === "server"}
                        <p class="message-source">
                          Message from broker-service
                        </p>
                      {/if}
                    </div>
                  </td>
                </tr>
              {/if}
              {#if isOpen && open}
                {@const kind = open.kind}
                <tr class="review-row">
                  <td colspan="8">
                    <section
                      class="review"
                      aria-label="{TITLE[kind]} of {row.contracts} {optionLabel(
                        row
                      )}"
                    >
                      <h2 class="review-title">
                        {TITLE[kind]} of {row.contracts}
                        {row.contracts === "1" ? "contract" : "contracts"},
                        {optionLabel(row)}
                      </h2>
                      {#if review.status === "loading"}
                        <p class="review-note" role="status">
                          Building the transaction…
                        </p>
                      {:else if review.status === "error"}
                        <p class="message error" role="alert">
                          {review.error}
                        </p>
                      {:else}
                        <OptionEventPreview rows={review.rows} />
                      {/if}
                      <form
                        method="POST"
                        action="?/book"
                        class="review-actions"
                        use:enhance={submitBook(row.positionKey)}
                      >
                        <input
                          type="hidden"
                          name="portfolioId"
                          value={row.portfolioId}
                        />
                        <input
                          type="hidden"
                          name="securityId"
                          value={row.securityId}
                        />
                        <input type="hidden" name="kind" value={kind} />
                        <input
                          type="hidden"
                          name="businessDate"
                          value={businessDateValue}
                        />
                        <button
                          type="submit"
                          class="btn-primary"
                          disabled={!canBook(state) ||
                            review.status !== "ready"}
                        >
                          {state.booking ? "Booking…" : `Book ${kind}`}
                        </button>
                        <button
                          type="button"
                          class="btn-secondary"
                          disabled={state.booking}
                          on:click={closeReview}>Cancel</button
                        >
                      </form>
                    </section>
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/if}
</section>

<style lang="scss">
  @import "../../../../../styles/variables";

  .expired-options {
    margin: 0 2.5rem 1.5rem;
    color: $white;
    max-width: 72rem;
  }

  .title {
    font-size: 1.5rem;
    font-weight: 800;
    margin: 1rem 0 0.5rem;
  }

  .nowrap {
    white-space: nowrap;
  }

  .lede {
    max-width: 44rem;
    margin-bottom: 0.75rem;
  }

  .date-control {
    margin-bottom: 0.5rem;
  }

  :global(.expired-options .expired-options-date) {
    padding: 4px 10px;
    border: 1px solid #ccc;
    border-radius: 4px;
  }

  .as-of {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
    font-size: 0.8rem;
    color: $ltgrey;
    margin-bottom: 1rem;
  }

  .mono {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  .table-scroll {
    overflow-x: auto;
    max-width: 100%;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    background-color: $bgc-color;
  }

  .expired-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;

    th,
    td {
      padding: 8px 12px;
      border-bottom: 1px solid $border-color;
      text-align: left;
      vertical-align: middle;
    }

    thead th {
      color: $ltgrey;
      font-weight: 600;
      text-transform: uppercase;
      font-size: 0.75rem;
      white-space: nowrap;
    }

    .num {
      text-align: right;
      white-space: nowrap;
    }
  }

  .option-cell {
    font-weight: 600;
    min-width: 12rem;
    overflow-wrap: anywhere;
  }

  .status-cell {
    min-width: 9rem;
    overflow-wrap: anywhere;
  }

  .actions-cell {
    text-align: right;
    white-space: nowrap;

    button + button {
      margin-left: 0.5rem;
    }
  }

  .open-row,
  .review-row {
    background-color: rgba(255, 255, 255, 0.04);
  }

  .refused-row {
    background-color: rgba($error, 0.08);
  }

  .review {
    padding: 0.75rem 1rem;
    border: 1px solid $border-color;
    border-radius: 4px;
  }

  .review-title {
    font-size: 0.95rem;
    font-weight: 700;
    margin-bottom: 0.5rem;
    overflow-wrap: anywhere;
  }

  .review-note {
    color: $ltgrey;
  }

  .review-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    margin-top: 0.75rem;
  }

  .message {
    padding: 8px 12px;
    border-radius: 4px;
    border: 1px solid $border-color;
    border-left-width: 4px;
    margin-bottom: 0.75rem;
    overflow-wrap: anywhere;

    &.error {
      border-color: $error;
      background-color: rgba($error, 0.15);
    }

    &.notice,
    &.warning {
      border-color: $primary-button;
    }
  }

  .message-head {
    font-weight: 600;
  }

  .message-text {
    white-space: pre-wrap;
  }

  .message-source {
    font-size: 0.75rem;
    color: $ltgrey;
    margin-top: 0.25rem;
  }

  .close-missing {
    font-size: 0.85rem;
    color: $ltgrey;
    margin-bottom: 0.75rem;

    a {
      color: $tealwhite;
      text-decoration: underline;
    }
  }

  .empty {
    padding: 2rem 1rem;
    text-align: center;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    background-color: $bgc-color;
  }

  .empty-title {
    font-weight: 700;
    margin-bottom: 0.25rem;
  }

  .btn-primary,
  .btn-secondary {
    padding: 6px 14px;
    border-radius: 4px;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .btn-primary {
    border: none;
    background-color: $primary-button;
    color: white;

    &:hover:not(:disabled) {
      background-color: $primary-color;
    }
  }

  .btn-secondary {
    border: 1px solid $ltgrey;
    background: transparent;
    color: $white;

    &:hover:not(:disabled) {
      background-color: rgba(255, 255, 255, 0.1);
    }
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }

  @media (max-width: $breakingpoint_mobile) {
    .expired-options {
      margin: 0 1rem 1rem;
    }
  }
</style>
