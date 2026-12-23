<!-- /benchmark/methodology (US-389): "How the Valuation Bench works", from
     the approved design, in the public-site shell. A back link and the
     header, then six sections in order: tracks, areas and levels, products
     covered, how answers are checked and scored, practice set, and get your
     model on the board. Static: no load, no fetch, no form. Copy lives in
     $lib/benchmark/methodology. US-462: the back link's line also names
     the commit of docs/site/methodology-page.md the copy comes from. -->
<script lang="ts">
  import GetOnBoardCard from "../../../components/benchmark/methodology/GetOnBoardCard.svelte";
  import LevelsTableCard from "../../../components/benchmark/methodology/LevelsTableCard.svelte";
  import PracticeSetCard from "../../../components/benchmark/methodology/PracticeSetCard.svelte";
  import ProductsTableCard from "../../../components/benchmark/methodology/ProductsTableCard.svelte";
  import ScoringCard from "../../../components/benchmark/methodology/ScoringCard.svelte";
  import TracksCard from "../../../components/benchmark/methodology/TracksCard.svelte";
  import FreeHeader from "../../../components/free/FreeHeader.svelte";
  import PublicShell from "../../../components/free/PublicShell.svelte";
  import {
    MD_SOURCE_COMMIT,
    MD_SOURCE_PATH,
    MD_SOURCE_URL,
    METHOD_LEDE,
  } from "$lib/benchmark/methodology";
</script>

<svelte:head>
  <title>How the Valuation Bench works · Fintekkers</title>
</svelte:head>

<PublicShell current="benchmark">
  <div slot="header">
    <div class="back container">
      <p><a href="/benchmark">← Back to the leaderboard</a></p>
    </div>
    <FreeHeader
      eyebrow="AI benchmark · Method"
      title="How the Valuation Bench works"
      lede={METHOD_LEDE}
      fullWidthLede
    />
    <div class="source container">
      <p>
        Text from {MD_SOURCE_PATH} at commit
        <a href={MD_SOURCE_URL}><code>{MD_SOURCE_COMMIT}</code></a>
      </p>
    </div>
  </div>
  <TracksCard />
  <LevelsTableCard />
  <ProductsTableCard />
  <ScoringCard />
  <PracticeSetCard />
  <GetOnBoardCard />
</PublicShell>

<style>
  .back {
    padding-top: 24px;
  }
  .back p {
    margin: 0;
    font-size: 14px;
  }
  .back + :global(.free-header) {
    padding-top: 20px;
  }
  .source p {
    margin: 0;
    padding-bottom: 8px;
    font-size: 13px;
    color: var(--muted);
    overflow-wrap: anywhere;
  }
  code {
    font-family: var(--mono);
  }
  a {
    color: var(--accent);
  }
  a:hover {
    color: var(--accent-hover);
  }
</style>
