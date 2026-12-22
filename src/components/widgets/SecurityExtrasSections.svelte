<!-- US-418: the sections under SecurityDetail. An absent key in `extras`
     means no section: corporate actions only for equities and ETFs, price
     history only when a series is stored. -->
<script lang="ts">
  import CorporateActionsSection from "./CorporateActionsSection.svelte";
  import PriceHistorySection from "./PriceHistorySection.svelte";
  import type { SecurityExtras } from "$lib/securityExtras";

  export let extras: SecurityExtras | undefined;
</script>

{#if extras?.corporateActions}
  <CorporateActionsSection section={extras.corporateActions} />
{/if}
{#if extras?.priceHistory}
  <PriceHistorySection section={extras.priceHistory} />
{/if}
