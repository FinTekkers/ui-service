<!-- US-444: the links between the SOMA pages, Holdings (/free/soma),
     Profit and loss (/free/soma-pnl) and Average coupon
     (/free/soma-coupon, US-505), from the approved design.
     `current` marks the page shown. -->
<script lang="ts">
  export let current: "holdings" | "pnl" | "coupon";

  const TABS = [
    { id: "holdings", label: "Holdings", href: "/free/soma" },
    { id: "pnl", label: "Profit and loss", href: "/free/soma-pnl" },
    { id: "coupon", label: "Average coupon", href: "/free/soma-coupon" },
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
    flex-wrap: wrap;
    gap: 8px 24px;
    border-bottom: 1px solid var(--line);
  }
  a {
    padding: 12px 0;
    font-size: 16px;
    font-weight: 500;
    text-decoration: none;
    color: var(--muted);
    white-space: nowrap;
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
