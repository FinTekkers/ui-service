/**
 * US-407 guardrail: FreeNav highlights only the link for its `current`
 * section, with aria-current and the .current class, and `home` (the
 * homepage) highlights none.
 */
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import FreeNav from "../components/free/FreeNav.svelte";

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
