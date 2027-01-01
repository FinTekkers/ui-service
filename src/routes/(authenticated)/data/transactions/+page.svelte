<script lang="ts">
  import Transaction from "../../../../components/widgets/TransactionGrid.svelte";
  import TransactionSelect from "../../../../components/widgets/TransactionSelect.svelte";
  import DeleteConfirmModal from "../../../../components/widgets/DeleteConfirmModal.svelte";
  import OptionEventForm from "../../../../components/widgets/OptionEventForm.svelte";
  import { enhance } from "$app/forms";
  import { businessDateHeading } from "$lib/filters/businessDate";
  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteTarget: { id: string; uuidHex: string } | null = null;
  let showModal = false;
  let deleteLoading = false;
  let deleteError = "";
  let deleteSuccess = "";
  let dryRunSubmitBtn: HTMLButtonElement;

  $: dryRunResult = form?.deleteResult;
  $: dryRunUuid = form?.uuidHex;
  // US-473: the option event actions' result, preview or record.
  $: optionEvent = form && "optionEvent" in form ? form.optionEvent : null;

  $: if (dryRunResult && !dryRunResult.error && dryRunUuid) {
    showModal = true;
    deleteLoading = false;
  }
  $: if (dryRunResult?.error && !showModal) {
    deleteError = dryRunResult.error;
    deleteLoading = false;
  }

  $: if (deleteTarget && !showModal && dryRunSubmitBtn) {
    setTimeout(() => dryRunSubmitBtn?.click(), 0);
  }

  function handleRequestDelete(
    e: CustomEvent<{ id: string; uuidHex: string }>
  ) {
    deleteTarget = e.detail;
    deleteError = "";
    deleteSuccess = "";
  }

  function handleClose() {
    showModal = false;
    deleteTarget = null;
  }

  function handleDeleted() {
    showModal = false;
    deleteSuccess = `Transaction deleted successfully.`;
    deleteTarget = null;
    setTimeout(() => {
      window.location.reload();
    }, 1500);
  }
</script>

<h1 id="transactions-heading" class="page-heading">
  Transactions <span class="page-heading-scope"
    >— {businessDateHeading("transactions", data.businessDate)}</span
  >
</h1>

<TransactionSelect
  portfolioUniverse={data.portfolioUniverse ?? []}
  initialPortfolioId={data.portfolioId ?? ""}
  initialPortfolioName={data.portfolioName ?? ""}
  businessDate={data.businessDate}
/>

<OptionEventForm
  portfolioUniverse={data.portfolioUniverse ?? []}
  initialPortfolioId={data.portfolioId ?? ""}
  result={optionEvent}
/>

{#if deleteSuccess}
  <div class="success-banner">{deleteSuccess}</div>
{/if}
{#if deleteError && !showModal}
  <div class="error-banner">{deleteError}</div>
{/if}

<Transaction
  rows={Array.isArray(data.transactions)
    ? data.transactions
    : [data.transactions]}
  on:requestDelete={handleRequestDelete}
/>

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

<DeleteConfirmModal
  show={showModal}
  entityName={deleteTarget?.id ?? ""}
  uuidHex={deleteTarget?.uuidHex ?? ""}
  {dryRunResult}
  {deleteLoading}
  {deleteError}
  on:close={handleClose}
  on:deleted={handleDeleted}
/>

<style lang="scss">
  @import "../../../../style";
  .page-heading {
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 1.5rem 0 0;
    font-size: 1.5rem;
    font-weight: 800;
    overflow-wrap: anywhere;
  }
  .page-heading-scope {
    font-weight: 400;
    opacity: 0.85;
  }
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
    color: var(--error);
    padding: 10px 40px;
    font-size: 0.85rem;
    font-weight: 600;
  }
</style>
