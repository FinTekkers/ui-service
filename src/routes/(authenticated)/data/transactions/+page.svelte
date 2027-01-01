<script lang="ts">
  import Transaction from "../../../../components/widgets/TransactionGrid.svelte";
  import TransactionSelect from "../../../../components/widgets/TransactionSelect.svelte";
  import DeleteConfirmModal from "../../../../components/widgets/DeleteConfirmModal.svelte";
  import OptionEventForm from "../../../../components/widgets/OptionEventForm.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import { enhance } from "$app/forms";
  import { businessDateNote } from "$lib/filters/businessDate";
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

  // US-524: the option event form sits closed behind the header button.
  // It starts open only when the actions answered (a submit without JS
  // still shows its result).
  let optionOpen = false;
  $: if (optionEvent) optionOpen = true;

  $: lede = `${businessDateNote(data.businessDate)}.`;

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

<ProPageHeader
  group="Holdings"
  title="Transactions"
  {lede}
  headingId="transactions-heading"
>
  <svelte:fragment slot="actions">
    <button
      type="button"
      class="ft-btn--secondary"
      aria-expanded={optionOpen}
      aria-controls="option-event-panel"
      on:click={() => (optionOpen = !optionOpen)}
      >Record an option event</button
    >
  </svelte:fragment>
</ProPageHeader>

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
  open={optionOpen}
/>

{#if deleteSuccess}
  <div class="success-banner" role="status">{deleteSuccess}</div>
{/if}
{#if deleteError && !showModal}
  <div class="error-banner" role="alert">{deleteError}</div>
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
  .hidden-submit {
    display: none;
  }
  .success-banner {
    background-color: #f0fdf4;
    border: 1px solid #bbf7d0;
    color: var(--gain);
    border-radius: 8px;
    padding: 12px 16px;
    margin: 0 0 24px;
    font-size: 15px;
    font-weight: 600;
  }
  .error-banner {
    background-color: var(--error-bg);
    color: var(--error);
    border-radius: 8px;
    padding: 12px 16px;
    margin: 0 0 24px;
    font-size: 15px;
    font-weight: 600;
  }
</style>
