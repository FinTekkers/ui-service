<!-- Free data explorer nav, from the owner's DataExplorer.dc.html artboard.
     `current` is the section the page is in: the Free data explorer,
     Contact (/contactus, US-356) or AI Benchmark (/benchmark, US-386).
     `home` (the homepage, US-407) matches no link, so nothing is
     highlighted. US-522: `pro` marks the signed-in Pro section, and
     `user` switches the right side to Pro, the name and Log out.
     Without `user` the markup is exactly as before, so /free is unchanged. -->
<script context="module" lang="ts">
  /** The phone panel's id, shared with ProPhoneMenu (its aria-controls). */
  export const PRO_PHONE_MENU_ID = "pro-phone-menu";
</script>

<script lang="ts">
  import { base } from "$app/paths";

  // Base-prefixed href, as $lib/links's menuHref — inlined because
  // free-mock-guard keeps $lib/ outside the Free tree's imports.
  const proHref = (url: string): string =>
    url.startsWith("/") ? base + url : url;

  export let current: "free" | "contact" | "benchmark" | "home" | "pro" =
    "free";
  /** Signed-in account, or null on the public site. */
  export let user: { navName: string | null } | null = null;
  /** The phone menu's open state; the layout binds to it. */
  export let menuOpen = false;

  let menuButton: HTMLButtonElement | null = null;

  // The toggle, Escape handling and focus return stay next to the button:
  // the layout only binds menuOpen and closes it after a choice.
  function onKeyDown(event: KeyboardEvent) {
    if (!user || !menuOpen || event.key !== "Escape") return;
    menuOpen = false;
    menuButton?.focus();
  }
</script>

<svelte:window on:keydown={onKeyDown} />

<header class="free-nav" class:signed-in={user !== null}>
  <nav aria-label="Primary" class="container">
    <a href="/" class="brand">
      <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="1" y="1" width="26" height="26" rx="6" fill="#0D1B2A" />
        <path
          d="M8 19V9h10M8 14h7"
          stroke="#FFFFFF"
          stroke-width="2.4"
          fill="none"
          stroke-linecap="round"
        />
        <circle cx="20" cy="19" r="2" fill="#1D4ED8" />
      </svg>
      <span>Fintekkers</span>
    </a>
    <div class="links">
      <!-- "true", not "page": every /free/* page is in this section, but
           only /free itself is the link's page. -->
      <a
        href="/free"
        aria-current={current === "free" ? "true" : undefined}
        class={current === "free" ? "current" : "text-link"}
        >Free data explorer</a
      >
      <a
        href="/benchmark"
        aria-current={current === "benchmark" ? "page" : undefined}
        class={current === "benchmark" ? "current" : "text-link"}
        >AI Benchmark</a
      >
      {#if user}
        <!-- "true", not "page": every Pro page is in this section, so the
             side menu's link keeps the page's single aria-current="page". -->
        <a
          href={proHref("/data/portfolios")}
          aria-current={current === "pro" ? "true" : undefined}
          class={current === "pro" ? "current" : "text-link"}>Pro</a
        >
      {:else}
        <a href="/login" class="pro">Pro register/login</a>
      {/if}
      <a
        href="/contactus"
        aria-current={current === "contact" ? "page" : undefined}
        class={current === "contact" ? "current" : "text-link"}>Contact</a
      >
      {#if user}
        <span class="divider" aria-hidden="true" />
        <a href={proHref("/data/profile")} class="account"
          >{user.navName ?? "Profile"}</a
        >
        <a href={proHref("/logout")} class="account-logout">Log out</a>
      {/if}
    </div>
    {#if user}
      <button
        type="button"
        class="menu-button"
        aria-expanded={menuOpen}
        aria-controls={PRO_PHONE_MENU_ID}
        bind:this={menuButton}
        on:click={() => (menuOpen = !menuOpen)}
        >{menuOpen ? "Close" : "Menu"}</button
      >
    {/if}
  </nav>
</header>

<style>
  .free-nav {
    background: #ffffff;
    border-bottom: 1px solid var(--line);
  }
  nav {
    padding-top: 16px;
    padding-bottom: 16px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    text-decoration: none;
    color: var(--ink);
  }
  .brand span {
    font-weight: 700;
    font-size: 19px;
    letter-spacing: -0.01em;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 24px;
    font-size: 15px;
  }
  .current {
    color: var(--ink);
    font-weight: 600;
    text-decoration: none;
    padding: 12px 0;
    border-bottom: 2px solid var(--accent);
  }
  .text-link {
    color: #33404f;
    text-decoration: none;
    padding: 12px 0;
  }
  .text-link:hover {
    color: var(--accent);
  }
  .pro {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 18px;
    border-radius: 8px;
    background: var(--ink);
    color: #ffffff;
    text-decoration: none;
    font-weight: 600;
  }
  .pro:hover {
    background: #1c2e44;
  }
  .divider {
    width: 1px;
    height: 24px;
    background: var(--line);
  }
  .account,
  .account-logout {
    color: var(--body);
    text-decoration: none;
    padding: 12px 0;
  }
  .account {
    font-weight: 600;
  }
  .account:hover,
  .account-logout:hover {
    color: var(--accent);
  }
  .signed-in .account:focus-visible,
  .signed-in .account-logout:focus-visible,
  .signed-in .menu-button:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .menu-button {
    display: none;
    font: inherit;
    cursor: pointer;
    min-height: 44px;
    padding: 0 14px;
    box-sizing: border-box;
    border: 1px solid var(--control-line);
    border-radius: 8px;
    background: #ffffff;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }
  /* Signed-in phones only: /free keeps its wrapping links. */
  @media (max-width: 899px) {
    .signed-in nav {
      padding-top: 10px;
      padding-bottom: 10px;
    }
    .signed-in .links {
      display: none;
    }
    .signed-in .menu-button {
      display: inline-flex;
      align-items: center;
    }
  }
</style>
