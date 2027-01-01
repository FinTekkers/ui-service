/**
 * US-522: the signed-in Pro menu — 4 groups, 12 links, all at today's
 * addresses. The URLs come from dashboardMenuData (src/lib/uidata.ts) and
 * the Docs entry of sideBarURLText, never retyped, so a Vitest case can
 * assert they stay equal. Rendered by ProSideMenu (the desktop column and
 * the phone panel's group list).
 */
import { base } from "$app/paths";
import { dashboardMenuData, sideBarURLText } from "./uidata";

export type ProMenuLink = { label: string; url: string };
export type ProMenuGroup = { title: string; links: ProMenuLink[] };

// The phone panel's id lives in FreeNav.svelte (PRO_PHONE_MENU_ID), which
// free-mock-guard keeps importable from the Free tree; ProPhoneMenu takes
// it from there.

const docsUrl = sideBarURLText.find(
  (entry) => entry.id === "documentation"
)?.url;

if (!docsUrl) {
  throw new Error("proMenu: sideBarURLText has no documentation entry");
}

export const proMenuGroups: ProMenuGroup[] = [
  {
    title: "Holdings",
    links: [
      { label: "Portfolios", url: dashboardMenuData.portfolio.url },
      { label: "Positions", url: dashboardMenuData.position.url },
      { label: "Transactions", url: dashboardMenuData.transaction.url },
      {
        label: "Expired options",
        url: dashboardMenuData.expiredOptions.url,
      },
    ],
  },
  {
    title: "Reference",
    links: [
      { label: "Securities", url: dashboardMenuData.security.url },
      { label: "Prices", url: dashboardMenuData.prices.url },
      { label: "Data catalog", url: dashboardMenuData.catalog.url },
    ],
  },
  {
    title: "Rates",
    links: [
      { label: "Treasuries", url: dashboardMenuData.treasuries.url },
      { label: "Curves", url: dashboardMenuData.curves.url },
      { label: "CPI index", url: dashboardMenuData.cpiIndex.url },
    ],
  },
  {
    title: "Tools",
    links: [
      { label: "Calculators", url: dashboardMenuData.calculators.url },
      { label: "Docs", url: docsUrl },
    ],
  },
];

/**
 * The aria-current value for a menu link on `pathname`. An exact match is
 * "page"; a sub-path such as /data/portfolios/<id> is "true", following
 * the FreeNav precedent for sections. External URLs never match. The app's
 * base path is stripped from `pathname` first.
 */
export function proAriaCurrent(
  url: string,
  pathname: string
): "page" | "true" | undefined {
  if (!url.startsWith("/")) return undefined;
  const path =
    base !== "" && pathname.startsWith(base)
      ? pathname.slice(base.length) || "/"
      : pathname;
  if (path === url) return "page";
  if (path.startsWith(url.endsWith("/") ? url : `${url}/`)) return "true";
  return undefined;
}
