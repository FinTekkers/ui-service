<!-- US-526: the positions error in the Pro shell (a PublicShell here
     would draw a second nav): the shared card, the same text and Retry,
     plus the way home. -->
<script lang="ts">
  import { page } from "$app/stores";
  import ProCard from "../../../../components/pro/ProCard.svelte";
  import { homeLinkFor } from "$lib/notFoundLink";

  const home = homeLinkFor(true);
</script>

<ProCard
  title="Something went wrong"
  headingId="positions-error-title"
  scroll={false}
>
  <div class="error-body">
    <p class="error-message">
      {$page.error?.message ?? "An unexpected error occurred"}
    </p>
    <div class="error-actions">
      <button class="ft-btn" on:click={() => location.reload()}>Retry</button>
      <a class="home-link" href={home.href}>{home.label}</a>
    </div>
  </div>
</ProCard>

<style lang="scss">
  .error-body {
    padding: 4px 16px 20px;
    overflow-wrap: anywhere;
  }

  .error-message {
    color: var(--muted);
    margin: 0 0 16px;
    line-height: 1.5;
  }

  .error-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 20px;
  }

  .home-link {
    color: var(--accent);
    font-weight: 600;
  }
</style>
