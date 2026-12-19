<!-- Free data explorer page header, from the DataExplorer.dc.html artboard.
     The slot holds the dataset picker, on the right on wide screens.
     US-386: /benchmark reuses it with its own eyebrow, title and lede, and a
     mono `meta` line; the defaults are the Free data explorer's text.
     US-389: `fullWidthLede` lifts the lede's 38em cap so it spans the full
     width (/benchmark/methodology); off by default. -->
<script lang="ts">
  export let eyebrow = "Free data · no sign-up";
  export let title = "Free data explorer";
  export let lede =
    "Browse public portfolio data served by the Fintekkers API. Everything here is open to everyone, and every view can be pulled into your own code.";
  export let meta: string | null = null;
  export let fullWidthLede = false;
</script>

<section class="free-header container">
  <div class="intro">
    <p class="eyebrow">{eyebrow}</p>
    <h1>{title}</h1>
    <p class="lede" class:full={fullWidthLede}>{lede}</p>
    {#if meta}
      <p class="meta">{meta}</p>
    {/if}
  </div>
  {#if $$slots.default}
    <div class="picker">
      <slot />
    </div>
  {/if}
</section>

<style>
  .free-header {
    padding-top: 48px;
    padding-bottom: 32px;
    display: flex;
    flex-wrap: wrap;
    gap: 24px;
    align-items: flex-end;
    justify-content: space-between;
  }
  .intro {
    flex: 1 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .eyebrow {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
  }
  h1 {
    margin: 0;
    font-size: clamp(32px, 4vw, 48px);
    font-weight: 700;
    line-height: 1.08;
    letter-spacing: -0.025em;
    overflow-wrap: anywhere;
  }
  .lede {
    margin: 0;
    font-size: 17px;
    line-height: 1.6;
    color: var(--muted);
    max-width: 38em;
  }
  .lede.full {
    max-width: none;
  }
  .meta {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  .picker {
    flex: 0 1 340px;
    min-width: 0;
  }
</style>
