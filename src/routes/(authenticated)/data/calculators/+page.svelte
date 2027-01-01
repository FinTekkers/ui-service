<script lang="ts">
  import { goto } from "$app/navigation";
  import ProPageHeader from "../../../../components/pro/ProPageHeader.svelte";
  import BondCalculator from "../../../../components/widgets/BondCalculator.svelte";
  import TipsCalculator from "../../../../components/widgets/TipsCalculator.svelte";
  import FrnCalculator from "../../../../components/widgets/FrnCalculator.svelte";
  export let data: import("./$types").PageData;

  const tabs = ["Bond Pricer", "TIPS Pricer", "FRN Pricer"];
  const tabMap: Record<string, string> = {
    tips: "TIPS Pricer",
    frn: "FRN Pricer",
    bond: "Bond Pricer",
  };
  let activeTab = tabMap[data.activeTab] ?? "Bond Pricer";

  // The securities list is streamed; the TIPS Pricer needs it for the
  // CUSIP suggestions and the coupon/maturity note (US-229). US-237: the
  // Bond and FRN Pricers' suggestions come from the same stream.
  type Streamed = Awaited<typeof data.streamed.securities>;
  let bondSecurities: Streamed["bondSecurities"] = [];
  let tipsSecurities: Streamed["tipsSecurities"] = [];
  let frnSecurities: Streamed["frnSecurities"] = [];
  $: Promise.resolve(data.streamed?.securities).then((s) => {
    if (!s) return;
    bondSecurities = s.bondSecurities;
    tipsSecurities = s.tipsSecurities;
    frnSecurities = s.frnSecurities;
  });

  // US-229: rerun `load` for the Current CPI lookup. Widget state survives
  // because the page stays mounted. `load` reads request.url, which Kit
  // does not track, so a new query alone would not rerun it.
  function lookupCpi(e: CustomEvent<URLSearchParams>) {
    goto(`/data/calculators?${e.detail.toString()}`, {
      replaceState: true,
      keepFocus: true,
      noScroll: true,
      invalidateAll: true,
    });
  }
</script>

<ProPageHeader
  group="Tools"
  title="Calculators"
  lede="Price a bond, TIPS or floating-rate note, by CUSIP or by hand."
/>

<!-- Tab bar -->
<div class="pro-tabs" role="tablist" aria-label="Calculators">
  {#each tabs as tab}
    <button
      class="pro-tab"
      role="tab"
      aria-selected={activeTab === tab}
      on:click={() => (activeTab = tab)}
    >
      {tab}
    </button>
  {/each}
</div>

{#if activeTab === "Bond Pricer"}
  <BondCalculator result={data.result} securities={bondSecurities} />
{:else if activeTab === "TIPS Pricer"}
  <TipsCalculator
    result={data.tipsResult}
    cpi={data.tipsCpi}
    securities={tipsSecurities}
    on:cpilookup={lookupCpi}
  />
{:else if activeTab === "FRN Pricer"}
  <FrnCalculator result={data.frnResult} securities={frnSecurities} />
{/if}
