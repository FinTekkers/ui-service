<!-- US-475: one portfolio's dividends. US-523: one table — Holding,
     Status, Amount and Income to date — with one row per dividend line and
     one more for each holding that has income to date but no line. Nothing
     is added up here. The page leaves this card out when the portfolio has
     no dividends; a failed income call says so instead. -->
<script lang="ts">
  import ProCard from "../pro/ProCard.svelte";
  import type { Section } from "$lib/securityExtras";
  import { formatAmount, formatQuantity } from "$lib/formatUtils";
  import {
    dividendLines,
    dividendStatus,
    type PortfolioIncomeSummary,
  } from "$lib/income";

  export let section: Section<PortfolioIncomeSummary>;
  export let portfolioId: string;

  const shown = (value: string | null) =>
    value === null
      ? "—"
      : Number.isFinite(Number(value))
      ? formatAmount(value)
      : value;

  $: data = section.status === "ok" ? section.data : null;
  $: lines = data ? dividendLines(data, portfolioId) : [];
  $: rows = data ? data.rows.filter((r) => r.portfolioId === portfolioId) : [];
  /** One row per dividend line, then each unmatched holding with a known
   * income to date. A line takes its income from the holding it names; a
   * holding with several lines shows it on the first only, a dash after. */
  $: tableRows = (() => {
    const seen = new Set<string>();
    return [
      ...lines.map((line) => {
        const first = !seen.has(line.security);
        seen.add(line.security);
        return {
          holding: line.security,
          status: dividendStatus(line),
          amount: shown(line.amount),
          income: first
            ? shown(
                rows.find((r) => r.security === line.security)?.income ?? null
              )
            : "—",
        };
      }),
      ...rows
        .filter(
          (r) =>
            r.income !== null && !lines.some((l) => l.security === r.security)
        )
        .map((r) => ({
          holding: r.security,
          status: "—",
          amount: "—",
          income: shown(r.income),
        })),
    ];
  })();
</script>

<ProCard
  title="Dividends"
  count={data === null
    ? null
    : `${formatQuantity(lines.length)} dividend${
        lines.length === 1 ? "" : "s"
      }`}
  headingId="dividends-title"
>
  {#if data === null}
    <p class="unavailable" role="alert">Dividends could not be loaded.</p>
    <p class="sub">The rest of the page still shows.</p>
  {:else}
    {#if tableRows.length > 0}
      <table class="pro-table" aria-label="Dividends">
        <thead>
          <tr>
            <th>Holding</th>
            <th>Status</th>
            <th class="num">Amount</th>
            <th class="num">Income to date</th>
          </tr>
        </thead>
        <tbody>
          {#each tableRows as row}
            <tr>
              <td>{row.holding}</td>
              <td>{row.status}</td>
              <td class="num">{row.amount}</td>
              <td class="num">{row.income}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    {/if}
    {#if data.owedPayments.status !== "ok"}
      <p class="note note-error" role="alert">
        Owed payments could not be loaded.
      </p>
    {:else if data.owedPayments.data.truncated}
      <p class="note note-muted">
        The list hit its row limit: some payments may be missing.
      </p>
    {/if}
    {#if data.settledUnavailable}
      <p class="note note-error" role="alert">
        Paid dividends could not be loaded.
      </p>
    {/if}
  {/if}
</ProCard>

<style lang="scss">
  .unavailable {
    padding: 4px 16px 0;
    color: var(--error);
    font-weight: 600;
  }

  .sub {
    padding: 4px 16px 20px;
    font-size: 14px;
    color: var(--muted);
  }

  p.unavailable + .sub {
    padding-top: 0;
  }

  .note {
    margin: 0;
    padding: 12px 16px 0;
    font-size: 14px;
  }

  .note-error {
    color: var(--error);
    font-weight: 600;
  }

  .note-muted {
    color: var(--muted);
  }

  .note + .note {
    padding-top: 4px;
  }

  .note:last-child {
    padding-bottom: 20px;
  }
</style>
