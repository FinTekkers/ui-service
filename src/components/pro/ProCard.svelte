<!-- US-523: the shared Pro card: title, count text and an optional link in
     the head, then the body, then an optional footer. With `scroll` (the
     default) the body sits in a .scroll div, the only place a wide table
     scrolls sideways; without it the body renders as given (for content
     with its own padding or scroll box). `showFooter` hides the footer
     when its content is conditional ($$slots is static, so an empty
     fragment would still leave the footer's padding). The look lives in
     src/styles/_pro.scss. -->
<script lang="ts">
  export let title: string;
  export let count: string | null = null;
  export let headingId: string;
  export let scroll = true;
  export let showFooter = true;
</script>

<section class="pro-card" aria-labelledby={headingId}>
  <div class="pro-card-head">
    <div class="pro-card-titles">
      <h2 id={headingId}>{title}</h2>
      {#if count}
        <span class="pro-card-count">{count}</span>
      {/if}
    </div>
    {#if $$slots.link}
      <div class="pro-card-link">
        <slot name="link" />
      </div>
    {/if}
  </div>
  {#if scroll}
    <div class="scroll pro-table-scroll">
      <slot />
    </div>
  {:else}
    <slot />
  {/if}
  {#if $$slots.footer && showFooter}
    <div class="pro-card-foot">
      <slot name="footer" />
    </div>
  {/if}
</section>
