<!-- US-522: the grouped Pro menu — 4 groups, 12 links from proMenuGroups.
     `pathname` marks the current page. `side` is the 208px desktop column
     (hidden under 900px); `phone` is the taller list inside the phone
     panel (hidden at 900px and up). -->
<script lang="ts">
  import { menuHref } from "$lib/links";
  import { proAriaCurrent, proMenuGroups } from "$lib/proMenu";

  export let pathname: string;
  export let variant: "side" | "phone" = "side";
</script>

<nav aria-label="Pro sections" class:phone={variant === "phone"}>
  {#each proMenuGroups as group}
    <div class="group">
      <div class="group-title">{group.title}</div>
      {#each group.links as link}
        {@const current = proAriaCurrent(link.url, pathname)}
        <a
          href={menuHref(link.url)}
          aria-current={current}
          class:current={current !== undefined}>{link.label}</a
        >
      {/each}
    </div>
  {/each}
</nav>

<style>
  nav {
    /* QA: a fixed 208px basis — flex-grow against the content's 999 gave
       ~185px, failing metric 1. */
    flex: 0 0 208px;
    /* US-522: hug its own height instead of stretching to the page's. */
    align-self: flex-start;
    display: flex;
    flex-direction: column;
    gap: 22px;
  }
  nav.phone {
    flex: none;
    align-self: stretch;
    gap: 16px;
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .group-title {
    font-family: var(--mono);
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--muted);
    padding: 0 12px 6px;
  }
  a {
    display: flex;
    align-items: center;
    min-height: 36px;
    padding: 0 12px;
    border-radius: 8px;
    font-size: 15px;
    text-decoration: none;
    color: var(--body);
  }
  nav.phone a {
    min-height: 44px;
  }
  a:hover {
    color: var(--accent);
  }
  a.current {
    background: #e8eefc;
    color: var(--accent);
    font-weight: 600;
  }
  a.current:hover {
    color: var(--accent);
  }
  a:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }
  @media (max-width: 899px) {
    nav:not(.phone) {
      display: none;
    }
  }
  @media (min-width: 900px) {
    nav.phone {
      display: none;
    }
  }
</style>
