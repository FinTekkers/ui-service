/**
 * US-522: the grouped Pro menu (ProSideMenu) shows the 4 groups and 12
 * links from proMenuGroups, and marks only the current page with
 * aria-current="page". (US-201's greeting, avatar and collapse button are
 * gone with DashboardSideBar.)
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import ProSideMenu from "../components/pro/ProSideMenu.svelte";
import { proMenuGroups } from "$lib/proMenu";

const renderMenu = (pathname: string, variant: "side" | "phone" = "side") =>
  render(ProSideMenu, { props: { pathname, variant } });

describe("ProSideMenu groups", () => {
  test("has the 4 group titles in order", () => {
    renderMenu("/data/portfolios");
    const nav = screen.getByRole("navigation", { name: "Pro sections" });
    expect(
      within(nav)
        .getAllByText(/^(Holdings|Reference|Rates|Tools)$/)
        .map((el) => el.textContent)
    ).toEqual(["Holdings", "Reference", "Rates", "Tools"]);
  });

  test("has exactly the 12 links, in order", () => {
    renderMenu("/data/portfolios");
    const nav = screen.getByRole("navigation", { name: "Pro sections" });
    expect(
      within(nav)
        .getAllByRole("link")
        .map((a) => a.textContent?.trim())
    ).toEqual(proMenuGroups.flatMap((g) => g.links.map((l) => l.label)));
  });

  test("links go to the menu URLs", () => {
    renderMenu("/data/portfolios");
    for (const group of proMenuGroups) {
      for (const link of group.links) {
        expect(screen.getByRole("link", { name: link.label })).toHaveAttribute(
          "href",
          link.url
        );
      }
    }
  });
});

describe("ProSideMenu current page", () => {
  test("only the current page has aria-current=page", () => {
    renderMenu("/data/prices");
    const current = screen
      .getAllByRole("link")
      .filter((a) => a.getAttribute("aria-current") === "page");
    expect(current.map((a) => a.textContent?.trim())).toEqual(["Prices"]);
  });

  test("the mark follows the page", () => {
    const { unmount } = renderMenu("/data/portfolios");
    expect(screen.getByRole("link", { name: "Portfolios" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    unmount();
    renderMenu("/data/curves");
    expect(screen.getByRole("link", { name: "Curves" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(
      screen.getByRole("link", { name: "Portfolios" })
    ).not.toHaveAttribute("aria-current");
  });

  test("a portfolio detail page marks Portfolios as its section", () => {
    renderMenu("/data/portfolios/abc");
    expect(screen.getByRole("link", { name: "Portfolios" })).toHaveAttribute(
      "aria-current",
      "true"
    );
    expect(document.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });

  test("the phone variant marks the same page", () => {
    renderMenu("/data/prices", "phone");
    expect(screen.getByRole("link", { name: "Prices" })).toHaveAttribute(
      "aria-current",
      "page"
    );
  });
});
