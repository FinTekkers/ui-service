<script>
  import { page } from "$app/stores";
  import ProCard from "../../../../../components/pro/ProCard.svelte";
</script>

<a class="pro-back" href="/data/securities">← Securities</a>

<ProCard
  title={$page.status === 404 ? "Security not found" : String($page.status)}
  headingId="security-error-title"
  scroll={false}
>
  <div class="error-body">
    {#if $page.status === 404}
      <p>No security in the ledger has this id.</p>
    {:else}
      <p>{$page.error?.message ?? "An unexpected error occurred"}</p>
    {/if}
  </div>
</ProCard>

<style lang="scss">
  .error-body {
    padding: 4px 16px 20px;
    overflow-wrap: anywhere;
  }

  .error-body p {
    margin: 0;
  }
</style>
