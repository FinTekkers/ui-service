/**
 * US-407 guardrail: FreeNav highlights only the link for its `current`
 * section, with aria-current and the .current class, and `home` (the
 * homepage) highlights none.
 */
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import FreeNav, { PRO_PHONE_MENU_ID } from "../components/free/FreeNav.svelte";

const CASES = [
  { current: "free", link: "Free data explorer", ariaCurrent: "true" },
  { current: "benchmark", link: "AI Benchmark", ariaCurrent: "page" },
  { current: "contact", link: "Contact", ariaCurrent: "page" },
  { current: "home", link: undefined, ariaCurrent: undefined },
] as const;

describe("FreeNav current", () => {
  for (const { current, link, ariaCurrent } of CASES) {
    test(`${current} highlights ${link ?? "no link"}`, () => {
      render(FreeNav, { props: { current } });
      const nav = screen.getByRole("navigation", { name: "Primary" });
      const highlighted = within(nav)
        .getAllByRole("link")
        .map((a) => ({
          name: a.textContent?.trim(),
          ariaCurrent: a.getAttribute("aria-current"),
          current: a.classList.contains("current"),
        }))
        .filter((a) => a.ariaCurrent !== null || a.current);
      expect(highlighted).toEqual(
        link ? [{ name: link, ariaCurrent, current: true }] : []
      );
    });
  }
});

// US-522: signed in, the nav shows Pro as the current section, the user's
// name (or "Profile") and Log out, plus the phone Menu button.
describe("FreeNav signed in", () => {
  test("pro highlights the Pro link to /data/portfolios", () => {
    render(FreeNav, { props: { current: "pro", user: { navName: null } } });
    const pro = screen.getByRole("link", { name: "Pro" });
    expect(pro).toHaveAttribute("href", "/data/portfolios");
    // "true", not "page": the side menu's link owns the page's single
    // aria-current="page".
    expect(pro).toHaveAttribute("aria-current", "true");
    expect(pro.classList.contains("current")).toBe(true);
  });

  test("the name links to /data/profile", () => {
    render(FreeNav, { props: { current: "pro", user: { navName: "Ada" } } });
    expect(screen.getByRole("link", { name: "Ada" })).toHaveAttribute(
      "href",
      "/data/profile"
    );
    expect(
      screen.queryByRole("link", { name: "Profile" })
    ).not.toBeInTheDocument();
  });

  test("with no name the link reads Profile", () => {
    render(FreeNav, { props: { current: "pro", user: { navName: null } } });
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "href",
      "/data/profile"
    );
  });

  test("Log out links to /logout", () => {
    render(FreeNav, { props: { current: "pro", user: { navName: null } } });
    expect(screen.getByRole("link", { name: "Log out" })).toHaveAttribute(
      "href",
      "/logout"
    );
  });

  test("signed out there is no Menu button", () => {
    render(FreeNav, { props: { current: "free" } });
    expect(
      screen.queryByRole("button", { name: "Menu" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Pro register/login" })
    ).toBeInTheDocument();
  });

  test("the Menu button carries the panel id and the open state", async () => {
    const { component } = render(FreeNav, {
      props: { current: "pro", user: { navName: null }, menuOpen: false },
    });
    const button = screen.getByRole("button", { name: "Menu" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveAttribute("aria-controls", PRO_PHONE_MENU_ID);
    await component.$set({ menuOpen: true });
    expect(screen.getByRole("button", { name: "Close" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });

  test("Escape closes the menu and returns focus to the button", async () => {
    render(FreeNav, {
      props: { current: "pro", user: { navName: null }, menuOpen: true },
    });
    const button = screen.getByRole("button", { name: "Close" });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByRole("button", { name: "Menu" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
    expect(document.activeElement).toBe(button);
  });
});
