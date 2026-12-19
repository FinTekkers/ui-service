<!-- US-389: the card frame shared by the /benchmark/methodology sections,
     matching HowItWorksCard: a white card labelled by its h2, so each
     section is a named region. The slot holds the section's content. -->
<script lang="ts">
  export let id: string;
  export let title: string;
</script>

<section class="card" aria-labelledby={id}>
  <div class="card-head">
    <h2 {id} class="panel-title">{title}</h2>
  </div>
  <div class="card-body">
    <slot />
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
    font-size: 15px;
    line-height: 1.55;
  }
  /* The two tables scroll sideways inside the card on narrow screens. */
  .card-body :global(.table-scroll) {
    overflow-x: auto;
    min-width: 0;
    margin-top: 14px;
    border: 1px solid var(--line);
    border-radius: 8px;
  }
  .card-body :global(table) {
    width: 100%;
    min-width: 640px;
    border-collapse: collapse;
    font-size: 14px;
    text-align: left;
    vertical-align: top;
  }
  .card-body :global(thead tr) {
    background: #f8f9fb;
  }
  .card-body :global(th) {
    padding: 12px 16px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  .card-body :global(td) {
    padding: 12px 16px;
    vertical-align: top;
  }
  .card-body :global(tbody tr) {
    border-top: 1px solid #eef0f3;
  }
  .card-body :global(tbody th) {
    color: var(--ink);
    font-size: 14px;
    vertical-align: top;
  }
  @media (max-width: 600px) {
    .card-head {
      padding: 16px 16px 0;
    }
    .card-body {
      padding: 12px 16px 16px;
    }
  }
</style>
