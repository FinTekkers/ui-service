<!-- US-386: how the Valuation Bench works, from the approved design: four
     short blocks, the four difficulty levels by name, and the repo link. It
     renders with or without results. US-389 adds the link to
     /benchmark/methodology. US-462: the Analyst text comes from
     $lib/benchmark/methodology. -->
<script lang="ts">
  import { LEVELS } from "$lib/benchmark/leaderboard";
  import { ANALYST_TEXT } from "$lib/benchmark/methodology";

  const REPO_URL = "https://github.com/FinTekkers/Valuation-bench";

  const BLOCKS = [
    {
      title: "Two tracks",
      text: `Closed-book: the model answers on its own. Analyst: ${ANALYST_TEXT} Each track has its own tab.`,
    },
    {
      title: "Checked twice",
      text: "Every expected answer is computed two independent ways. Fintekkers' services are the source of truth wherever they support the measure.",
    },
    {
      title: "Why answers miss",
      text: "The grader names the convention behind each wrong answer, such as the day count or settlement lag used.",
    },
    {
      title: "Private test set",
      text: "Try your model on the public dev set. Scores come from a private test set that is refreshed every quarter.",
    },
  ];
</script>

<section class="card" aria-labelledby="how-title">
  <div class="card-head">
    <h2 id="how-title" class="panel-title">How it works</h2>
  </div>
  <div class="card-body">
    <div class="blocks">
      {#each BLOCKS as b}
        <div>
          <h3>{b.title}</h3>
          <p>{b.text}</p>
        </div>
      {/each}
    </div>
    <div class="levels">
      <h3>Difficulty levels</h3>
      <dl>
        {#each LEVELS as level (level.id)}
          <dt>{level.label}</dt>
          <dd>{level.line}</dd>
        {/each}
      </dl>
    </div>
    <p class="repo-link">
      Code, the dev set and how to test other models:
      <a href={REPO_URL}>github.com/FinTekkers/Valuation-bench</a>
    </p>
    <p class="method-link">
      <a href="/benchmark/methodology">How the benchmark works →</a>
    </p>
  </div>
</section>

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
  .card-body {
    padding: 14px 24px 20px;
  }
  .blocks {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 18px;
  }
  h3 {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
  }
  .blocks p {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    color: var(--muted);
  }
  .levels {
    margin-top: 18px;
    padding-top: 14px;
    border-top: 1px solid var(--line);
  }
  dl {
    margin: 6px 0 0;
    display: grid;
    grid-template-columns: 170px 1fr;
    gap: 6px 16px;
    font-size: 14px;
  }
  dt {
    font-weight: 600;
  }
  dd {
    margin: 0;
    color: var(--muted);
  }
  .repo-link {
    margin: 16px 0 0;
    font-size: 14px;
    overflow-wrap: anywhere;
  }
  .method-link {
    margin: 8px 0 0;
    font-size: 14px;
  }
  a {
    color: var(--accent);
  }
  a:hover {
    color: var(--accent-hover);
  }
  @media (max-width: 900px) {
    .blocks {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
  @media (max-width: 600px) {
    .card-head {
      padding: 16px 16px 0;
    }
    .card-body {
      padding: 12px 16px 16px;
    }
    .blocks,
    dl {
      grid-template-columns: 1fr;
    }
    dl {
      gap: 0;
    }
    dd {
      margin-bottom: 8px;
    }
  }
</style>
