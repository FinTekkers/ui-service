/**
 * US-392 metric 1: /preview/positions-pnl says it is sample data. The banner
 * is a role="note" with exactly "Preview · sample data, not live", and the
 * rendered document title (from <svelte:head>) contains "Preview".
 */
import { render, screen } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import PreviewPage from "../routes/(authenticated)/preview/positions-pnl/+page.svelte";

describe("/preview/positions-pnl is labelled as a preview", () => {
  afterEach(() => {
    document.title = "";
  });

  test("the banner is a note reading exactly 'Preview · sample data, not live'", () => {
    render(PreviewPage);
    expect(screen.getByRole("note").textContent?.trim()).toBe(
      "Preview · sample data, not live"
    );
  });

  test("the rendered document title contains 'Preview'", () => {
    expect(document.title).toBe("");
    render(PreviewPage);
    expect(document.title).toContain("Preview");
  });
});
