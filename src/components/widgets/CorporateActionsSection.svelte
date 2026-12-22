<!-- US-418: a security's stored dividends and splits, newest first, from
     SearchCorporateActions ($lib/server/corporate-actions). Shown on
     equity and ETF pages only. A missing field shows "—", never a default;
     a failed read says so and never reads as "No dividends or splits". -->
<script lang="ts">
  import {
    splitRatio,
    type CorporateActions,
    type Dividend,
    type Section,
  } from "$lib/securityExtras";

  export let section: Section<CorporateActions>;

  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;

  function amountOf(d: Dividend): string {
    if (d.amount === null) return "—";
    return d.currency ? `${d.currency} ${d.amount}` : d.amount;
  }

  $: data = section.status === "ok" ? section.data : null;
  $: empty = data !== null && !data.dividends.length && !data.splits.length;
</script>

<section class="ca-section" data-testid="corporate-actions">
  <h3 class="card-title">Dividends and splits</h3>
  {#if data === null}
    <p class="sub">Stored corporate actions</p>
    <p class="unavailable" role="alert">Corporate actions unavailable</p>
    <p class="note">
      Dividends and splits could not be loaded. The rest of the page still
      renders.
    </p>
  {:else if empty}
    <p class="sub">Stored corporate actions</p>
    <p class="empty">No dividends or splits</p>
  {:else}
    <p class="sub">
      Stored corporate actions · {plural(
        data.dividends.length,
        "dividend",
        "dividends"
      )}, {plural(data.splits.length, "split", "splits")}
    </p>
    <div class="tables">
      <div>
        <h4 class="table-title">Dividends</h4>
        {#if data.dividends.length}
          <table aria-label="Dividends">
            <thead>
              <tr><th>Ex-date</th><th class="num">Amount</th></tr>
            </thead>
            <tbody>
              {#each data.dividends as d}
                <tr>
                  <td>{d.exDate ?? "—"}</td>
                  <td class="num">{amountOf(d)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="none">None stored</p>
        {/if}
      </div>
      <div>
        <h4 class="table-title">Splits</h4>
        {#if data.splits.length}
          <table aria-label="Splits">
            <thead>
              <tr><th>Ex-date</th><th class="num">Ratio</th></tr>
            </thead>
            <tbody>
              {#each data.splits as s}
                <tr>
                  <td>{s.exDate ?? "—"}</td>
                  <td class="num">{splitRatio(s) ?? "—"}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="none">None stored</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  .ca-section {
    margin: 24px 40px;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    border-radius: $bd-radius;
    color: $white;
  }

  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $grey;
    margin-bottom: 4px;
  }

  .sub,
  .note,
  .none {
    font-size: 0.8rem;
    color: $grey;
  }

  .sub {
    margin-bottom: 12px;
  }

  .unavailable {
    color: $error;
    font-weight: 600;
    margin-bottom: 4px;
  }

  .tables {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 24px;
  }

  .table-title {
    font-size: 0.8rem;
    font-weight: 700;
    margin-bottom: 6px;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.85rem;
  }

  th,
  td {
    padding: 4px 0;
    border-bottom: 1px solid $border-color;
    text-align: left;
  }

  th {
    color: $grey;
    font-weight: 600;
  }

  .num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
</style>
