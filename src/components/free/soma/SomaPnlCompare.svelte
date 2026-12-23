<!-- US-444: /free/soma-pnl's "How our figures compare with the Fed's": for
     each year 2025 back to 2011, our result, year-end market value and
     gain or loss on sales beside the Fed's published figures
     ($lib/free/fedPublishedPnl), with ours less the Fed's as the gap, in
     $ billions. The table scrolls inside its card on a phone. -->
<script lang="ts">
  import {
    DID_NOT_LOAD,
    FED_NOT_REPORTED,
    NOT_AVAILABLE,
    SOMA_PNL_SOURCES,
    tableBillions,
    type SomaPnlCompareCell,
    type SomaPnlCompareNote,
    type SomaPnlComparisonRow,
  } from "$lib/free/somaPnl";

  export let rows: SomaPnlComparisonRow[];
  export let notes: SomaPnlCompareNote[];

  const COLUMNS: {
    title: string;
    pick: (r: SomaPnlComparisonRow) => SomaPnlCompareCell;
    dp: number;
  }[] = [
    { title: "Result for the year", pick: (r) => r.result, dp: 1 },
    { title: "Market value, year-end", pick: (r) => r.marketValue, dp: 1 },
    { title: "Gain or loss on sales", pick: (r) => r.sales, dp: 2 },
  ];

  function ours(c: SomaPnlCompareCell, dp: number): string {
    if (!c.ours) return DID_NOT_LOAD;
    return c.ours.ok ? tableBillions(c.ours.value, dp) : NOT_AVAILABLE;
  }
  const fed = (c: SomaPnlCompareCell, dp: number) =>
    c.fed === null ? FED_NOT_REPORTED : tableBillions(c.fed, dp);
  const gap = (c: SomaPnlCompareCell, dp: number) =>
    c.gap === null ? "—" : tableBillions(c.gap, dp);
</script>

<section class="card compare" aria-labelledby="compare-title">
  <div class="intro">
    <h2 id="compare-title" class="section-title">
      How our figures compare with the Fed’s
    </h2>
    <p>
      We work ours out from every purchase, sale and maturity in the ledger. The
      Fed’s come from its audited annual statements.
    </p>
  </div>
  <div class="table-scroll">
    <table aria-label="Our figures beside the Fed’s for each year">
      <thead>
        <tr>
          <th scope="col" />
          {#each COLUMNS as col}
            <th scope="colgroup" colspan="3" class="group">{col.title}</th>
          {/each}
        </tr>
        <tr>
          <th scope="col">Year</th>
          {#each COLUMNS as _}
            <th scope="col" class="num">Ours</th>
            <th scope="col" class="num">Fed</th>
            <th scope="col" class="num">Gap</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each rows as row}
          <tr>
            <th scope="row">{row.year}</th>
            {#each COLUMNS as col}
              {@const c = col.pick(row)}
              <td class="num" class:missing={!c.ours || !c.ours.ok}
                >{ours(c, col.dp)}</td
              >
              <td class="num" class:missing={c.fed === null}
                >{fed(c, col.dp)}</td
              >
              <td class="num">{gap(c, col.dp)}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="caption">
    $ billions. Gap is ours less the Fed’s. Market value leaves out interest
    built up since the last coupon, as the Fed’s fair value does. “{NOT_AVAILABLE}”
    means the ledger can’t work our figure out yet; “{FED_NOT_REPORTED}” means
    the Fed’s statement prints no such line.
  </p>
  <div class="why">
    <h3>Why they differ</h3>
    <p>
      When the Fed pays more than face value, it writes the extra off against
      interest over the life of the bond. We take it as a loss when the bond
      matures. That moves money between interest, maturity and market value, but
      leaves the result for the year the same.
    </p>
    {#each notes as note}
      <p>
        {note.text}{#each note.codes as code}{" "}<code>{code}</code
          >{/each}{#if note.link}{" "}<a href={note.link.href}
            >{note.link.label}</a
          >{/if}
      </p>
    {/each}
  </div>
  <div class="sources">
    {#each SOMA_PNL_SOURCES as source}
      <a href={source.href}>{source.label}</a>
    {/each}
  </div>
</section>

<style>
  .card {
    background: #ffffff;
    border: 1px solid var(--line);
    border-radius: 12px;
    padding: clamp(20px, 4vw, 40px);
    display: flex;
    flex-direction: column;
    gap: 24px;
    min-width: 0;
  }
  .section-title {
    margin: 0;
    font-weight: 700;
    font-size: clamp(24px, 2.6vw, 30px);
    line-height: 1.15;
    letter-spacing: -0.02em;
  }
  .intro {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .intro p,
  .why p {
    margin: 0;
    max-width: 64ch;
    font-size: 16px;
    line-height: 1.6;
    color: #33404f;
  }
  .table-scroll {
    overflow-x: auto;
    min-width: 0;
  }
  table {
    width: 100%;
    min-width: 860px;
    border-collapse: collapse;
    font-size: 14px;
  }
  th,
  td {
    padding: 10px 8px;
    text-align: left;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  thead th {
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  thead th.group {
    text-align: center;
    color: var(--ink);
    border-bottom: none;
  }
  tbody th {
    font-family: var(--mono);
    font-weight: 400;
  }
  .num {
    text-align: right;
    font-family: var(--mono);
  }
  thead .num {
    font-family: var(--sans);
  }
  td.missing {
    color: #8a5a00;
    font-size: 12px;
  }
  .caption {
    margin: 0;
    font-family: var(--mono);
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }
  .why {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .why h3 {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
  }
  code {
    font-family: var(--mono);
    font-size: 12px;
    color: var(--muted);
  }
  .sources {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
  }
  .sources a,
  .why a {
    color: var(--accent);
    text-decoration: underline;
  }
  .sources a:hover,
  .why a:hover {
    color: var(--accent-hover);
  }
</style>
