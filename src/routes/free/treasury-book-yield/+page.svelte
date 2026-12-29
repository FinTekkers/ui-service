<!-- /free/treasury-book-yield (US-507): the Fed's SOMA book yield: the
     yield at the price paid for its bills, notes and bonds, against
     Treasury marketable debt and the funds target. (US-505's average
     coupon, swapped for the book yield.) The chart card waits for the
     server load's streamed searches (data.streamed.bookYield); the code
     samples need no search. US-509: two more streamed cards under it:
     where book yields settle, then the interest cost. -->
<script lang="ts">
  import FreeCodeCard from "../../../components/free/FreeCodeCard.svelte";
  import SomaCouponRate from "../../../components/free/soma/SomaCouponRate.svelte";
  import SomaInterestCost from "../../../components/free/soma/SomaInterestCost.svelte";
  import SomaTabs from "../../../components/free/soma/SomaTabs.svelte";
  import SomaYieldProjection from "../../../components/free/soma/SomaYieldProjection.svelte";
  import SomaWeekPicker from "../../../components/free/soma/SomaWeekPicker.svelte";
  import pySample from "$lib/free/samples/soma-coupon.py?raw";
  import tsSample from "$lib/free/samples/soma-coupon.ts?raw";
  import { SOMA_BOOK_YIELD_CODE_NOTE } from "$lib/free/soma";
  import type { PageData } from "./$types";

  export let data: PageData;
</script>

<svelte:head>
  <title
    >Federal Reserve SOMA book yield · Free data explorer · Fintekkers</title
  >
</svelte:head>

<header class="page-header">
  <h2 class="page-title">Federal Reserve SOMA book yield</h2>
  <SomaTabs current="coupon" />
</header>

<SomaWeekPicker asOf={data.asOf} today={data.today} />

{#await data.streamed.bookYield}
  <SomaCouponRate bookYield={null} asOfLabel={data.asOfLabel} />
{:then bookYield}
  <SomaCouponRate {bookYield} asOfLabel={data.asOfLabel} />
{/await}

{#await data.streamed.projection}
  <SomaYieldProjection projection={null} />
{:then projection}
  <SomaYieldProjection {projection} />
{/await}

{#await data.streamed.interest}
  <SomaInterestCost interest={null} />
{:then interest}
  <SomaInterestCost {interest} />
{/await}

<section aria-labelledby="code-title" class="code-section">
  <div class="code-intro">
    <p class="eyebrow">Use it in code</p>
    <h2 id="code-title">Pull the SOMA book yield from the API</h2>
    <p>
      This page makes two <code>Transaction.Search</code> calls. The samples
      make the same calls and return the trades. Put your key in
      <code>$FINTEKKERS_API_KEY</code>.
    </p>
    <a href="https://github.com/FinTekkers/ledger-models"
      >See the ledger-models docs</a
    >
  </div>
  <div class="code-cards">
    <FreeCodeCard
      title="The transaction searches"
      lang="TypeScript"
      source={tsSample}
      note={SOMA_BOOK_YIELD_CODE_NOTE}
    />
    <FreeCodeCard
      title="The transaction searches"
      lang="Python"
      source={pySample}
      note={SOMA_BOOK_YIELD_CODE_NOTE}
    />
  </div>
</section>

<style>
  .page-header {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .page-title {
    margin: 0;
    font-size: clamp(28px, 3.4vw, 40px);
    line-height: 1.15;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .code-section {
    background: var(--ink);
    color: #e6eaf0;
    border-radius: 12px;
    padding: clamp(24px, 4vw, 40px);
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
  }
  .code-intro {
    flex: 1 1 280px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .code-intro .eyebrow {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    font-weight: 500;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: #8fb8ff;
  }
  .code-intro h2 {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
    color: #ffffff;
  }
  .code-intro p {
    margin: 0;
    font-size: 16px;
    line-height: 1.6;
    color: #c3ccd8;
  }
  .code-intro code {
    font-family: var(--mono);
    font-size: 14px;
    color: #ffffff;
  }
  .code-intro a {
    color: #8fb8ff;
    font-weight: 600;
  }
  .code-cards {
    flex: 2 1 480px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
</style>
