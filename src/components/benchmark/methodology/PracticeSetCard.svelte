<!-- US-389: the latest version's public practice set on GitHub. -->
<script lang="ts">
  import { PRACTICE_SET, PRACTICE_SET_TEXT } from "$lib/benchmark/methodology";
  import MethodCard from "./MethodCard.svelte";
</script>

<MethodCard id="practice-title" title="Practice set">
  <p>{PRACTICE_SET_TEXT}</p>
  <p class="link">
    <a href={PRACTICE_SET.url}>View the practice set on GitHub →</a>
  </p>
</MethodCard>

<style>
  p {
    margin: 0;
  }
  .link {
    margin-top: 12px;
    overflow-wrap: anywhere;
  }
  a {
    color: var(--accent);
  }
  a:hover {
    color: var(--accent-hover);
  }
</style>
