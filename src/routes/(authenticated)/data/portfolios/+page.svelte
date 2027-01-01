<script lang="ts">
  import Portfolio from "../../../../components/widgets/PortfolioGrid.svelte";
  import DeleteConfirmModal from "../../../../components/widgets/DeleteConfirmModal.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import { enhance } from "$app/forms";
  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteTarget: { name: string; uuidHex: string } | null = null;
  let showModal = false;
  let deleteLoading = false;
  let deleteError = "";
  let deleteSuccess = "";
  let dryRunSubmitBtn: HTMLButtonElement;

  $: rows = Array.isArray(data.portfolioData)
    ? data.portfolioData
    : [data.portfolioData];

  $: dryRunResult = form?.deleteResult;
  $: dryRunUuid = form?.uuidHex;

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
    e: CustomEvent<{ name: string; uuidHex: string }>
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
    deleteSuccess = `Portfolio "${deleteTarget?.name}" deleted successfully.`;
    deleteTarget = null;
    setTimeout(() => {
      window.location.reload();
    }, 1500);
  }
</script>

<ProPageHeader group="Portfolios" title="Portfolios" />

{#if deleteSuccess}
  <div class="success-banner" role="status">{deleteSuccess}</div>
{/if}
{#if deleteError && !showModal}
  <div class="error-banner" role="alert">{deleteError}</div>
{/if}

<Portfolio {rows} on:requestDelete={handleRequestDelete} />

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
  entityName={deleteTarget?.name ?? ""}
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
