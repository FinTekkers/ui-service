<script lang="ts">
  import { goto } from "$app/navigation";
  import SecurityDetail from "../../../../../components/widgets/SecurityDetail.svelte";
  import SecurityDeleteFlow from "../../../../../components/widgets/SecurityDeleteFlow.svelte";
  import CashflowSchedule from "../../../../../components/widgets/CashflowSchedule.svelte";
  import SecurityExtrasSections from "../../../../../components/widgets/SecurityExtrasSections.svelte";
  import OptionValuationCard from "../../../../../components/widgets/OptionValuationCard.svelte";
  import ProCard from "../../../../../components/pro/ProCard.svelte";
  import ProPageHeader from "../../../../../components/pro/ProPageHeader.svelte";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteFlow: SecurityDeleteFlow;
</script>

{#if data.security}
  <ProPageHeader
    group="Securities"
    title={data.security.identifier || "—"}
    lede={data.security.issuerName || null}
    backHref="/data/securities"
    backLabel="Securities"
  />

  <SecurityDeleteFlow
    bind:this={deleteFlow}
    {form}
    onDeleted={() => goto("/data/securities")}
  />

  <SecurityDetail
    security={data.security}
    hideHeading
    on:requestDelete={(e) => deleteFlow.request(e.detail)}
  />
  <!-- US-472: an option's Valuation card, streamed after the page. -->
  {#if data.streamed?.option}
    {#await data.streamed.option}
      <OptionValuationCard valuation={null} />
    {:then valuation}
      <OptionValuationCard {valuation} />
    {/await}
  {/if}
  {#if data.cashflows}
    <CashflowSchedule schedule={data.cashflows} />
  {/if}
  <SecurityExtrasSections extras={data.extras} />
{:else}
  <a class="pro-back" href="/data/securities">← Securities</a>

  <SecurityDeleteFlow
    bind:this={deleteFlow}
    {form}
    onDeleted={() => goto("/data/securities")}
  />

  <ProCard
    title="Security unavailable"
    headingId="security-unavailable-title"
    scroll={false}
  >
    <div class="unavailable-body" role="alert">
      <p class="unavailable-banner">Could not load this security.</p>
      <p>The page shows no fields, never default values.</p>
    </div>
  </ProCard>
{/if}

<style lang="scss">
  .unavailable-body {
    padding: 4px 16px 20px;
    overflow-wrap: anywhere;
  }

  .unavailable-banner {
    color: var(--error);
    font-weight: 600;
    margin: 0 0 12px;
  }

  .unavailable-body p:last-child {
    margin: 0;
  }
</style>
