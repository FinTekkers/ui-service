<script lang="ts">
  /**
   * Authenticated app shell — US-522 rebuilds it on the Free shell: FreeNav
   * (with Pro as the current section), the grouped ProSideMenu, the phone
   * panel and FreeFooter, in a 1440px frame. History: PR #127 dropped
   * per-grid overflow; PR #131 factored this layout using Option 1
   * (app-shell pinned, content-area owns scroll); the follow-up switched to
   * body scroll so the page is the only thing that scrolls up and down
   * (single-page-scrollbar.spec.ts guards it). US-521 moved the signed-in
   * look to the Free tokens; the content rules live in _pro.scss.
   */
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/stores";
  import FreeFooter from "../../components/free/FreeFooter.svelte";
  import FreeNav from "../../components/free/FreeNav.svelte";
  import ProPhoneMenu from "../../components/pro/ProPhoneMenu.svelte";
  import ProSideMenu from "../../components/pro/ProSideMenu.svelte";
  import PlexHead from "$lib/styles/PlexHead.svelte";
  // US-521: the Free tokens, the shared form controls and the Pro sheet.
  import "$lib/styles/ft-theme.css";
  import "$lib/styles/ft-form.css";
  import "../../styles/_pro.scss";

  export let data;

  let menuOpen = false;
  // A choice in the phone menu closes it.
  afterNavigate(() => (menuOpen = false));
</script>

<svelte:head>
  <PlexHead />
</svelte:head>

<div class="ft-free auth-shell">
  <FreeNav current="pro" user={{ navName: data.navName }} bind:menuOpen />
  <ProPhoneMenu pathname={$page.url.pathname} open={menuOpen} />
  <div class="container pro-frame">
    <ProSideMenu pathname={$page.url.pathname} />
    <main class="content-area">
      <slot />
    </main>
  </div>
  <FreeFooter />
</div>

<style lang="scss">
  // The root layout (src/routes/+layout.svelte) wraps everything in
  // Skeleton's <AppShell>, which hardcodes overflow:hidden + h-full on
  // its container chain (#appShell, the flex-auto content area, #page).
  // That makes #page its own scroll surface — competing with body. The
  // overrides below disable those constraints. They only take effect
  // while an (authenticated) route is mounted (SvelteKit scopes layout
  // CSS to its route subtree); login/landing pages keep the shell
  // pinned-to-viewport behavior they had before.
  :global(#appShell) {
    height: auto;
    overflow: visible;
  }
  :global(#appShell > div.flex-auto) {
    height: auto;
    overflow: visible;
    // US-521: let the content shrink below its min-content width, so a
    // wide grid scrolls inside its own card instead of widening the page.
    // No effect where content fits (1440 px and up look as before).
    min-width: 0;
  }
  :global(#page) {
    overflow: visible;
    flex: 1 1 auto;
    // US-521: same — the flex chain must not carry table min-content up
    // to the page.
    min-width: 0;
  }
  :global(#page > main#page-content) {
    overflow: visible;
  }

  // BRUTE-FORCE: body is the ONLY scroll container. No sticky, no inner
  // overflow rules anywhere in this subtree.
  :global(html) {
    overflow-y: scroll; // force always-visible track so layout doesn't
    // shift when content grows past one viewport
    overflow-x: auto;
  }
  :global(body) {
    overflow: visible;
  }

  // US-522: the signed-in pages use the Free frame, so the app shell's
  // Navbar (.navigation_bar) and SidebarNav (.mobile-nav) hide here, as
  // they do on the public site. Copies of this rule live in
  // PublicShell.svelte and src/routes/free/+layout.svelte; it stays in
  // the layouts rather than ft-theme.css, which US-521 also changes.
  :global(body:has(.ft-free) .navigation_bar),
  :global(body:has(.ft-free) .mobile-nav) {
    display: none;
  }

  // US-522: a column at least 100vh high, so on a short page the footer
  // sits at the bottom of the window instead of leaving a strip under it.
  .auth-shell {
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    font-family: var(--sans);
    color: var(--ink);
    background: var(--bg);
  }

  // The frame the nav, menu, content and footer share: 1440px max, 40px
  // sides, 16px on phones.
  .auth-shell :global(.container) {
    box-sizing: border-box;
    max-width: 1440px;
    margin: 0 auto;
    padding-left: 40px;
    padding-right: 40px;
  }

  .pro-frame {
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
    padding-top: 32px;
    padding-bottom: 56px;
    // US-522: the frame grows to fill the window, so the footer sits at
    // the bottom on a short page.
    flex: 1 0 auto;
    width: 100%;
    align-content: flex-start;
  }

  .content-area {
    flex: 999 1 560px;
    min-width: 0;
  }

  @media (max-width: 899px) {
    .auth-shell :global(.container) {
      padding-left: 16px;
      padding-right: 16px;
    }
    // No side column on phones: the content takes the full width.
    .pro-frame {
      gap: 0;
    }
  }
</style>
