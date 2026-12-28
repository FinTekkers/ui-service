/**
 * US-420: /free/soma and /free (which renders the same page) each show a
 * "Use it in code" section with the TypeScript and Python samples, each
 * card with a non-empty note saying what the page computes, and the key
 * from $FINTEKKERS_API_KEY. Neither page says "No API key needed".
 */
import { render, within } from "@testing-library/svelte";
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({ searchPositions: vi.fn() }));
vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));

import { loadFreeSoma } from "$lib/server/free-soma";
import SomaPage from "../routes/free/soma/+page.svelte";
import FreePage from "../routes/free/+page.svelte";

const NOW = new Date("2026-11-05T15:00:00Z");

describe.each([
  ["/free/soma", SomaPage],
  ["/free", FreePage],
] as const)("%s: Use it in code", (_, Page) => {
  test("has both samples, each with a note, and no 'No API key needed'", async () => {
    // No key: every figure is unavailable and no search is made; the code
    // section doesn't depend on the data.
    const data = await loadFreeSoma(undefined, null, NOW);
    const { container, getByRole } = render(
      Page as unknown as typeof FreePage,
      { props: { data: { ...data, dataset: "soma" } } }
    );
    expect(mocks.searchPositions).not.toHaveBeenCalled();

    const section = getByRole("region", {
      name: "Pull SOMA data from the API",
    });
    const scoped = within(section);
    expect(scoped.getByText("Use it in code")).toBeTruthy();
    expect(section.textContent).toContain("$FINTEKKERS_API_KEY");

    const cards = ["TypeScript", "Python"].map(
      (lang) =>
        scoped.getByLabelText(`The four position searches, ${lang} sample`)
          .parentElement as HTMLElement
    );
    for (const card of cards) {
      const note = card.querySelector(".note");
      expect(note?.textContent?.replace(/^Note/, "").trim()).toMatch(
        /^The page adds up par by Treasury type/
      );
    }

    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).not.toMatch(/no api key needed/i);
  });
});
