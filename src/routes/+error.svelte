<!-- US-526: the not-found and error page in the Free shell: one white
     card with one plain sentence and a link home — to the portfolios
     when signed in, to the Free data explorer when not. -->
<script lang="ts">
  import { page } from "$app/stores";
  import PublicShell from "../components/free/PublicShell.svelte";
  import { homeLinkFor } from "$lib/notFoundLink";
  import "$lib/styles/ft-form.css";

  $: home = homeLinkFor($page.data.signedIn === true);
</script>

<svelte:head>
  <title>
    {$page.status === 404 ? "Page not found" : `Error ${$page.status}`} · Fintekkers
  </title>
</svelte:head>

<PublicShell current="home">
  <div class="missing ft-form">
    <section class="card form-card" aria-labelledby="missing-title">
      {#if $page.status === 404}
        <h1 id="missing-title" class="section-title">Page not found</h1>
        <p class="lede">This page doesn't exist.</p>
      {:else}
        <h1 id="missing-title" class="section-title">
          {$page.status}: {$page.error?.message}
        </h1>
      {/if}
      <p class="home">
        <a href={home.href}>{home.label}</a>
      </p>
    </section>
  </div>
</PublicShell>

<style>
  .missing {
    max-width: 560px;
    padding-top: 48px;
  }

  .home {
    margin: 0;
  }

  .home a {
    color: var(--accent);
    font-weight: 600;
  }
</style>
