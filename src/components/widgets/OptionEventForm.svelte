<script lang="ts">
  // US-473: record an option write, buy-back, exercise, assignment or
  // expiry, in the "Option event" tab of the Record a transaction card.
  // Preview posts to ?/previewOptionEvent (the broker validates, nothing is
  // booked); Record posts the same fields to ?/recordOptionEvent and is
  // enabled only after a clean preview of exactly these fields, with no
  // request running. The rows are what ledger-models built, shown as sent;
  // a refusal is broker-service's message as sent. The option comes from a
  // picker: an OSI search for a write, else the portfolio's open option
  // positions (./option-choices, read through broker-service).
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import { invalidateAll } from "$app/navigation";

  type Kind = "WRITE" | "BUY_BACK" | "EXERCISE" | "ASSIGNMENT" | "EXPIRY";
  type Row = {
    role: "PARENT" | "STOCK" | "CASH";
    transactionType: string;
    positionEffect: "OPEN" | "CLOSE" | null;
    security: string;
    quantity: string;
    price: string;
    cashAmount: string;
  };
  type Result =
    | { mode: "preview" | "record"; ok: true; rows: Row[] }
    | {
        mode: "preview" | "record";
        ok: false;
        source: "input" | "server" | "no-reply";
        refusal: string;
      };
  type Choice = {
    id: string;
    label: string;
    strike: string;
    side: "long" | "short" | null;
    open: string;
  };
  type Lookup = {
    status: "idle" | "loading" | "ready" | "error";
    query: string;
    choices: Choice[];
    error: string;
  };

  export let portfolioUniverse: {
    portfolioId: string;
    portfolioName: string;
  }[] = [];
  export let initialPortfolioId = "";
  export let result: Result | null = null;

  const KINDS: {
    kind: Kind;
    label: string;
    title: string;
    picker: string;
    empty: string;
    contracts: string;
    price?: string;
    strike?: boolean;
    date: string;
    record: string;
    side?: string;
    effect?: string;
  }[] = [
    {
      kind: "WRITE",
      label: "Write",
      title: "Write an option",
      picker: "Option",
      empty: "",
      contracts: "Contracts",
      price: "Premium per share",
      date: "Trade date",
      record: "Record write",
      side: "SELL",
      effect: "OPEN",
    },
    {
      kind: "BUY_BACK",
      label: "Buy back",
      title: "Buy back an option",
      picker: "Open short position",
      empty: "This portfolio has no open short option to buy back.",
      contracts: "Contracts",
      price: "Price per share",
      date: "Trade date",
      record: "Record buy back",
      side: "BUY",
      effect: "CLOSE",
    },
    {
      kind: "EXERCISE",
      label: "Exercise",
      title: "Exercise an option",
      picker: "Open long position",
      empty: "This portfolio has no open long option to exercise.",
      contracts: "Contracts",
      strike: true,
      date: "Exercise date",
      record: "Record exercise",
    },
    {
      kind: "ASSIGNMENT",
      label: "Assignment",
      title: "Record an assignment",
      picker: "Open short position",
      empty: "This portfolio has no open short option to be assigned.",
      contracts: "Contracts assigned",
      strike: true,
      date: "Assignment date",
      record: "Record assignment",
    },
    {
      kind: "EXPIRY",
      label: "Expiry",
      title: "Record an expiry",
      picker: "Open position",
      empty: "This portfolio has no open option position.",
      contracts: "Contracts",
      date: "Expiry date",
      record: "Record expiry",
    },
  ];

  const IDLE: Lookup = { status: "idle", query: "", choices: [], error: "" };

  let hydrated = false;
  onMount(() => (hydrated = true));

  let tab: "TRADE" | "OPTION" = "TRADE";
  let tabButtons: HTMLButtonElement[] = [];
  let kind: Kind = "WRITE";
  let portfolioId = initialPortfolioId;
  let optionSecurityId = "";
  let osiQuery = "";
  // A number input binds a number once edited.
  let contracts: string | number = "1";
  let premium = "";
  let tradeDate = "";
  let settlementDate = "";
  let pending = false;
  let submitted: { key: string; label: string; contracts: string } | null =
    null;
  let positions: Lookup = IDLE;
  let found: Lookup = IDLE;
  let positionsToken = 0;
  let findToken = 0;

  $: spec = KINDS.find((k) => k.kind === kind) ?? KINDS[0];
  $: open = tab === "OPTION";

  // The picker: the OSI search's options for a write, else the open
  // positions on the side this event closes (long for an exercise, short
  // for a buy-back or assignment, either for an expiry).
  $: choices =
    kind === "WRITE"
      ? found.choices
      : positions.choices.filter((c) =>
          kind === "EXERCISE"
            ? c.side === "long"
            : kind === "EXPIRY"
            ? c.side !== null
            : c.side === "short"
        );
  $: if (!choices.some((c) => c.id === optionSecurityId)) {
    optionSecurityId = choices[0]?.id ?? "";
  }
  $: chosen = choices.find((c) => c.id === optionSecurityId) ?? null;
  $: pickerNote = noteFor(kind, portfolioId, positions, found, choices);

  $: if (hydrated && open && portfolioId !== positions.query) {
    loadPositions(portfolioId);
  }

  // Everything the server builds from: any change makes a preview stale.
  $: key = JSON.stringify([
    kind,
    portfolioId,
    optionSecurityId,
    String(contracts).trim(),
    spec.price ? premium.trim() : "",
    tradeDate,
    settlementDate,
  ]);
  $: fresh = !pending && submitted !== null && result !== null;
  $: previewed =
    fresh && result?.mode === "preview" && result.ok && submitted?.key === key
      ? result.rows
      : null;
  // A refusal is about the fields that were sent, so an edit hides it. No
  // reply to Record stays: that event may have been booked.
  $: refusal =
    fresh &&
    result &&
    !result.ok &&
    (result.source === "no-reply" || submitted?.key === key)
      ? result
      : null;
  $: recorded = fresh && result?.mode === "record" && result.ok;

  const cell = (value: string) => value || "—";

  function typeOf(row: Row): string {
    if (row.role === "STOCK") return `Stock ${row.transactionType}`;
    if (row.role === "CASH") return `Cash ${row.transactionType}`;
    return row.positionEffect
      ? `${row.transactionType} ${row.positionEffect}`
      : row.transactionType;
  }

  function choiceText(choice: Choice): string {
    return choice.side
      ? `${choice.label} · ${choice.side} ${choice.open}`
      : choice.label;
  }

  function noteFor(
    k: Kind,
    portfolio: string,
    held: Lookup,
    search: Lookup,
    shown: Choice[]
  ): string {
    if (k === "WRITE") {
      if (search.status === "loading") return "Searching…";
      if (search.status === "error") return search.error;
      if (search.status === "ready" && shown.length === 0) {
        return `No option has OSI symbol ${search.query.trim()}.`;
      }
      return "";
    }
    if (!portfolio) return "Choose a portfolio to see its open options.";
    if (held.status === "idle" || held.status === "loading") {
      return "Loading open options…";
    }
    if (held.status === "error") return held.error;
    return shown.length === 0
      ? KINDS.find((x) => x.kind === k)?.empty ?? ""
      : "";
  }

  async function lookup(
    params: string
  ): Promise<{ choices: Choice[] } | { error: string }> {
    try {
      const res = await fetch(`/data/transactions/option-choices?${params}`);
      const body = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(body.choices)) {
        return { choices: body.choices };
      }
      return { error: body.error || `The server answered ${res.status}.` };
    } catch {
      return {
        error: "No reply from the server. Nothing was recorded: try again.",
      };
    }
  }

  async function loadPositions(id: string) {
    const token = ++positionsToken;
    if (!id) {
      positions = IDLE;
      return;
    }
    positions = { ...IDLE, status: "loading", query: id };
    const answer = await lookup(`portfolioId=${encodeURIComponent(id)}`);
    if (token !== positionsToken) return;
    positions =
      "error" in answer
        ? { ...IDLE, status: "error", query: id, error: answer.error }
        : { ...IDLE, status: "ready", query: id, choices: answer.choices };
  }

  async function findOptions() {
    const query = osiQuery;
    if (!query.trim()) return;
    const token = ++findToken;
    found = { ...IDLE, status: "loading", query };
    const answer = await lookup(`osi=${encodeURIComponent(query)}`);
    if (token !== findToken) return;
    found =
      "error" in answer
        ? { ...IDLE, status: "error", query, error: answer.error }
        : { ...IDLE, status: "ready", query, choices: answer.choices };
  }

  function isNoReply(data: unknown): boolean {
    const event = (data as { optionEvent?: Result } | undefined)?.optionEvent;
    return !!event && !event.ok && event.source === "no-reply";
  }

  function onOsiKey(event: KeyboardEvent) {
    // Enter searches; it would otherwise submit the form as a preview.
    if (event.key === "Enter") {
      event.preventDefault();
      findOptions();
    }
  }

  function onTabKey(event: KeyboardEvent) {
    const keys = ["ArrowLeft", "ArrowRight", "Home", "End"];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    tab =
      event.key === "Home"
        ? "TRADE"
        : event.key === "End"
        ? "OPTION"
        : tab === "TRADE"
        ? "OPTION"
        : "TRADE";
    tabButtons[tab === "TRADE" ? 0 : 1]?.focus();
  }
</script>

<section class="option-events" aria-labelledby="record-transaction-heading">
  <h2 id="record-transaction-heading" class="card-title">
    Record a transaction
  </h2>
  <div class="tabs" role="tablist" aria-label="Record a transaction">
    <button
      type="button"
      role="tab"
      id="record-tab-trade"
      class="tab"
      aria-selected={tab === "TRADE"}
      aria-controls="record-trade-panel"
      tabindex={tab === "TRADE" ? 0 : -1}
      disabled={!hydrated}
      bind:this={tabButtons[0]}
      on:click={() => (tab = "TRADE")}
      on:keydown={onTabKey}>Trade</button
    >
    <button
      type="button"
      role="tab"
      id="record-tab-option"
      class="tab"
      aria-selected={tab === "OPTION"}
      aria-controls="option-event-panel"
      tabindex={tab === "OPTION" ? 0 : -1}
      disabled={!hydrated}
      bind:this={tabButtons[1]}
      on:click={() => (tab = "OPTION")}
      on:keydown={onTabKey}>Option event</button
    >
  </div>

  {#if !open}
    <div
      id="record-trade-panel"
      class="trade-note"
      role="tabpanel"
      aria-labelledby="record-tab-trade"
    >
      This page has no trade form yet. Choose Option event to record a write,
      buy back, exercise, assignment or expiry.
    </div>
  {:else}
    <div
      id="option-event-panel"
      class="panel"
      role="tabpanel"
      aria-labelledby="record-tab-option"
    >
      <form
        method="POST"
        action="?/previewOptionEvent"
        use:enhance={({ action }) => {
          const record = action.search.includes("recordOptionEvent");
          pending = true;
          submitted = {
            key,
            label: spec.label,
            contracts: String(contracts).trim(),
          };
          return async ({ result: answer, update }) => {
            try {
              await update({ reset: false, invalidateAll: record });
              // No reply to Record: it may have been booked, so the list
              // is read again (update reloads it only on success).
              if (
                record &&
                answer.type === "failure" &&
                isNoReply(answer.data)
              ) {
                await invalidateAll();
              }
              if (record) loadPositions(portfolioId);
            } finally {
              pending = false;
            }
          };
        }}
      >
        <fieldset class="kinds">
          <legend>Event</legend>
          {#each KINDS as k (k.kind)}
            <label class="kind" class:selected={kind === k.kind}>
              <input
                type="radio"
                name="kind"
                value={k.kind}
                bind:group={kind}
                disabled={pending}
              />
              {k.label}
            </label>
          {/each}
        </fieldset>

        <h3 class="form-title">{spec.title}</h3>

        {#if refusal}
          <div class="refusal" role="alert">
            {#if refusal.source !== "no-reply"}
              <p class="refusal-head">
                {refusal.source === "server"
                  ? "broker-service refused this trade:"
                  : "Check the form:"}
              </p>
            {/if}
            <p class="refusal-text" data-testid="option-event-refusal">
              {refusal.refusal}
            </p>
          </div>
        {/if}
        {#if recorded && submitted}
          <p class="recorded" role="status">
            {submitted.label} of {submitted.contracts}
            {submitted.contracts === "1" ? "contract" : "contracts"} recorded.
          </p>
        {/if}

        <div class="fields">
          <label class="field">
            <span>Portfolio</span>
            <select
              name="portfolioId"
              bind:value={portfolioId}
              disabled={pending}
            >
              <option value="">Choose a portfolio</option>
              {#each portfolioUniverse as p (p.portfolioId)}
                <option value={p.portfolioId}>{p.portfolioName}</option>
              {/each}
            </select>
          </label>
          {#if kind === "WRITE"}
            <div class="field wide">
              <label for="option-event-osi">Find option by OSI symbol</label>
              <div class="find-row">
                <input
                  id="option-event-osi"
                  class="mono"
                  bind:value={osiQuery}
                  placeholder="AMZN  261016C00265000"
                  autocomplete="off"
                  spellcheck="false"
                  disabled={pending}
                  on:keydown={onOsiKey}
                />
                <button
                  type="button"
                  class="btn-secondary"
                  disabled={pending ||
                    !osiQuery.trim() ||
                    found.status === "loading"}
                  on:click={findOptions}>Find</button
                >
              </div>
            </div>
          {/if}
          {#if pickerNote}
            <p
              class="field wide picker-note"
              class:picker-error={(kind === "WRITE" ? found : positions)
                .status === "error"}
              role="status"
            >
              {pickerNote}
            </p>
          {:else if choices.length > 0}
            <label class="field wide">
              <span>{spec.picker}</span>
              <select
                name="optionSecurityId"
                bind:value={optionSecurityId}
                disabled={pending}
              >
                {#each choices as choice (choice.id)}
                  <option value={choice.id}>{choiceText(choice)}</option>
                {/each}
              </select>
            </label>
          {/if}
          {#if spec.side}
            <p class="field set-by-event">
              <span>Side</span><strong>{spec.side}</strong>
            </p>
            <p class="field set-by-event">
              <span>Position effect</span><strong>{spec.effect}</strong>
            </p>
          {/if}
          <label class="field">
            <span>{spec.contracts}</span>
            <input
              name="contracts"
              type="number"
              min="1"
              step="1"
              inputmode="numeric"
              bind:value={contracts}
              disabled={pending}
            />
            {#if chosen?.side}
              <small class="hint">Up to {chosen.open}</small>
            {/if}
          </label>
          {#if spec.strike && chosen}
            <p class="field set-by-event">
              <span>Strike</span><strong>{cell(chosen.strike)}</strong>
            </p>
          {/if}
          {#if spec.price}
            <label class="field">
              <span>{spec.price}</span>
              <input
                name="premium"
                inputmode="decimal"
                bind:value={premium}
                placeholder="1.42"
                disabled={pending}
              />
            </label>
          {/if}
          <label class="field">
            <span>{spec.date}</span>
            <input
              name="tradeDate"
              type="date"
              bind:value={tradeDate}
              disabled={pending}
            />
          </label>
          <label class="field">
            <span>Settle date</span>
            <input
              name="settlementDate"
              type="date"
              bind:value={settlementDate}
              disabled={pending}
            />
          </label>
        </div>

        {#if previewed}
          <div class="table-scroll">
            <table class="preview">
              <caption>Preview (dry run)</caption>
              <thead>
                <tr>
                  <th scope="col">Leg</th>
                  <th scope="col">Type</th>
                  <th scope="col">Security</th>
                  <th scope="col">Qty</th>
                  <th scope="col">Price</th>
                  <th scope="col">Cash</th>
                </tr>
              </thead>
              <tbody>
                {#each previewed as row, i (i)}
                  <tr>
                    <td data-label="Leg">
                      {row.role === "PARENT" ? "Parent" : "Child"}
                    </td>
                    <td data-label="Type">{typeOf(row)}</td>
                    <td data-label="Security">{cell(row.security)}</td>
                    <td data-label="Qty">
                      {row.role === "CASH" ? "—" : cell(row.quantity)}
                    </td>
                    <td data-label="Price">
                      {row.role === "CASH" ? "—" : cell(row.price)}
                    </td>
                    <td data-label="Cash">{cell(row.cashAmount)}</td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          <p class="preview-note">
            {previewed.length > 1
              ? "children: ledger-models builder"
              : "no children"} · dry run, nothing booked
          </p>
        {/if}

        <div class="actions">
          <button
            type="submit"
            class="btn-secondary"
            disabled={pending || !optionSecurityId}
          >
            {pending ? "Sending…" : "Preview"}
          </button>
          <button
            type="submit"
            class="btn-primary"
            formaction="?/recordOptionEvent"
            disabled={pending || !previewed}>{spec.record}</button
          >
        </div>
      </form>
    </div>
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  .option-events {
    margin: 1rem 2.5rem 0;
    padding: 1.25rem 1.5rem;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    background-color: $bgc-color;
    max-width: 56rem;
    color: $white;
  }

  .card-title {
    font-size: 1.1rem;
    font-weight: 700;
    margin-bottom: 0.75rem;
  }

  .tabs {
    display: flex;
    border: 1px solid $border-color;
    border-radius: 4px;
    overflow: hidden;
  }

  .tab {
    flex: 1 1 0;
    min-width: 0;
    padding: 8px 12px;
    border: none;
    background: transparent;
    color: $white;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;

    &[aria-selected="true"] {
      background-color: $primary-button;
      color: $brightwhite;
    }

    &:hover:not(:disabled):not([aria-selected="true"]) {
      background-color: $primary-color;
    }

    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .trade-note {
    margin-top: 0.75rem;
    font-size: 0.85rem;
    color: $ltgrey;
  }

  .panel {
    margin-top: 1rem;
  }

  .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    border: none;
    padding: 0;
    margin: 0 0 1rem;

    legend {
      font-size: 0.85rem;
      color: $ltgrey;
      margin-bottom: 0.35rem;
    }
  }

  .kind {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 6px 12px;
    border: 1px solid $border-color;
    border-radius: 4px;
    font-size: 0.85rem;
    cursor: pointer;

    &.selected {
      border-color: $primary-button;
      background-color: $primary-color;
    }
  }

  .form-title {
    font-size: 1.1rem;
    font-weight: 700;
    margin-bottom: 0.75rem;
  }

  .fields {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(11rem, 1fr));
    gap: 0.75rem 1rem;
    margin-bottom: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    min-width: 0;
    font-size: 0.85rem;

    > span,
    > label {
      color: $ltgrey;
    }

    .hint {
      color: $ltgrey;
      font-size: 0.75rem;
    }

    &.wide {
      grid-column: span 2;
    }

    &.set-by-event strong {
      padding: 6px 0;
    }
  }

  .field input,
  .field select {
    width: 100%;
    min-width: 0;
    padding: 6px 8px;
    border-radius: 4px;
    background-color: $black;
    color: $white;
    border: 1px solid $border-color;
    font-size: 0.85rem;

    &:disabled {
      opacity: 0.6;
    }
  }

  .find-row {
    display: flex;
    gap: 0.5rem;

    input {
      flex: 1 1 auto;
    }

    .btn-secondary {
      padding: 6px 14px;
    }
  }

  .mono {
    font-family: "IBM Plex Mono", ui-monospace, monospace;
  }

  .picker-note {
    padding: 12px;
    border: 1px dashed $border-color;
    border-radius: 4px;
    color: $ltgrey;
    text-align: center;
    overflow-wrap: anywhere;

    &.picker-error {
      border-color: $error;
      color: $white;
    }
  }

  .table-scroll {
    overflow-x: auto;
    max-width: 100%;
  }

  .preview {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;

    caption {
      text-align: left;
      color: $ltgrey;
      margin-bottom: 0.35rem;
    }

    th,
    td {
      padding: 6px 10px;
      border-bottom: 1px solid $border-color;
      text-align: left;
      white-space: nowrap;
    }

    th {
      color: $ltgrey;
      font-weight: 600;
    }
  }

  .preview-note {
    font-size: 0.8rem;
    color: $ltgrey;
    margin-top: 0.35rem;
  }

  .refusal {
    border: 1px solid $error;
    border-left-width: 4px;
    background-color: rgba($error, 0.15);
    color: $white;
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    margin-bottom: 0.75rem;
  }

  .refusal-head {
    font-weight: 600;
  }

  .refusal-text {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .recorded {
    border: 1px solid $success;
    border-left-width: 4px;
    background-color: rgba($success, 0.12);
    color: $white;
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    margin-bottom: 0.75rem;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 1rem;
  }

  .btn-primary,
  .btn-secondary {
    padding: 8px 20px;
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

  @media (max-width: $breakingpoint_mobile) {
    .option-events {
      margin: 1rem 1rem 0;
      padding: 1rem;
      max-width: calc(100vw - 2rem);
    }

    .field.wide {
      grid-column: auto;
    }

    // Each row becomes label/value pairs, so nothing runs off the page.
    .preview {
      thead {
        display: none;
      }

      tr,
      td {
        display: block;
      }

      tr {
        border-bottom: 1px solid $border-color;
        padding: 4px 0;
      }

      td {
        display: flex;
        justify-content: space-between;
        gap: 1rem;
        border: none;
        padding: 2px 0;
        white-space: normal;
        overflow-wrap: anywhere;

        &::before {
          content: attr(data-label);
          color: $ltgrey;
        }
      }
    }
  }
</style>
