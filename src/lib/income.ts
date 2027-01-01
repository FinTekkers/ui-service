/**
 * US-453: the portfolios page's dividend income and owed cash, as the
 * server load ($lib/server/income) hands them to the page. Client-safe:
 * types only.
 *
 * Every figure is the ledger's decimal string, as received. null means the
 * figure is not known (its call failed, or the reply had no measure) and
 * shows "—", never 0. An owed or settled search that has no row for a
 * holding is an empty result and reads "0".
 */
import type { Section } from "$lib/securityExtras";
import { formatAmount } from "$lib/formatUtils";
import { formatBusinessDate } from "$lib/filters/businessDate";

/** One portfolio's holding of one equity or ETF. */
export type IncomeRow = {
  portfolioId: string;
  portfolioName: string | null;
  /** The security's exchange ticker, else its first identifier. */
  security: string;
  /** US-475: the security's UUID, to label its owed payments. */
  securityId: string | null;
  /** DIVIDEND_INCOME, no status filter: owed and paid credits both. */
  income: string | null;
  /** DIVIDEND_INCOME of its PENDING credits. */
  owed: string | null;
  /** DIVIDEND_INCOME of its SETTLED credits. */
  settled: string | null;
};

/** One PENDING dividend deposit, as stored. */
export type OwedPayment = {
  portfolioId: string;
  /** US-475: the deposit's security UUID; null when the ledger sent none. */
  securityId: string | null;
  /** US-477: the deposit's dividend_id, the uuid of its DividendProto. */
  dividendId: string | null;
  /** US-477: the holding whose dividend has `dividendId`, as the portfolio
   * page's load found it; null when no dividend was found. */
  security: string | null;
  amount: string | null;
  /** The settlement date as YYYY-MM-DD; null when the ledger has none. */
  payDate: string | null;
};

export type PortfolioIncomeSummary = {
  rows: IncomeRow[];
  /** True when the owed (PENDING) search failed: every owed figure is null. */
  owedUnavailable: boolean;
  /** True when the settled search failed: every settled figure is null. */
  settledUnavailable: boolean;
  owedPayments: Section<{ payments: OwedPayment[]; truncated: boolean }>;
};

/** US-475: one dividend on the portfolio page. */
export type DividendLine = {
  security: string;
  /** The ledger's decimal string; null shows "—". */
  amount: string | null;
  status: "owed" | "paid";
  /** YYYY-MM-DD: an owed payment's pay date, or a paid one's date. */
  date: string | null;
};

const isZero = (value: string) => Number(value) === 0;

/**
 * One portfolio's dividends, owed first. Owed lines are its owed payments
 * (each PENDING deposit, with its own amount and pay date); paid lines are
 * each holding's settled DIVIDEND_INCOME that is known and not zero. A
 * holding's owed figure never makes a line, so a payment is never listed
 * twice.
 *
 * A payment is labelled with the holding its dividend belongs to
 * (`security`), else the holding whose security it carries, else
 * "Dividend". It is never labelled from an amount or a date.
 */
export function dividendLines(
  summary: PortfolioIncomeSummary,
  portfolioId: string
): DividendLine[] {
  const rows = summary.rows.filter((r) => r.portfolioId === portfolioId);
  const labelOf = (p: OwedPayment) =>
    p.security ??
    rows.find((r) => p.securityId !== null && r.securityId === p.securityId)
      ?.security ??
    "Dividend";
  const owed: DividendLine[] =
    summary.owedPayments.status === "ok"
      ? summary.owedPayments.data.payments
          .filter((p) => p.portfolioId === portfolioId)
          .map((p) => ({
            security: labelOf(p),
            amount: p.amount,
            status: "owed",
            date: p.payDate,
          }))
      : [];
  const paid: DividendLine[] = rows
    .filter((r) => r.settled !== null && !isZero(r.settled))
    .map((r) => ({
      security: r.security,
      amount: r.settled,
      status: "paid",
      date: null,
    }));
  return [...owed, ...paid];
}

/**
 * Whether the portfolio page shows a Dividends card: a dividend line, a
 * holding with dividend income, or a part that could not be loaded (which
 * the card then says). With none it has no dividends and no card.
 */
export function hasDividends(
  summary: PortfolioIncomeSummary,
  portfolioId: string
): boolean {
  return (
    dividendLines(summary, portfolioId).length > 0 ||
    summary.rows.some(
      (r) =>
        r.portfolioId === portfolioId && r.income !== null && !isZero(r.income)
    ) ||
    summary.owedPayments.status !== "ok" ||
    summary.settledUnavailable
  );
}

/** A line's parts: "SPY", "$1,628.89" and " owed, due 29 Jan 2027". The
 * amount is kept apart so the page never breaks it across lines. */
export function dividendParts(line: DividendLine): {
  security: string;
  amount: string;
  tail: string;
} {
  const amount = line.amount === null ? "—" : formatAmount(line.amount);
  const date = line.date ? formatBusinessDate(line.date) : null;
  let tail: string;
  if (line.status === "owed") {
    tail = date ? ` owed, due ${date}` : " owed, pay date not known yet";
  } else {
    tail = date ? ` paid ${date}` : " paid";
  }
  return { security: line.security, amount, tail };
}

/** "SPY: $1,628.89 owed, due 29 Jan 2027", "JEPI: $409.06 owed, pay date
 * not known yet", "JEPI: $398.12 paid 3 Dec 2026" or "JEPI: $409.06 paid". */
export function dividendSentence(line: DividendLine): string {
  const { security, amount, tail } = dividendParts(line);
  return `${security}: ${amount}${tail}`;
}

/** US-523: a dividend line's Status cell: the tail as a sentence ("Owed,
 * due 29 Jan 2027", "Owed, pay date not known yet", "Paid 3 Dec 2026" or
 * "Paid"). */
export function dividendStatus(line: DividendLine): string {
  const tail = dividendParts(line).tail.trim();
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

/**
 * US-523: one portfolio's dividends owed: the sum of its owed dividend
 * lines' amounts, and the owed line with the earliest pay date (for the
 * figure's "BBB due 29 Jan 2027" note). `amount` is null (shown "—", not
 * a partial total) when the owed payments failed to load, or when any
 * owed line's amount is unknown; with no owed lines it is "0", a real
 * value, not a missing one. `next` is null when no owed line has a date.
 * Only adds up the page's own rows; no new formula.
 *
 * Runs on the page, not in the loader, so the figure always equals the
 * Dividends rows shown: dividendLines already runs on the page.
 */
export function owedTotal(
  summary: PortfolioIncomeSummary,
  portfolioId: string
): { amount: string | null; next: { security: string; date: string } | null } {
  if (summary.owedPayments.status !== "ok") {
    return { amount: null, next: null };
  }
  const owed = dividendLines(summary, portfolioId).filter(
    (line) => line.status === "owed"
  );
  if (owed.some((line) => line.amount === null)) {
    return { amount: null, next: earliestOwed(owed) };
  }
  let total = 0;
  for (const line of owed) {
    const n = Number(line.amount);
    if (!Number.isFinite(n)) return { amount: null, next: earliestOwed(owed) };
    total += n;
  }
  return { amount: String(total), next: earliestOwed(owed) };
}

function earliestOwed(
  owed: DividendLine[]
): { security: string; date: string } | null {
  let next: { security: string; date: string } | null = null;
  for (const line of owed) {
    if (line.date === null) continue;
    if (next === null || line.date < next.date) {
      next = { security: line.security, date: line.date };
    }
  }
  return next;
}
