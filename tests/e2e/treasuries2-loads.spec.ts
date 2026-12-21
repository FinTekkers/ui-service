/**
 * Regression for the /treasuries2 500 surfaced in second-brain#263. The
 * page-server's load() called getTreasuryTransactions without threading
 * locals.user?.apiKey, so the underlying gRPC search went out
 * unauthenticated and the broker returned UNAUTHENTICATED — which load()
 * re-threw, taking the whole page to a 500 before render.
 *
 * Identical pattern to the /treasuries3 fix in 5d8f052; that branch missed
 * its sibling /treasuries2.
 *
 * After the fix the page should either render the analytics view
 * (December 2025 data is in the seed) OR the empty-state — but never 500.
 *
 * /treasuries2 is a top-level route (NOT under (authenticated)/), so
 * `.auth-shell` is not present here. Assert against the page's own H1.
 */
import { test, expect } from "@playwright/test";

test.describe("/treasuries2 — page-server apiKey threading", () => {
  test("/treasuries2 loads without 500 (apiKey threaded to getTreasuryTransactions)", async ({
    page,
  }) => {
    const response = await page.goto("/treasuries2");

    expect(response, "GET /treasuries2 returns a response").not.toBeNull();
    const status = response!.status();
    expect(status, "no 500 / no 5xx after apiKey threading").toBeLessThan(500);

    await expect(
      page.getByRole("heading", {
        level: 1,
        name: /Treasury Position Analytics/,
      })
    ).toBeVisible({ timeout: 10_000 });

    // Either the analytics view OR the empty-state is acceptable — both
    // prove load() returned cleanly. Seed contents are backend-driven.
    const graphs = page.locator(".graphs-column");
    const emptyState = page.locator(".no-data");
    const hasGraphs = await graphs.isVisible().catch(() => false);
    const hasEmptyState = await emptyState.isVisible().catch(() => false);
    expect(
      hasGraphs || hasEmptyState,
      "either the graphs column OR the empty-state is rendered"
    ).toBe(true);
  });

  // US-394: the Agency MBS tie-out card shows its three figures or says
  // why there is no tie-out, never a blank card, and the same after a
  // reload. Live data decides which (the host may lack SOMA MBS or the
  // H.4.1 series), so neither branch's numbers are asserted.
  test("/treasuries2 shows the MBS tie-out figures or its reason, the same after reload", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const states: string[] = [];
    for (const step of ["load", "reload"]) {
      if (step === "load") await page.goto("/treasuries2?week=2026-12-10");
      else await page.reload();
      const card = page.getByRole("region", { name: "Agency MBS tie-out" });
      await expect(card).toBeVisible({ timeout: 30_000 });
      await expect(card).toContainText("Week ending Wednesday Dec 9, 2026");
      // The table replaces the loading skeleton once the tie-out settles.
      await expect(card.getByRole("table")).toBeVisible({ timeout: 60_000 });
      await expect(card.getByRole("rowheader")).toHaveCount(3);
      const reason = card.getByRole("status");
      const state =
        (await reason.count()) > 0
          ? `error: ${await reason.innerText()}`
          : `figures: ${await card
              .locator("td.figure")
              .allInnerTexts()
              .then((t) => t.join(" | "))}`;
      if (state.startsWith("figures")) {
        for (const text of await card.locator("td.figure").allInnerTexts()) {
          expect(text, "every figure loaded").toMatch(/\d/);
        }
      }
      states.push(state);
    }
    test.info().annotations.push({ type: "live-data", description: states[0] });
    expect(states[1]).toBe(states[0]);
  });
});
