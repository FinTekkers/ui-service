<script lang="ts">
  import Security from "../../../../components/widgets/SecurityGrid.svelte";
  import SecurityDetail from "../../../../components/widgets/SecurityDetail.svelte";
  import SecuritySelect from "../../../../components/widgets/SecuritySelect.svelte";
  import SecurityDeleteFlow from "../../../../components/widgets/SecurityDeleteFlow.svelte";
  import SecurityExtrasSections from "../../../../components/widgets/SecurityExtrasSections.svelte";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteFlow: SecurityDeleteFlow;
</script>

<ProPageHeader group="Reference" title="Securities">
  <svelte:fragment slot="actions">
    <!-- US-471: create an option (the ledger checks it). -->
    <a class="ft-btn--secondary" href="/data/securities/new">New option</a>
  </svelte:fragment>
</ProPageHeader>

<SecuritySelect />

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
