<!-- US-389: how to get a model on the leaderboard: GitHub and Contact us.
     No form: contact goes through /contactus. -->
<script lang="ts">
  import { GET_ON_BOARD_TEXT, REPO_URL } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="board-title" title="Get your model on the board">
  <p>{GET_ON_BOARD_TEXT}</p>
  <div class="actions">
    <a class="cta" href={REPO_URL}>GitHub</a>
    <a class="cta" href="/contactus">Contact us</a>
  </div>
</MethodCard>

<style>
  p {
    margin: 0;
  }
  .actions {
    margin-top: 14px;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  .cta {
    min-height: 44px;
    padding: 0 20px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    background: var(--accent);
    color: #ffffff;
    font-size: 15px;
    font-weight: 600;
    text-decoration: none;
  }
  .cta:hover {
    background: var(--accent-hover);
  }
  .cta:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
</style>
