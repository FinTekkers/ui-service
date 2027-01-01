<script lang="ts">
  import { goto } from "$app/navigation";
  import SecurityDetail from "../../../../../components/widgets/SecurityDetail.svelte";
  import SecurityDeleteFlow from "../../../../../components/widgets/SecurityDeleteFlow.svelte";
  import CashflowSchedule from "../../../../../components/widgets/CashflowSchedule.svelte";
  import SecurityExtrasSections from "../../../../../components/widgets/SecurityExtrasSections.svelte";
  import OptionValuationCard from "../../../../../components/widgets/OptionValuationCard.svelte";

  export let data: import("./$types").PageData;
  export let form: import("./$types").ActionData;

  let deleteFlow: SecurityDeleteFlow;
</script>

<a class="back-link" href="/data/securities">← Securities</a>

<SecurityDeleteFlow
  bind:this={deleteFlow}
  {form}
  onDeleted={() => goto("/data/securities")}
/>

{#if data.security}
  <SecurityDetail
    security={data.security}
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
  <div class="unavailable" role="alert">
    <p class="unavailable-banner">Could not load this security.</p>
    <h2 class="unavailable-title">Security unavailable</h2>
    <p>The page shows no fields, never default values.</p>
  </div>
{/if}

<style lang="scss">
  @import "../../../../../styles/variables";

  .back-link {
    display: inline-block;
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 24px 0 0;
    color: $tealwhite;
    text-decoration: underline;
  }

  .unavailable {
    margin: 24px 0;
    padding: 20px 24px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
  }

  .unavailable-banner {
    color: $error;
    font-weight: 600;
    margin-bottom: 12px;
  }

  .unavailable-title {
    font-size: 1.05rem;
    font-weight: 700;
    margin-bottom: 4px;
  }

  // US-487: on a phone, the same 12px side margins as SecurityDetail.
  @media screen and (max-width: $breakingpoint_mobile) {
    .back-link {
      margin: 16px 0 0;
    }

    .unavailable {
      margin: 16px 0;
    }
  }
</style>
