<!-- US-418: a security's stored dividends and splits, newest first, from
     SearchCorporateActions ($lib/server/corporate-actions). Shown on
     equity and ETF pages only. A missing field shows "—", never a default;
     a failed read says so and never reads as "No dividends or splits".
     US-453: each dividend's stored tax split, per share times the shares
     held today (display only), or "not known yet" when it has none. -->
<script lang="ts">
  import {
    splitAmount,
    splitRatio,
    type CorporateActions,
    type Dividend,
    type Section,
    type TaxSplit,
  } from "$lib/securityExtras";

  export let section: Section<CorporateActions>;

  const plural = (n: number, one: string, many: string) =>
    `${n} ${n === 1 ? one : many}`;

  function amountOf(d: Dividend): string {
    if (d.amount === null) return "—";
    return d.currency ? `${d.currency} ${d.amount}` : d.amount;
  }

  const OTHER_TYPES: Record<string, string> = {
    RETURN_OF_CAPITAL: "Return of capital",
    CAPITAL_GAIN: "Capital gain",
  };
  const NOT_KNOWN = "not known yet";

  /** "1000" as "1,000"; the digits are kept as sent. */
  function grouped(decimal: string): string {
    const [whole, fraction] = decimal.split(".");
    const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return fraction === undefined ? withCommas : `${withCommas}.${fraction}`;
  }

  /** `$66.23` for 0.066227 on 1,000 shares; per share with no shares. */
  function splitText(t: TaxSplit | undefined, shares: string | null): string {
    if (!t || t.perShare === null) return "—";
    const est = t.status === "ESTIMATED" ? " est." : "";
    const cents = shares ? splitAmount(t.perShare, shares) : null;
    if (cents === null) return `${t.perShare}/sh${est}`;
    const sign = cents.startsWith("-") ? "-" : "";
    return `${sign}$${grouped(cents.replace("-", ""))}${est}`;
  }

  function splitCell(d: Dividend, taxType: string): string {
    if (!d.taxSplits.length) return NOT_KNOWN;
    return splitText(
      d.taxSplits.find((t) => t.taxType === taxType),
      sharesHeld
    );
  }

  function otherCell(d: Dividend): string {
    if (!d.taxSplits.length) return NOT_KNOWN;
    const parts = d.taxSplits
      .filter((t) => Object.hasOwn(OTHER_TYPES, t.taxType))
      .map((t) => `${OTHER_TYPES[t.taxType]} ${splitText(t, sharesHeld)}`);
    return parts.length ? parts.join(", ") : "—";
  }

  $: data = section.status === "ok" ? section.data : null;
  // No shares held (or not known): amounts show per share only.
  $: sharesHeld =
    data?.sharesHeld && !/^-?0*(\.0*)?$/.test(data.sharesHeld)
      ? data.sharesHeld
      : null;
  $: hasOther = (data?.dividends ?? []).some((d) =>
    d.taxSplits.some((t) => Object.hasOwn(OTHER_TYPES, t.taxType))
  );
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
          <p class="sub split-basis">
            {sharesHeld
              ? `Tax split on ${grouped(sharesHeld)} shares held today`
              : "Tax split per share"}
          </p>
          <div class="scroll">
            <table aria-label="Dividends">
              <thead>
                <tr>
                  <th>Ex-date</th>
                  <th class="num">Amount</th>
                  <th class="num">Qualified</th>
                  <th class="num">Ordinary</th>
                  {#if hasOther}<th class="num">Other</th>{/if}
                </tr>
              </thead>
              <tbody>
                {#each data.dividends as d}
                  <tr>
                    <td>{d.exDate ?? "—"}</td>
                    <td class="num">{amountOf(d)}</td>
                    <td class="num">{splitCell(d, "QUALIFIED")}</td>
                    <td class="num">{splitCell(d, "ORDINARY")}</td>
                    {#if hasOther}<td class="num">{otherCell(d)}</td>{/if}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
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
    // US-522: the frame owns the side spacing; only the vertical gaps stay.
    margin: 24px 0;
    padding: 18px 20px;
    background-color: $bgc-color;
    border: 1px solid $border-color;
    // US-524: the shared card shell (12px, like .pro-card).
    border-radius: 12px;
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

  .split-basis {
    margin-bottom: 6px;
  }

  .scroll {
    overflow-x: auto;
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
    padding: 4px 8px 4px 0;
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

  /* ── Phone (US-491) ── */
  // The details' 12px phone margins (SecurityDetail, US-487), and one
  // column with no 240px floor: a wide table scrolls in its .scroll box.
  @media screen and (max-width: $breakingpoint_mobile) {
    .ca-section {
      margin: 16px 0;
      padding: 14px 12px;
    }

    .tables {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
