<!-- US-526: the portfolio error in the Pro shell (a PublicShell here
     would draw a second nav): the shared card, the same text, and the way
     home. -->
<script lang="ts">
  import { page } from "$app/stores";
  import ProCard from "../../../../../components/pro/ProCard.svelte";
  import { homeLinkFor } from "$lib/notFoundLink";

  const home = homeLinkFor(true);
</script>

<ProCard
  title={$page.status === 404 ? "Portfolio not found" : String($page.status)}
  headingId="portfolio-error-title"
  scroll={false}
>
  <div class="error-body">
    {#if $page.status !== 404}
      <p class="error-message">
        {$page.error?.message ?? "An unexpected error occurred"}
      </p>
    {/if}
    <p class="home">
      <a href={home.href}>{home.label}</a>
    </p>
  </div>
</ProCard>

<style lang="scss">
  .error-body {
    padding: 4px 16px 20px;
    overflow-wrap: anywhere;
  }

  .error-body p {
    margin: 0 0 8px;
  }

  .error-message {
    color: var(--muted);
    line-height: 1.5;
  }

  .home a {
    color: var(--accent);
    font-weight: 600;
  }
</style>
