<script>
  import { page } from "$app/stores";
</script>

<a class="back-link" href="/data/securities">← Securities</a>

<div class="not-found">
  {#if $page.status === 404}
    <h2 class="not-found-title">Security not found</h2>
    <p>No security in the ledger has this id.</p>
  {:else}
    <h2 class="not-found-title">{$page.status}</h2>
    <p>{$page.error?.message ?? "An unexpected error occurred"}</p>
  {/if}
</div>

<style lang="scss">
  @import "../../../../../styles/variables";

  .back-link {
    display: inline-block;
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 24px 0 0;
    color: $tealwhite;
    text-decoration: underline;
  }

  .not-found {
    margin: 24px 0;
    padding: 20px 24px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
    text-align: center;
  }

  .not-found-title {
    font-size: 1.05rem;
    font-weight: 700;
    margin-bottom: 4px;
  }
</style>
