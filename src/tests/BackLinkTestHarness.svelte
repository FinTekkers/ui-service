<script lang="ts">
  /**
   * Test harness that mirrors the positions page header's back link
   * (ProPageHeader with backHref="/data/portfolios" when portfolioId is
   * present) from src/routes/(authenticated)/data/positions/+page.svelte.
   * Used for isolated unit testing without the heavy page dependencies.
   */
  import ProPageHeader from "../components/pro/ProPageHeader.svelte";

  export let portfolioId: string | null | undefined = null;
</script>

<ProPageHeader
  group="Holdings"
  title="Positions"
  backHref={portfolioId ? "/data/portfolios" : null}
  backLabel="Portfolios"
/>
