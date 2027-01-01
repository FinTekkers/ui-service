<script lang="ts">
  import type { OptionValuation } from "$lib/optionValuation";
  import { formatOptionMeasure } from "$lib/formatUtils";

  // US-472: an option's Valuation card on /data/securities/<uuid>. Every
  // figure shows Security/GetValuation's value, formatted by measure
  // (US-487: implied volatility as a percent, the rest with at most 4
  // decimals), with its ledger-models catalog label and units. An absent
  // figure shows the response's reason, never 0 or a blank. null while the
  // call is running.
  export let valuation: OptionValuation | null;

  $: anyProjected =
    valuation?.state === "ok" && valuation.dividends.some((d) => d.projected);
</script>

<section class="option-valuation" aria-labelledby="option-valuation-title">
  <h2 id="option-valuation-title" class="card-title">Valuation</h2>

  {#if valuation === null}
    <div class="note" role="status">Valuing…</div>
  {:else if valuation.state === "error"}
    <div class="error-banner" role="alert">
      <strong>Valuation could not be loaded.</strong>
      <span class="reason-code">{valuation.message}</span>
    </div>
  {:else}
    <p class="as-of">
      {#if valuation.securityPrice}
        Price date {valuation.securityPrice.date}
      {:else}
        No option price returned
      {/if}
    </p>

    <ul class="tiles">
      {#each valuation.tiles as tile (tile.measure)}
        <li class="tile" class:absent={tile.value === null}>
          <p class="label">{tile.label}</p>
          {#if tile.value !== null}
            <p class="value">{formatOptionMeasure(tile.measure, tile.value)}</p>
          {:else if tile.reason}
            <p class="reason">{tile.reason.message || tile.reason.code}</p>
            {#if tile.reason.message}
              <p class="reason-code">{tile.reason.code}</p>
            {/if}
          {:else}
            <p class="no-reason">No reason returned</p>
          {/if}
          {#if tile.units}
            <p class="unit">{tile.units}</p>
          {/if}
        </li>
      {/each}
    </ul>

    {#if valuation.messages.length > 0}
      <ul class="messages" role="status">
        {#each valuation.messages as message}
          <li>{message}</li>
        {/each}
      </ul>
    {/if}

    <h3 class="sub">Inputs used</h3>
    <dl class="inputs">
      <dt>Option price</dt>
      <dd>
        {#if valuation.securityPrice}
          {valuation.securityPrice.value}, as of {valuation.securityPrice.date}
        {:else}
          Not returned
        {/if}
      </dd>
      <dt>Underlier price</dt>
      <dd>
        {#if valuation.underlierPrice}
          {valuation.underlierPrice.value}, as of {valuation.underlierPrice
            .date}
        {:else}
          Not returned
        {/if}
      </dd>
      <dt>Dividends</dt>
      <dd>
        {#if valuation.dividends.length === 0}
          None returned
        {:else}
          <!-- Focusable so keyboard users can scroll a wide table. -->
          <!-- svelte-ignore a11y-no-noninteractive-tabindex -->
          <div
            class="table-scroll"
            tabindex="0"
            role="region"
            aria-label="Dividends used"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Ex-date</th>
                  <th scope="col">Pay date</th>
                  <th scope="col" class="num">Amount</th>
                  <th scope="col">Source</th>
                </tr>
              </thead>
              <tbody>
                {#each valuation.dividends as dividend}
                  <tr>
                    <td class="date">{dividend.exDate ?? "—"}</td>
                    <td class="date">{dividend.payDate ?? "—"}</td>
                    <td class="num">{dividend.amount ?? "—"}</td>
                    <td>
                      {#if dividend.projected}
                        <span class="flag">Projected</span>
                      {:else}
                        Announced
                      {/if}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        {/if}
      </dd>
    </dl>
    {#if anyProjected}
      <p class="finding">
        Projected dividends have not been announced. They were passed in as an
        input, and the greeks depend on them.
      </p>
    {/if}
  {/if}
</section>

<style lang="scss">
  @import "../../styles/variables";

  // The Cashflows card's frame (US-419), with the approved US-472 canvas's
  // figure tiles: 4 + 3 on desktop, two across on a phone.
  .option-valuation {
    margin: 0 0 24px;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    // US-524: the shared card shell (12px, like .pro-card).
    border-radius: 12px;
    color: $white;
    min-width: 0;
  }

  .card-title {
    margin-top: 0;
    font-size: 0.65rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: $grey;
    margin-bottom: 8px;
    padding-bottom: 8px;
    border-bottom: 1px solid $border-color;
  }

  .as-of {
    font-family: monospace;
    font-size: 0.75rem;
    color: $grey;
    margin: 0 0 12px;
    overflow-wrap: anywhere;
  }

  .tiles {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid $border-color;
    border-left: 1px solid $border-color;
  }

  .tile {
    min-width: 0;
    min-height: 96px;
    padding: 12px 14px;
    border-right: 1px solid $border-color;
    border-bottom: 1px solid $border-color;
    overflow-wrap: anywhere;

    p {
      margin: 0;
    }
  }

  .label {
    font-size: 0.8rem;
    color: $grey;
  }

  .value {
    font-family: monospace;
    font-size: 1.35rem;
    margin-top: 2px;
  }

  .reason {
    font-size: 0.85rem;
    font-weight: 600;
    margin-top: 6px;
  }

  .no-reason {
    font-size: 0.85rem;
    font-style: italic;
    color: $grey;
    margin-top: 6px;
  }

  .reason-code {
    display: block;
    font-family: monospace;
    font-size: 0.7rem;
    color: $grey;
    overflow-wrap: anywhere;
  }

  .unit {
    font-family: monospace;
    font-size: 0.7rem;
    color: $grey;
    margin-top: 4px !important;
  }

  .messages {
    margin: 12px 0 0;
    padding-left: 18px;
    font-size: 0.85rem;
    color: $grey;
    overflow-wrap: anywhere;
  }

  .sub {
    font-size: 0.85rem;
    font-weight: 600;
    margin: 20px 0 8px;
  }

  .inputs {
    display: grid;
    grid-template-columns: 160px minmax(0, 1fr);
    gap: 6px 16px;
    margin: 0;
    font-size: 0.85rem;

    dt {
      color: $grey;
    }

    dd {
      margin: 0;
      font-family: monospace;
      overflow-wrap: anywhere;
    }
  }

  .table-scroll {
    overflow-x: auto;
    border: 1px solid $border-color;
    border-radius: 3px;

    &:focus-visible {
      outline: 2px solid $success;
      outline-offset: 2px;
    }
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th {
    text-align: left;
    font-size: 0.75rem;
    font-weight: 600;
    color: $grey;
    border-bottom: 1px solid $border-color;
    padding: 6px 8px;
  }

  td {
    border-bottom: 1px solid $border-color;
    padding: 6px 8px;
  }

  tr:last-child td {
    border-bottom: none;
  }

  .num {
    text-align: right;
    white-space: nowrap;
  }

  .date {
    white-space: nowrap;
  }

  // The approved canvas's Projected flag.
  .flag {
    display: inline-block;
    font-size: 0.65rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 1px 6px;
    border: 1px solid #b45309;
    color: #92400e;
    background: #fffbeb;
  }

  .finding {
    border-left: 3px solid $success;
    padding: 8px 12px;
    margin: 14px 0 0;
    font-size: 0.85rem;
  }

  .note {
    border: 1px dashed $border-color;
    border-radius: 3px;
    padding: 14px 16px;
    color: $grey;
    font-size: 0.85rem;
  }

  .error-banner {
    background-color: var(--error-bg);
    color: var(--error);
    padding: 10px 16px;
    border-radius: 3px;
    font-size: 0.85rem;
    overflow-wrap: anywhere;

    strong {
      display: block;
      margin-bottom: 4px;
    }

    .reason-code {
      color: var(--error);
    }
  }

  @media (max-width: $breakingpoint_mobile) {
    .option-valuation {
      margin: 0 0 24px;
      padding: 14px;
    }

    .tiles {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .inputs {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;

      dd {
        margin-bottom: 8px;
      }
    }
  }
</style>
