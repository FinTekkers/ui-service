<!-- US-523: the shared Pro page header, modelled on FreeHeader: an optional
     back link, a mono blue group name, a 34px title (27px on a phone), one
     lede line, and the page's actions on the right. The look lives in
     src/styles/_pro.scss (.pro-head and friends). -->
<script lang="ts">
  export let group: string;
  export let title: string;
  export let lede: string | null = null;
  export let backHref: string | null = null;
  export let backLabel = "";
  export let headingId: string | null = null;
</script>

{#if backHref}
  <a class="pro-back" href={backHref}>← {backLabel}</a>
{/if}
<div class="pro-head">
  <div class="pro-head-main">
    <div class="pro-group">{group}</div>
    <h1 id={headingId}>{title}</h1>
    {#if lede}
      <p class="pro-lede">{lede}</p>
    {/if}
  </div>
  {#if $$slots.actions}
    <div class="pro-actions">
      <slot name="actions" />
    </div>
  {/if}
</div>
