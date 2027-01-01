<script lang="ts">
  // US-242: view and edit a portfolio's AmortisationElectionsProto. Save
  // only opens a confirmation; the form posts to ?/saveElections when the
  // user confirms, and Cancel sends nothing. US-523: restyled as a Pro
  // card with the three choices side by side. When nothing was ever saved,
  // no "Last saved" text shows at all.
  import ProCard from "../pro/ProCard.svelte";
  import { enhance } from "$app/forms";
  import { ELECTION_FIELDS, electionLabel } from "$lib/electionText";
  import { diffElections, type ElectionValues } from "$lib/electionValues";

  export let portfolioId: string;
  export let portfolioName = "";
  export let elections: { asOf: string; elections: ElectionValues } | null =
    null;
  export let error: string | null = null;
  export let result: {
    ok: boolean;
    error?: string;
    changes?: unknown[];
  } | null = null;

  let selected: ElectionValues = {
    bondPremium: 0,
    marketDiscountInclusion: 0,
    marketDiscountAccrual: 0,
  };
  let showConfirm = false;
  let saving = false;
  let saveDate = "";

  // Start again from the stored values whenever they are (re)loaded.
  $: reset(elections);
  function reset(e: typeof elections) {
    if (e) selected = { ...e.elections };
    showConfirm = false;
  }

  $: changes = elections ? diffElections(elections.elections, selected) : [];

  function openConfirm() {
    if (changes.length === 0) return;
    saveDate = new Date().toISOString().slice(0, 10);
    showConfirm = true;
  }

  function closeConfirm() {
    if (!saving) showConfirm = false;
  }

  function fieldLabel(key: string): string {
    return ELECTION_FIELDS.find((f) => f.key === key)?.label ?? key;
  }

  function formatAsOf(iso: string): string {
    return iso ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : "—";
  }

  // US-487: a never-saved portfolio has no as_of, or a zero one that
  // asOfIso turns into the epoch; either way there is no save date to show.
  // US-523: any 1970-01-01 counts, not just midnight UTC — a zero as_of in
  // New York midnight reads 1970-01-01T05:00:00Z ("Last saved 1970-01-01").
  function neverSaved(iso: string): boolean {
    return iso === "" || iso.startsWith("1970-01-01");
  }

  function focusOnOpen(node: HTMLElement) {
    node.focus();
  }
</script>

<ProCard
  title="Amortization elections"
  count="fixed for this portfolio, apply to every lot"
  headingId="elections-title"
  scroll={false}
  showFooter={elections !== null && error === null}
>
  {#if error}
    <p class="panel-error" role="alert">{error}</p>
  {:else if elections}
    {#if result?.ok}
      <p class="panel-success" role="status">Elections saved.</p>
    {:else if result?.error}
      <p class="panel-error" role="alert">{result.error}</p>
    {/if}

    <div class="election-grid">
      {#each ELECTION_FIELDS as field (field.key)}
        <div class="election-cell">
          <div class="election-head">
            <label for="election-{field.key}">{field.label}</label>
            <span class="irc">IRC {field.irc}</span>
          </div>
          <select
            id="election-{field.key}"
            bind:value={selected[field.key]}
            disabled={saving}
          >
            <option value={0}>{electionLabel(field.key, 0)}</option>
            {#each field.options as option (option.value)}
              <option value={option.value}>{option.label}</option>
            {/each}
          </select>
          <p class="explanation">{field.explanation}</p>
        </div>
      {/each}
    </div>
  {/if}
  <svelte:fragment slot="footer">
    {#if elections && !error}
      <div class="panel-foot">
        <button
          type="button"
          class="btn-primary ft-btn"
          disabled={changes.length === 0 || saving}
          on:click={openConfirm}>Save</button
        >
        {#if !neverSaved(elections.asOf)}
          <span class="saved">Last saved {formatAsOf(elections.asOf)}.</span>
        {/if}
      </div>
    {/if}
  </svelte:fragment>
</ProCard>

{#if showConfirm && elections}
  <!-- svelte-ignore a11y-click-events-have-key-events -->
  <div class="modal-overlay" on:click={closeConfirm}>
    <div
      class="modal-content"
      role="dialog"
      aria-modal="true"
      aria-labelledby="elections-confirm-title"
      tabindex="-1"
      use:focusOnOpen
      on:click|stopPropagation
      on:keydown={(e) => e.key === "Escape" && closeConfirm()}
    >
      <h3 id="elections-confirm-title" class="modal-title">
        Save elections for {portfolioName || "this portfolio"}?
      </h3>
      <ul class="change-list">
        {#each changes as change (change.key)}
          <li>
            <strong>{fieldLabel(change.key)}:</strong>
            {electionLabel(change.key, change.from)} →
            {electionLabel(change.key, change.to)}
          </li>
        {/each}
      </ul>
      <p class="modal-date">
        Saved on {saveDate} (UTC) when you confirm. The new elections apply to every
        lot in this portfolio.
      </p>
      <div class="modal-actions">
        <button
          type="button"
          class="btn-cancel ft-btn--secondary"
          disabled={saving}
          on:click={closeConfirm}>Cancel</button
        >
        <form
          method="POST"
          action="?/saveElections"
          use:enhance={() => {
            saving = true;
            return async ({ update }) => {
              await update({ reset: false });
              saving = false;
              showConfirm = false;
            };
          }}
        >
          <input type="hidden" name="portfolioId" value={portfolioId} />
          <input type="hidden" name="baseAsOf" value={elections.asOf} />
          {#each changes as change (change.key)}
            <input type="hidden" name={change.key} value={change.to} />
          {/each}
          <button type="submit" class="btn-primary ft-btn" disabled={saving}>
            {saving ? "Saving…" : "Confirm"}
          </button>
        </form>
      </div>
    </div>
  </div>
{/if}

<style lang="scss">
  @import "../../styles/variables";

  .election-grid {
    padding: 4px 16px 8px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 20px;
  }

  .election-cell {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .election-head {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 8px;
    font-size: 14px;
    font-weight: 600;
  }

  .irc {
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 400;
    color: var(--muted);
    white-space: nowrap;
  }

  // US-521: control fill, border, height and text come from ft-form.css.
  select {
    width: 100%;
  }

  .explanation {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }

  .panel-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
  }

  .saved {
    font-size: 14px;
    color: var(--muted);
  }

  // US-521: the blue primary and white secondary looks come from .ft-btn
  // and .ft-btn--secondary (ft-form.css); only the disabled state stays.
  .btn-primary,
  .btn-cancel {
    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }

  .panel-error {
    background-color: var(--error-bg);
    color: var(--error);
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    margin: 4px 16px 12px;
  }

  .panel-success {
    background-color: #f0fdf4;
    border: 1px solid #bbf7d0;
    color: var(--gain);
    padding: 8px 12px;
    border-radius: 4px;
    font-size: 0.85rem;
    margin: 4px 16px 12px;
  }

  .modal-overlay {
    position: fixed;
    inset: 0;
    background-color: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal-content {
    background-color: $bgc-color;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 24px;
    max-width: 520px;
    width: 90%;
    color: $white;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  }

  .modal-title {
    font-size: 1.25rem;
    font-weight: 700;
    margin-bottom: 12px;
    overflow-wrap: anywhere;
  }

  .change-list {
    font-size: 0.9rem;
    margin-bottom: 12px;
    li {
      margin-bottom: 4px;
    }
  }

  .modal-date {
    font-size: 0.85rem;
    color: $ltgrey;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 16px;
  }

  @media screen and (max-width: 640px) {
    .election-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
