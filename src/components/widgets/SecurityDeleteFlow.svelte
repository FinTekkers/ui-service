<script lang="ts">
  // US-417: the dry-run → confirm delete flow shared by /data/securities
  // and /data/securities/<uuid>. Both routes export securityDeleteActions,
  // so the relative ?/dryRun and ?/confirmDelete actions resolve on either.
  import { enhance } from "$app/forms";
  import type { ActionResult } from "@sveltejs/kit";
  import type { DeleteDryRunResult } from "$lib/security-delete";

  export let form: {
    deleteResult?: DeleteDryRunResult;
    uuidHex?: string;
  } | null;
  // Runs 1.5 s after a successful delete, once the success banner shows.
  export let onDeleted: () => void;

  // Delete modal state
  let showModal = false;
  let deleteTarget: {
    cusip: string;
    uuidHex: string;
    issuerName: string;
  } | null = null;
  let confirmInput = "";
  let deleteLoading = false;
  let deleteError = "";
  let deleteSuccess = "";
  let dryRunSubmitBtn: HTMLButtonElement;

  // Dry-run result from form action
  $: dryRunResult = form?.deleteResult;
  $: dryRunUuid = form?.uuidHex;

  // Show modal when dry-run result comes back
  $: if (dryRunResult && !dryRunResult.error && dryRunUuid) {
    showModal = true;
    deleteLoading = false;
  }
  $: if (dryRunResult?.error) {
    deleteError = dryRunResult.error;
    deleteLoading = false;
  }

  // Check if warnings mention cross-portfolio impact (requires typing DELETE)
  $: requiresForce = (dryRunResult?.warnings ?? []).some(
    (w: string) =>
      w.toLowerCase().includes("portfolio") ||
      w.toLowerCase().includes("referenced")
  );

  // Auto-submit dry-run when deleteTarget is set
  $: if (deleteTarget && !showModal && dryRunSubmitBtn) {
    setTimeout(() => dryRunSubmitBtn?.click(), 0);
  }

  // Called by the page with a SecurityGrid / SecurityDetail requestDelete
  // event's detail.
  export function request(target: {
    cusip: string;
    uuidHex: string;
    issuerName: string;
  }) {
    deleteTarget = target;
    deleteError = "";
    deleteSuccess = "";
    confirmInput = "";
  }

  function closeModal() {
    showModal = false;
    deleteTarget = null;
    confirmInput = "";
    deleteError = "";
  }

  function deleteResultOf(
    result: ActionResult
  ): DeleteDryRunResult | undefined {
    return result.type === "success" || result.type === "failure"
      ? (result.data?.deleteResult as DeleteDryRunResult | undefined)
      : undefined;
  }

  function handleDeleteSuccess() {
    showModal = false;
    deleteSuccess = `Security ${deleteTarget?.cusip} deleted successfully.`;
    deleteTarget = null;
    setTimeout(onDeleted, 1500);
  }
</script>

{#if deleteSuccess}
  <div class="success-banner">{deleteSuccess}</div>
{/if}
{#if deleteError && !showModal}
  <div class="error-banner">{deleteError}</div>
{/if}

<!-- Dry-run form (hidden, auto-submitted when delete button clicked) -->
{#if deleteTarget && !showModal}
  <form
    method="POST"
    action="?/dryRun"
    use:enhance={() => {
      deleteLoading = true;
      return async ({ update }) => {
        await update();
      };
    }}
  >
    <input type="hidden" name="uuidHex" value={deleteTarget.uuidHex} />
    <button type="submit" class="hidden-submit" bind:this={dryRunSubmitBtn} />
  </form>
{/if}

<!-- Confirmation Modal -->
{#if showModal && dryRunResult && deleteTarget}
  <div
    class="modal-overlay"
    on:click={closeModal}
    on:keydown={(e) => e.key === "Escape" && closeModal()}
  >
    <div
      class="modal-content"
      on:click|stopPropagation
      role="dialog"
      aria-modal="true"
    >
      <h3 class="modal-title">Delete Security</h3>
      <p class="modal-question">
        Are you sure you want to delete <strong>{deleteTarget.cusip}</strong>
        ({deleteTarget.issuerName})?
      </p>

      {#if dryRunResult.totalCount > 1}
        <div class="affected-summary">
          {dryRunResult.totalCount - 1} related {dryRunResult.totalCount - 1 ===
          1
            ? "entity"
            : "entities"} will also be affected
        </div>
      {/if}

      {#if dryRunResult.affectedEntities.length > 0}
        <div class="affected-list">
          <strong>Affected entities:</strong>
          <ul>
            {#each dryRunResult.affectedEntities as entity}
              <li>
                {entity.description || `Entity type ${entity.entityType}`}
              </li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if dryRunResult.warnings.length > 0}
        <div class="warnings-box">
          <strong>Warnings:</strong>
          <ul>
            {#each dryRunResult.warnings as warning}
              <li>{warning}</li>
            {/each}
          </ul>
        </div>
      {/if}

      {#if requiresForce}
        <div class="force-confirm">
          <label for="confirmDelete"
            >Type <strong>DELETE</strong> to confirm (this security is referenced
            by other entities):</label
          >
          <input
            id="confirmDelete"
            type="text"
            bind:value={confirmInput}
            placeholder="DELETE"
          />
        </div>
      {/if}

      {#if deleteError}
        <div class="modal-error">{deleteError}</div>
      {/if}

      <div class="modal-actions">
        <button class="btn-cancel ft-btn--secondary" on:click={closeModal}
          >Cancel</button
        >
        <form
          method="POST"
          action="?/confirmDelete"
          use:enhance={() => {
            deleteLoading = true;
            return async ({ result }) => {
              const deleteResult = deleteResultOf(result);
              if (result.type === "success" && deleteResult?.success) {
                handleDeleteSuccess();
              } else {
                deleteError = deleteResult?.error ?? "Delete failed";
                deleteLoading = false;
              }
            };
          }}
        >
          <input type="hidden" name="uuidHex" value={deleteTarget.uuidHex} />
          <input
            type="hidden"
            name="force"
            value={requiresForce ? "true" : "false"}
          />
          <button
            type="submit"
            class="btn-delete"
            disabled={deleteLoading ||
              (requiresForce && confirmInput !== "DELETE")}
          >
            {deleteLoading ? "Deleting..." : "Delete"}
          </button>
        </form>
      </div>
    </div>
  </div>
{/if}

<style lang="scss">
  @import "../../style";

  .hidden-submit {
    display: none;
  }

  .success-banner {
    background-color: #f0fdf4;
    border: 1px solid #bbf7d0;
    color: var(--gain);
    padding: 10px 40px;
    font-size: 0.85rem;
    font-weight: 600;
  }

  .error-banner {
    background-color: var(--error-bg);
    border: 1px solid var(--error);
    color: var(--error);
    padding: 10px 40px;
    font-size: 0.85rem;
    font-weight: 600;
  }

  /* Modal overlay */
  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: rgba(0, 0, 0, 0.6);
    display: flex;
    align-items: center;
    justify-content: center;
    z-index: 1000;
  }

  .modal-content {
    background-color: #ffffff;
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 24px;
    max-width: 520px;
    width: 90%;
    color: var(--body);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
  }

  .modal-title {
    font-size: 1.25rem;
    font-weight: 700;
    margin-bottom: 12px;
  }

  .modal-question {
    font-size: 0.9rem;
    margin-bottom: 16px;

    strong {
      color: var(--gain);
    }
  }

  .affected-summary {
    background-color: #fff8e6;
    border: 1px solid #e8c46a;
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 0.85rem;
    margin-bottom: 12px;
    color: #6b4a00;
  }

  .affected-list,
  .warnings-box {
    margin-bottom: 12px;
    font-size: 0.8rem;

    strong {
      display: block;
      margin-bottom: 4px;
    }

    ul {
      margin: 0;
      padding-left: 1.2em;
      list-style: disc;

      li {
        margin-bottom: 2px;
      }
    }
  }

  .warnings-box {
    background-color: var(--error-bg);
    border: 1px solid var(--error);
    border-radius: 8px;
    padding: 8px 12px;
    color: var(--error);
  }

  .force-confirm {
    margin-bottom: 12px;

    label {
      display: block;
      font-size: 0.8rem;
      margin-bottom: 6px;
      strong {
        color: var(--error);
      }
    }

    // US-521: the attribute selector keeps the error border winning over
    // the shared ft-form.css input rule; fill and text come from it.
    input[type="text"] {
      width: 100%;
      border: 1px solid var(--error);
      box-sizing: border-box;
    }
  }

  .modal-error {
    background-color: var(--error-bg);
    color: var(--error);
    border-radius: 8px;
    padding: 8px 12px;
    font-size: 0.8rem;
    margin-bottom: 12px;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 10px;
    margin-top: 16px;
  }

  // US-521: Cancel is the white secondary button (ft-form.css).
  .btn-cancel {
    white-space: nowrap;
  }

  .btn-delete {
    padding: 8px 20px;
    border: none;
    border-radius: 4px;
    background-color: var(--error);
    color: white;
    font-size: 0.85rem;
    font-weight: 600;
    cursor: pointer;

    &:hover:not(:disabled) {
      background-color: #a33049;
    }
    &:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
  }
</style>
