<!-- US-444: the links between the two SOMA pages, Holdings (/free/soma)
     and Profit and loss (/free/soma-pnl), from the approved design.
     `current` marks the page shown. -->
<script lang="ts">
  export let current: "holdings" | "pnl";

  const TABS = [
    { id: "holdings", label: "Holdings", href: "/free/soma" },
    { id: "pnl", label: "Profit and loss", href: "/free/soma-pnl" },
  ] as const;
</script>

<nav aria-label="SOMA pages">
  {#each TABS as tab}
    <a
      href={tab.href}
      aria-current={tab.id === current ? "page" : undefined}
      class:current={tab.id === current}>{tab.label}</a
    >
  {/each}
</nav>

<style>
  nav {
    display: flex;
    gap: 24px;
    border-bottom: 1px solid var(--line);
  }
  a {
    padding: 12px 0;
    font-size: 16px;
    font-weight: 500;
    text-decoration: none;
    color: var(--muted);
  }
  a:hover {
    color: var(--ink);
  }
  a.current {
    font-weight: 600;
    color: var(--ink);
    box-shadow: inset 0 -3px 0 var(--accent);
  }
</style>
