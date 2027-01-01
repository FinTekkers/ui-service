<!-- US-523: one headline figure: label, 26px tabular value and a small
     note line. A figure that can't be worked out shows "—", never 0: the
     page passes the dash down as the value. The default slot holds an
     extra line under the note (the market value card's missing-markets
     count). The look lives in src/styles/_pro.scss. -->
<script lang="ts">
  export let label: string;
  export let value: string;
  export let note: string | null = null;
  export let testid: string;
</script>

<div class="pro-figure">
  <div class="pro-figure-label">{label}</div>
  <div class="pro-figure-value" data-testid={testid}>{value}</div>
  {#if note}
    <div class="pro-figure-note">{note}</div>
  {/if}
  <slot />
</div>
