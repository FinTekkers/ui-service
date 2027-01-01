/**
 * Tests for the positions page header's back link.
 *
 * The positions page (+page.svelte) passes backHref="/data/portfolios" to
 * ProPageHeader when `data.portfolioId` is present. Since the full page
 * component has many heavy dependencies (PositionGrid, PositionSelect,
 * etc.), we test the conditional rendering logic using a minimal test
 * harness component that mirrors the relevant template logic.
 */
import { render, screen } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import BackLinkTestHarness from "./BackLinkTestHarness.svelte";

describe("Positions page - back to Portfolios link", () => {
  test('renders the "← Portfolios" back link when portfolioId is present', () => {
    render(BackLinkTestHarness, {
      props: { portfolioId: "portfolio-123" },
    });

    const backLink = screen.getByRole("link", { name: "← Portfolios" });
    expect(backLink).toBeInTheDocument();
    expect(backLink).toHaveAttribute("href", "/data/portfolios");
  });

  test("does NOT render the back link when portfolioId is null", () => {
    render(BackLinkTestHarness, {
      props: { portfolioId: null },
    });

    expect(
      screen.queryByRole("link", { name: "← Portfolios" })
    ).not.toBeInTheDocument();
  });

  test("does NOT render the back link when portfolioId is undefined", () => {
    render(BackLinkTestHarness, {
      props: {},
    });

    expect(
      screen.queryByRole("link", { name: "← Portfolios" })
    ).not.toBeInTheDocument();
  });
});
