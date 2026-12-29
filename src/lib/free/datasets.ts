// The public datasets in the Free data explorer (/free/*). DatasetPicker
// lists these, and each dataset's page lives at its href. US-338: one entry
// per fund in ETF_FUNDS, at /free/etf/<slug>.
import { ETF_FUNDS } from "./etf/funds";

export interface FreeDataset {
  id:
    | "soma"
    | "soma-pnl"
    | "soma-coupon"
    | "tips"
    | `etf-${string}`
    | "tech-vs-sp500"
    | "sigma-moves"
    | "btc-vs-spy"
    | "ant-vs-big-tech"
    | "corporate-bond-crwv-2030";
  label: string;
  href: string;
}

export const FREE_DATASETS: readonly FreeDataset[] = [
  { id: "soma", label: "Federal Reserve SOMA Holdings", href: "/free/soma" },
  // US-444: the same portfolio's profit and loss, a tab beside Holdings.
  {
    id: "soma-pnl",
    label: "Federal Reserve SOMA profit and loss",
    href: "/free/soma-pnl",
  },
  // US-507: the same portfolio's book yield, a third tab.
  {
    id: "soma-coupon",
    label: "Federal Reserve SOMA book yield",
    href: "/free/treasury-book-yield",
  },
  {
    id: "tips",
    label: "Treasury Inflation Protected Securities",
    href: "/free/tips",
  },
  ...ETF_FUNDS.map(
    (fund): FreeDataset => ({
      id: `etf-${fund.slug}`,
      label: `${fund.name} (${fund.ticker})`,
      href: `/free/etf/${fund.slug}`,
    })
  ),
  {
    id: "tech-vs-sp500",
    label: "Tech's drawdown relative to the S&P 500",
    href: "/free/tech-vs-sp500",
  },
  // US-341: no ticker in the label; the picker links are found by name.
  {
    id: "sigma-moves",
    label: "Sigma moves: daily returns in standard deviations",
    href: "/free/sigma-moves",
  },
  // US-373: no "SPY" in the label; the picker links are found by name.
  {
    id: "btc-vs-spy",
    label: "Bitcoin vs the S&P 500: cumulative return",
    href: "/free/btc-vs-spy",
  },
  // US-458: Anthropic's average daily move against the ten big tech names.
  {
    id: "ant-vs-big-tech",
    label: "Anthropic vs big tech: average daily move",
    href: "/free/ant-vs-big-tech",
  },
  // US-354: one corporate bond, valued live by valuation-service.
  {
    id: "corporate-bond-crwv-2030",
    label: "CoreWeave 9.25% 2030 corporate bond",
    href: "/free/corporate-bond/crwv-2030",
  },
];

// True on the dataset's page and any page below it (/free/tips/<cusip>),
// but not on a sibling that only shares the prefix (/free/tipsx).
export function isCurrentDataset(
  dataset: FreeDataset,
  pathname: string
): boolean {
  return pathname === dataset.href || pathname.startsWith(dataset.href + "/");
}
