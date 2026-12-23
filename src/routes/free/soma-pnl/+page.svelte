<!-- /free/soma-pnl (US-444): did the Fed's SOMA Treasury portfolio make or
     lose money, in the owner's approved design (22 Dec 2026). The ledger
     blocks (SomaPnlView) wait for the server load's streamed searches
     (data.streamed.pnl); what the page does and doesn't count, from the
     Fed's published figures, and the code samples need no search. -->
<script lang="ts">
  import FreeCodeCard from "../../../components/free/FreeCodeCard.svelte";
  import SomaPnlView from "../../../components/free/soma/SomaPnlView.svelte";
  import SomaTabs from "../../../components/free/soma/SomaTabs.svelte";
  import pySample from "$lib/free/samples/soma-pnl.py?raw";
  import tsSample from "$lib/free/samples/soma-pnl.ts?raw";
  import { SOMA_PNL_CODE_NOTE, countNotes } from "$lib/free/somaPnl";
  import type { PageData } from "./$types";

  export let data: PageData;

  const COUNT_NOTES = countNotes();
</script>

<svelte:head>
  <title
    >Federal Reserve SOMA profit and loss · Free data explorer · Fintekkers</title
  >
</svelte:head>

<header class="page-header">
  <h2 class="page-title">Federal Reserve SOMA profit and loss</h2>
  <SomaTabs current="pnl" />
</header>

{#await data.streamed.pnl}
  <section class="card loading" aria-labelledby="pnl-loading">
    <h2 id="pnl-loading" class="question">
      Did the Fed’s Treasury portfolio make or lose money?
    </h2>
    <p>Loading the ledger’s figures for 2010 to today…</p>
  </section>
{:then pnl}
  <SomaPnlView {pnl} />
{/await}

<section class="card counts" aria-labelledby="counts-title">
  <h2 id="counts-title" class="section-title">
    What this does and doesn’t count
  </h2>
  <div class="count-grid">
    {#each COUNT_NOTES as note}
      <div>
        <h3>{note.title}</h3>
        <p>{note.body}</p>
      </div>
    {/each}
  </div>
</section>

<section aria-labelledby="code-title" class="code-section">
  <div class="code-intro">
    <p class="eyebrow">Use it in code</p>
    <h2 id="code-title">Pull SOMA profit and loss from the API</h2>
    <p>
      This page makes one <code>Position.Search</code> call per date: 31
      December 2010 to 2025 and the latest week. The samples make the same calls
      and return the positions. Put your key in
      <code>$FINTEKKERS_API_KEY</code>.
    </p>
    <a href="https://github.com/FinTekkers/ledger-models"
      >See the ledger-models docs</a
    >
  </div>
  <div class="code-cards">
    <FreeCodeCard
      title="The position searches"
      lang="TypeScript"
      source={tsSample}
      note={SOMA_PNL_CODE_NOTE}
    />
    <FreeCodeCard
      title="The position searches"
      lang="Python"
      source={pySample}
      note={SOMA_PNL_CODE_NOTE}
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
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: clamp(20px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }
  .question {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--muted);
  }
  .loading p {
    margin: 0;
    font-family: var(--mono);
    font-size: 14px;
    color: var(--muted);
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .count-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 24px 32px;
  }
  .count-grid h3 {
    margin: 0 0 8px;
    font-size: 17px;
    font-weight: 700;
  }
  .count-grid p {
    margin: 0;
    font-size: 15px;
    line-height: 1.6;
    color: #33404f;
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
