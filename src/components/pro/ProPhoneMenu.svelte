<!-- US-522: the phone menu panel. Rendered only while open, in the page
     flow under the header — not a fixed overlay, so the page stays the
     only thing that scrolls. Hidden at 900px and up even when open. -->
<script lang="ts">
  import { menuHref } from "$lib/links";
  import { PRO_PHONE_MENU_ID } from "../free/FreeNav.svelte";
  import ProSideMenu from "./ProSideMenu.svelte";

  export let pathname: string;
  export let open: boolean;
</script>

{#if open}
  <div id={PRO_PHONE_MENU_ID} class="pro-phone-menu">
    <ProSideMenu {pathname} variant="phone" />
    <div class="site-links">
      <a href={menuHref("/free")}>Free data explorer</a>
      <a href={menuHref("/benchmark")}>AI Benchmark</a>
      <a href={menuHref("/contactus")}>Contact</a>
      <a href={menuHref("/data/profile")}>Profile</a>
      <a href={menuHref("/logout")}>Log out</a>
    </div>
  </div>
{/if}

<style>
  .pro-phone-menu {
    background: #ffffff;
    padding: 20px 4px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .site-links {
    border-top: 1px solid var(--line);
    margin: 0 12px;
    padding-top: 12px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    font-size: 15px;
  }
  .site-links a {
    min-height: 44px;
    display: flex;
    align-items: center;
    color: var(--body);
    text-decoration: none;
  }
  .site-links a:hover {
    color: var(--accent);
  }
  @media (min-width: 900px) {
    .pro-phone-menu {
      display: none;
    }
  }
</style>
