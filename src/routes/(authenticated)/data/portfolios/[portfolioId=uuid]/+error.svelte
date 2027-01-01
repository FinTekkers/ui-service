<script>
  import { page } from "$app/stores";
</script>

<div class="not-found">
  {#if $page.status === 404}
    <h2 class="not-found-title">Portfolio not found</h2>
  {:else}
    <h2 class="not-found-title">{$page.status}</h2>
    <p>{$page.error?.message ?? "An unexpected error occurred"}</p>
  {/if}
  <p><a href="/data/portfolios">Back to portfolios</a></p>
</div>

<style lang="scss">
  @import "../../../../../styles/variables";

  .not-found a {
    color: $tealwhite;
    text-decoration: underline;
  }

  .not-found {
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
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

  @media screen and (max-width: 640px) {
    .not-found {
      margin: 12px 0;
    }
  }
</style>
