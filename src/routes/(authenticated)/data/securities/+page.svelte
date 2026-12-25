<script lang="ts">
  import Security from "../../../../components/widgets/SecurityGrid.svelte";
  import SecurityDetail from "../../../../components/widgets/SecurityDetail.svelte";
  import SecuritySelect from "../../../../components/widgets/SecuritySelect.svelte";
  import SecurityDeleteFlow from "../../../../components/widgets/SecurityDeleteFlow.svelte";
  import SecurityExtrasSections from "../../../../components/widgets/SecurityExtrasSections.svelte";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteFlow: SecurityDeleteFlow;
</script>

<SecuritySelect />

<!-- US-471: create an option (the ledger checks it). -->
<div class="new-security-row">
  <a class="new-security-link" href="/data/securities/new">New option</a>
</div>

<SecurityDeleteFlow
  bind:this={deleteFlow}
  {form}
  onDeleted={() => window.location.reload()}
/>

{#if Array.isArray(data.security) && data.security.length === 1}
  <SecurityDetail
    security={data.security[0]}
    on:requestDelete={(e) => deleteFlow.request(e.detail)}
  />
  <SecurityExtrasSections extras={data.extras} />
{:else}
  <Security
    rows={Array.isArray(data.security) ? data.security : [data.security]}
    on:requestDelete={(e) => deleteFlow.request(e.detail)}
  />
{/if}

<style lang="scss">
  @import "../../../../styles/variables";

  .new-security-row {
    margin: 12px 40px 0;
  }

  .new-security-link {
    color: $tealwhite;
    text-decoration: underline;
    font-weight: 600;
  }
</style>
