/**
 * US-203: sidebar and top-bar links go to one fixed page whatever page you
 * are on. They used to be relative ("portfolios"), so from
 * /data/portfolios/ the Portfolio link went to /data/portfolios/portfolios.
 * US-522: retargeted to the grouped ProSideMenu and the FreeNav Pro link;
 * the "Look at data now" button and the "Hi Ada" greeting are gone.
 */
import { render, screen, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import FreeNav from "../components/free/FreeNav.svelte";
import ProSideMenu from "../components/pro/ProSideMenu.svelte";
import { setBase } from "./stubs/app-paths";

const ORIGIN = "https://www.fintekkers.org";
const DOCS_URL = "https://github.com/FinTekkers/ledger-models";

const PAGES = [
  "/",
  "/data/portfolios", // post-login landing URL
  "/data/portfolios/",
  "/data/portfolios/abc",
  "/data/positions",
  "/data/treasury_curve",
  "/login",
];

// Menu labels and paths, by hand: not derived from proMenuGroups.
const EXPECTED_MENU: [string, string][] = [
  ["Portfolios", "/data/portfolios"],
  ["Positions", "/data/positions"],
  ["Transactions", "/data/transactions"],
  ["Expired options", "/data/options/expired"],
  ["Securities", "/data/securities"],
  ["Prices", "/data/prices"],
  ["Data catalog", "/data/catalog"],
  ["Treasuries", "/data/treasury_curve"],
  ["Curves", "/data/curves"],
  ["CPI index", "/data/cpi_index"],
  ["Calculators", "/data/calculators"],
  ["Docs", DOCS_URL],
];

/** Pathname the browser navigates to when `href` is clicked on `page`. */
const resolveFrom = (page: string, href: string) =>
  new URL(href, ORIGIN + page).pathname;

const hasDoubledSegment = (pathname: string) =>
  pathname
    .split("/")
    .filter(Boolean)
    .some((segment, i, all) => i > 0 && segment === all[i - 1]);

const renderMenu = (pathname = "/data/portfolios") =>
  render(ProSideMenu, { props: { pathname } });

const menuNav = (container: HTMLElement) =>
  within(container).getByRole("navigation", { name: "Pro sections" });

const renderNav = () =>
  render(FreeNav, { props: { current: "pro", user: { navName: "Ada" } } });

const hrefOf = (name: string) =>
  screen.getByRole("link", { name }).getAttribute("href") as string;

afterEach(() => setBase(""));

describe("ProSideMenu links", () => {
  test("has exactly the 12 menu links, in order", () => {
    const { container } = renderMenu();
    const links = within(menuNav(container)).getAllByRole("link");
    expect(links).toHaveLength(12);
    expect(links.map((a) => a.textContent?.trim())).toEqual(
      EXPECTED_MENU.map(([name]) => name)
    );
  });

  test.each(PAGES)("from %s every link goes to its fixed path", (page) => {
    renderMenu();
    for (const [name, path] of EXPECTED_MENU) {
      const href = hrefOf(name);
      if (path === DOCS_URL) {
        expect(href, name).toBe(DOCS_URL);
        continue;
      }
      const resolved = resolveFrom(page, href);
      expect(resolved, `${name} from ${page}`).toBe(path);
      expect(hasDoubledSegment(resolved)).toBe(false);
    }
  });
});

describe("FreeNav Pro links", () => {
  test.each(PAGES)("from %s Pro goes to /data/portfolios", (page) => {
    renderNav();
    const resolved = resolveFrom(page, hrefOf("Pro"));
    expect(resolved).toBe("/data/portfolios");
    expect(hasDoubledSegment(resolved)).toBe(false);
  });

  test.each(PAGES)("from %s the name goes to /data/profile", (page) => {
    renderNav();
    expect(resolveFrom(page, hrefOf("Ada"))).toBe("/data/profile");
  });

  test("Log out goes to /logout", () => {
    renderNav();
    expect(hrefOf("Log out")).toBe("/logout");
  });

  test("Docs link is unchanged", () => {
    renderMenu();
    expect(hrefOf("Docs")).toBe(DOCS_URL);
  });
});

describe("under a base path", () => {
  test("every internal link is prefixed once with the base path", () => {
    setBase("/app");
    const { container, unmount } = renderMenu();
    const menuHrefs = within(menuNav(container))
      .getAllByRole("link")
      .map((a) => a.getAttribute("href") as string);
    expect(menuHrefs).toHaveLength(12);
    expect(menuHrefs.slice(0, 11)).toEqual(
      EXPECTED_MENU.slice(0, 11).map(([, path]) => "/app" + path)
    );
    expect(menuHrefs[11]).toBe(DOCS_URL);
    unmount();

    renderNav();
    expect(hrefOf("Pro")).toBe("/app/data/portfolios");
    expect(hrefOf("Ada")).toBe("/app/data/profile");
    expect(hrefOf("Log out")).toBe("/app/logout");

    for (const href of menuHrefs.slice(0, 11)) {
      expect(href.startsWith("/app/data/")).toBe(true);
      expect(href.startsWith("/app/app/")).toBe(false);
    }
  });
});
