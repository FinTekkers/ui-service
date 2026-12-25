<!-- /benchmark (US-386): the FinTekkers Valuation Bench leaderboard in the
     public-site shell, from the approved design (Option B, one tab per
     track): header, Leaderboard, convention errors, How it works and
     Contact us. Results come only from the published leaderboard.json
     (./+page.server.ts); without them the first two cards become one
     "Results unavailable" card and the rest still render. No form: contact
     goes through /contactus. -->
<script lang="ts">
  import ConventionErrorsCard from "../../components/benchmark/ConventionErrorsCard.svelte";
  import HowItWorksCard from "../../components/benchmark/HowItWorksCard.svelte";
  import LeaderboardCard from "../../components/benchmark/LeaderboardCard.svelte";
  import FreeHeader from "../../components/free/FreeHeader.svelte";
  import PublicShell from "../../components/free/PublicShell.svelte";
  import {
    ALL,
    findRow,
    formatMeta,
    rankRows,
    reasoningLevels,
    testSetsOn,
    type Breakdown,
    type LeaderboardView,
    type RunKey,
    type Track,
  } from "$lib/benchmark/leaderboard";

  export let data: { leaderboard: LeaderboardView | null };

  const LEDE =
    "How well do AI models value bonds, equities, rates and FX, and options? Each answer is checked against Fintekkers' valuation services and a second, independent calculation.";

  let track: Track = "closed-book";
  let reasoning = ALL;
  let by: Breakdown = "area";

  $: view = data.leaderboard;
  // The top-ranked row of the first tab's largest test set is selected on
  // arrival. US-489: never an option set row (one with tiers), so the pick
  // comes from the largest set with rows without tiers.
  const firstRow = (view: LeaderboardView): RunKey | null => {
    for (const set of testSetsOn(view, track)) {
      const row = rankRows(view, track, ALL, set.id).find(
        (r) => r.byTier === null
      );
      if (row) return row;
    }
    return null;
  };
  let selected: RunKey | null = data.leaderboard
    ? firstRow(data.leaderboard)
    : null;

  // A tab without the chosen reasoning level shows every level instead of
  // an empty table.
  $: if (
    view &&
    reasoning !== ALL &&
    !reasoningLevels(view, track).includes(reasoning)
  ) {
    reasoning = ALL;
  }
  $: selectedRow = view && selected ? findRow(view, track, selected) : null;
</script>

<svelte:head>
  <title>Valuation Bench · Fintekkers</title>
</svelte:head>

<PublicShell current="benchmark">
  <FreeHeader
    slot="header"
    eyebrow="AI benchmark"
    title="Valuation Bench"
    lede={LEDE}
    meta={view ? formatMeta(view) : null}
  />
  {#if view}
    <LeaderboardCard {view} bind:track bind:reasoning bind:by bind:selected />
    <ConventionErrorsCard
      {track}
      {selected}
      row={selectedRow}
      showKit={view.hasKits && track === "analyst"}
      showTestSet={testSetsOn(view, track).length > 1}
    />
  {:else}
    <section class="card" aria-labelledby="leaderboard-title">
      <div class="card-head">
        <h2 id="leaderboard-title" class="panel-title">Leaderboard</h2>
        <p class="note">Score = % of test tasks answered correctly.</p>
      </div>
      <p class="unavailable" role="status">
        <strong>Results unavailable</strong>
        We could not load the latest Valuation Bench results. Please try again later.
        You can still read how the benchmark works below.
      </p>
    </section>
  {/if}
  <HowItWorksCard />
  <section class="card" aria-labelledby="contact-title">
    <div class="card-head">
      <h2 id="contact-title" class="panel-title">Contact us</h2>
    </div>
    <p class="contact-line">
      Building a model and want it on the leaderboard? Get in touch and we will
      benchmark it. <a href="/contactus">Contact us</a>
    </p>
  </section>
</PublicShell>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    min-width: 0;
  }
  .card-head {
    padding: 20px 24px 0;
  }
  .panel-title {
    margin: 0;
    font-weight: 700;
    font-size: 18px;
  }
  .note {
    margin: 4px 0 0;
    font-size: 14px;
    color: var(--muted);
  }
  .unavailable,
  .contact-line {
    margin: 0;
    padding: 14px 24px 20px;
    font-size: 15px;
    line-height: 1.5;
  }
  .unavailable {
    color: var(--muted);
  }
  .unavailable strong {
    display: block;
    color: var(--ink);
  }
  a {
    color: var(--accent);
  }
  a:hover {
    color: var(--accent-hover);
  }
  @media (max-width: 600px) {
    .card-head {
      padding: 16px 16px 0;
    }
    .unavailable,
    .contact-line {
      padding: 12px 16px 16px;
    }
  }
</style>
