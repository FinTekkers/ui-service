/**
 * US-389: the copy for /benchmark/methodology ("How the Valuation Bench
 * works"). Wording, figures and product examples come from
 * FinTekkers/Valuation-bench docs/site/methodology-page.md at
 * MD_SOURCE_COMMIT below; US-462 re-synced it for the two kits and the Fed
 * P&L task. When that doc changes, update this file and the commit to
 * match. The page is static: no load, no fetch, no form.
 */

export const REPO_URL = "https://github.com/FinTekkers/Valuation-bench";

/** The Valuation-bench commit whose methodology-page.md this file copies. */
export const MD_SOURCE_COMMIT = "10823c411f7e834bfea6e82cf6d6cadaa3ebc382";
export const MD_SOURCE_PATH = "docs/site/methodology-page.md";
export const MD_SOURCE_URL = `${REPO_URL}/blob/${MD_SOURCE_COMMIT}/${MD_SOURCE_PATH}`;

export const METHOD_LEDE =
  "A score is the share of tasks a model gets right, in one of two ways of working: closed-book or as an analyst. This page explains the tracks, the tasks and how answers are checked.";

export type TextBlock = { title: string; text: string };

/** The Analyst track's text, also shown on /benchmark. */
export const ANALYST_TEXT =
  "The model may run Python in a sandbox, with one of two kits: no internet, no FinTekkers services and at most a fixed number of runs. On data tasks it also gets the raw files. Earlier results called this track tool-use.";

export const TRACKS: readonly TextBlock[] = [
  {
    title: "Closed-book",
    text: "The model answers in text only: no code, no tools, no lookups. It has to know the method and do the arithmetic itself.",
  },
  {
    title: "Analyst",
    text: ANALYST_TEXT,
  },
];

export const TRACKS_COMPARED =
  "Comparing the two shows the kind of mistake. A task that is wrong closed-book but right as an analyst points to the arithmetic; a task that is wrong in both points to the method or a convention. Tasks with data files are scored on the analyst track only.";

/** The Analyst track's two kits, by the ids leaderboard.json rows carry. */
export const KIT_BLOCKS: readonly (TextBlock & {
  id: "plain" | "ledger-models";
})[] = [
  {
    id: "plain",
    title: "Plain",
    text: "Python with numpy only. No finance libraries.",
  },
  {
    id: "ledger-models",
    title: "Ledger-models",
    text: "Python with numpy and the FinTekkers ledger-models package, the open data models behind FinTekkers, with their proto comments and design records. Each run installs the newest release.",
  },
];

export const KITS_COMPARED =
  "Both kits get the same task: the same files, question, limits and tolerances. Only the sandbox and its description differ. Each row records its kit and package version; rows from before kits existed used the plain kit. Compare kits only between rows with the same test set and task count.";

export const LEVELS_INTRO =
  "Both tracks get the same tasks at every level, across bonds, equities, rates and FX, and options. The analyst track also gets data tasks: raw files to turn into a report.";

export type MethodLevel = {
  level: string;
  tests: string;
  closedBook: string;
  analyst: string;
};

export const METHOD_LEVELS: readonly MethodLevel[] = [
  {
    level: "Single-step",
    tests: "One calculation from clean inputs",
    closedBook:
      "Accrued interest and T-bill yields; ETF look-through and total return; FX cross rates; an option price and put-call parity",
    analyst: "Same tasks",
  },
  {
    level: "Multi-step",
    tests: "Several calculations chained together",
    closedBook:
      "Bond price, yield, duration and DV01; VaR, expected shortfall and time- vs money-weighted returns; curve bootstrapping, SOFR compounding and two-way FX crosses; option greeks, implied volatility and strategies",
    analyst: "Same tasks",
  },
  {
    level: "Market conventions",
    tests: "The day count, settlement, calendar or rule isn't stated",
    closedBook:
      "T-bill investment rates, Treasury FRNs, TIPS (including deflation), callable yield to worst, odd first coupons, a Treasury hedge with credit risk, TIPS breakeven; total return with an implied ex-date; FX forwards, spot dates and SOFR lookbacks; option pricing from a money-market rate",
    analyst: "Same tasks",
  },
  {
    level: "Messy data",
    tests: "Real-world input to clean or interpret first",
    closedBook:
      "Prices in 32nds, a prose term sheet, a portfolio risk roll-up, tax P&L by lot; a messy price and dividend table; a messy FX quote log",
    analyst:
      "Same tasks, plus data tasks: the Fed's SOMA holdings (position report, weekly P&L), a trade blotter, a day with missing prices, rule changes (missing CPI, Juneteenth, T+1 settlement) and stock splits",
  },
];

export const PRODUCTS_INTRO =
  "Every task is about a real kind of instrument or book. One example of each, taken from the practice set:";

export type Product = { product: string; example: string; level: string };

export const PRODUCTS: readonly Product[] = [
  {
    product: "US Treasury bills",
    example:
      "From a 52-week bill's auction price, give the investment rate Treasury announces, including in a leap year.",
    level: "Market conventions",
  },
  {
    product: "US Treasury notes and bonds",
    example:
      "Buy a note with an odd first coupon for regular settlement: give the settlement date, accrued interest and price from a yield.",
    level: "Market conventions",
  },
  {
    product: "TIPS",
    example:
      "CPI has fallen since the TIPS was issued: give the next coupon and the principal repaid at maturity.",
    level: "Market conventions",
  },
  {
    product: "Treasury floating rate notes",
    example:
      "Give accrued interest and the next interest payment when the index changes inside the period.",
    level: "Market conventions",
  },
  {
    product: "Corporate bonds, including callable",
    example:
      "A bond trades far above its call price just before its first call date: give the yield to each call date and the yield to worst.",
    level: "Market conventions",
  },
  {
    product: "Bond portfolios and accounts",
    example:
      "From the Federal Reserve's raw SOMA holdings file, prices and CPI, produce a position report: market value, accrued interest, DV01 and duration.",
    level: "Messy data",
  },
  {
    product: "Fed P&L",
    example:
      "From the Fed's raw records of its Treasury holdings, purchases, sales and auctions, with prices and CPI, work out what the portfolio made or lost over a period, split into interest, maturities, sales and change in market value.",
    level: "Messy data",
  },
  {
    product: "Common stock",
    example:
      "Clean a messy vendor price and dividend table, then give the total return with dividends reinvested.",
    level: "Messy data",
  },
  {
    product: "ETFs and equity portfolios",
    example:
      "Give a portfolio's look-through exposure to one stock, held directly, through ETFs and through ETFs inside ETFs.",
    level: "Single-step",
  },
  {
    product: "FX spot and crosses",
    example:
      "Give a two-way NZD/CAD cross a client would get dealing through USD on two dealer quotes.",
    level: "Multi-step",
  },
  {
    product: "FX forwards",
    example:
      "Give a GBP/CHF outright forward and its forward points by covered interest parity.",
    level: "Market conventions",
  },
  {
    product: "SOFR loans and averages",
    example:
      "Give SOFR compounded in arrears with a 2-day observation shift for a loan's interest period, and the interest due.",
    level: "Market conventions",
  },
  {
    product: "Discount curves",
    example:
      "Bootstrap discount factors from deposits and par swaps, then give a zero rate and a forward rate.",
    level: "Multi-step",
  },
  {
    product: "Equity options",
    example:
      "Give a European call's Black-Scholes-Merton greeks with a continuous dividend yield.",
    level: "Multi-step",
  },
  {
    product: "Option strategies",
    example: "Value a long straddle and give its net delta.",
    level: "Multi-step",
  },
];

export const SCORING: readonly TextBlock[] = [
  {
    title: "Two independent answers",
    text: "Every expected answer is computed two independent ways. FinTekkers' services are the source of truth wherever they support the measure.",
  },
  {
    title: "Tolerances",
    text: "An answer counts as right within a set tolerance, for example half a basis point on a yield or a cent on an amount.",
  },
  {
    title: "Partial credit",
    text: "A task scores the share of its answers that are right. A model's score is the average over its scored tasks.",
  },
  {
    title: "Why answers miss",
    text: "Wrong answers are recomputed under common wrong conventions, so a miss can be named, for example “used 30/360 instead of actual/actual”.",
  },
];

/** The latest version's public practice set (dev-v0.2 in the repo). */
export const PRACTICE_SET = {
  tasks: 141,
  dataTasks: 24,
  url: `${REPO_URL}/tree/main/tasks/dev-v0.2`,
} as const;

export const PRACTICE_SET_TEXT = `The latest version's practice set is public on GitHub, with every answer: ${PRACTICE_SET.tasks} tasks across bonds, equities, rates and FX, and options at all four levels, including ${PRACTICE_SET.dataTasks} data tasks with their raw files. Use it to check your setup; the products section above shows one example of each kind of task in it.`;

export const GET_ON_BOARD_TEXT =
  "Try the practice set with the instructions on GitHub, then contact us and we'll run your model for the leaderboard.";
