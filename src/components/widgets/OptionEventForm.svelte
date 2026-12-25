<script lang="ts">
  // US-473: record an option write, buy-back, exercise, assignment or
  // expiry. Preview posts to ?/previewOptionEvent (the broker validates,
  // nothing is booked); Record posts the same fields to ?/recordOptionEvent
  // and is enabled only after a clean preview of exactly these fields, with
  // no request running. The rows are what ledger-models built, shown as
  // sent; a refusal is broker-service's message as sent.
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";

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
        source: "input" | "server";
        refusal: string;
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
    contracts: string;
    price?: string;
    date: string;
    record: string;
    side?: string;
    effect?: string;
  }[] = [
    {
      kind: "WRITE",
      label: "Write",
      title: "Write an option",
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
      contracts: "Contracts",
      date: "Exercise date",
      record: "Record exercise",
    },
    {
      kind: "ASSIGNMENT",
      label: "Assignment",
      title: "Record an assignment",
      contracts: "Contracts assigned",
      date: "Assignment date",
      record: "Record assignment",
    },
    {
      kind: "EXPIRY",
      label: "Expiry",
      title: "Record an expiry",
      contracts: "Contracts",
      date: "Expiry date",
      record: "Record expiry",
    },
  ];

  let hydrated = false;
  onMount(() => (hydrated = true));

  let open = false;
  let kind: Kind = "WRITE";
  let portfolioId = initialPortfolioId;
  let optionSecurityId = "";
  // A number input binds a number once edited.
  let contracts: string | number = "1";
  let premium = "";
  let tradeDate = "";
  let settlementDate = "";
  let pending = false;
  let submitted: { key: string; label: string; contracts: string } | null =
    null;

  $: spec = KINDS.find((k) => k.kind === kind) ?? KINDS[0];
  // Everything the server builds from: any change makes a preview stale.
  $: key = JSON.stringify([
    kind,
    portfolioId,
    optionSecurityId.trim(),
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
  $: refusal = fresh && result && !result.ok ? result : null;
  $: recorded = fresh && result?.mode === "record" && result.ok;

  const cell = (value: string) => value || "—";

  function typeOf(row: Row): string {
    if (row.role === "STOCK") return `Stock ${row.transactionType}`;
    if (row.role === "CASH") return `Cash ${row.transactionType}`;
    return row.positionEffect
      ? `${row.transactionType} ${row.positionEffect}`
      : row.transactionType;
  }
</script>

<section class="option-events">
  <button
    type="button"
    class="btn-toggle"
    aria-expanded={open}
    aria-controls="option-event-panel"
    disabled={!hydrated}
    on:click={() => (open = !open)}>Record option event</button
  >

  {#if open}
    <div id="option-event-panel" class="panel">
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
          return async ({ update }) => {
            await update({ reset: false, invalidateAll: record });
            pending = false;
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
            <p class="refusal-head">
              {refusal.source === "server"
                ? "broker-service refused this trade:"
                : "Check the form:"}
            </p>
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
          <label class="field wide">
            <span>Option security ID</span>
            <input
              name="optionSecurityId"
              bind:value={optionSecurityId}
              placeholder="UUID, from /data/securities"
              autocomplete="off"
              spellcheck="false"
              disabled={pending}
            />
          </label>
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
          </label>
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
          <button type="submit" class="btn-secondary" disabled={pending}>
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
    color: $white;
  }

  .panel {
    margin-top: 0.75rem;
    padding: 1.25rem 1.5rem;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    background-color: $bgc-color;
    max-width: 56rem;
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

    span {
      color: $ltgrey;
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
    background-color: #7f1d1d;
    color: #fecaca;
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
    background-color: #065f46;
    color: #d1fae5;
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

  .btn-toggle,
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

  .btn-toggle,
  .btn-primary {
    border: none;
    background-color: $primary-button;
    color: white;

    &:hover:not(:disabled) {
      background-color: $primary-color;
    }
  }

  .btn-secondary {
    border: 1px solid #ddd;
    background: transparent;
    color: $white;

    &:hover:not(:disabled) {
      background-color: rgba(255, 255, 255, 0.1);
    }
  }

  @media (max-width: $breakingpoint_mobile) {
    .option-events {
      margin: 1rem 1rem 0;
    }

    .panel {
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
