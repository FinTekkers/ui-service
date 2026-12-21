/**
 * US-374 metrics 3 and 4: /free/btc-vs-spy's histogram card, rendered on
 * its own (a page with two PlotlyCharts draws only the first in Vitest).
 * Plotly is mocked; the card hands it two bar traces, or says
 * "Unavailable:" with the load's message and draws nothing. US-379: the
 * card counts the page's selected range, here 5Y.
 */
import { render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  react: vi.fn(),
  relayout: vi.fn(),
  purge: vi.fn(),
}));

// Under Vitest, `svelte` resolves to its SSR build, whose onMount is a
// no-op; PlotlyChart loads Plotly in onMount, so use the real hooks.
vi.mock("svelte", async (importOriginal) => {
  const internal = await import("svelte/internal");
  return {
    ...(await importOriginal<typeof import("svelte")>()),
    onMount: internal.onMount,
    onDestroy: internal.onDestroy,
  };
});
vi.mock("plotly.js-dist", () => ({
  default: {
    react: mocks.react,
    relayout: mocks.relayout,
    purge: mocks.purge,
  },
}));

import ReturnHistogram from "../components/free/btc/ReturnHistogram.svelte";
import { presetWindow, type BtcVsSpyPageData } from "$lib/free/btcVsSpy";
import { HISTOGRAM_TITLE, HISTOGRAM_Y_TITLE } from "$lib/free/returns";

const OK: BtcVsSpyPageData = {
  ok: true,
  data: {
    asOf: "2026-12-04",
    // 5Y from 2026-12-04 starts Sat 2021-12-04: the first row is Monday's.
    rows: [
      ["2021-12-06", 120_000, 465], // BTCUSD down today
      ["2024-01-10", 46_000, 476],
      ["2025-06-02", 105_000, 590],
      ["2026-12-03", 90_000, 600],
    ],
  },
};

const FIVE_YEARS = {
  data: OK,
  basis: "price" as const,
  dateWindow: presetWindow("2026-12-04", "5Y"),
  label: "5Y",
};

beforeEach(() => {
  // Plotly.react gives the element its event emitter.
  mocks.react.mockReset().mockImplementation(async (el: { on?: unknown }) => {
    el.on = vi.fn();
  });
  mocks.relayout.mockReset();
  mocks.purge.mockReset();
});

describe("the histogram card", () => {
  test("hands Plotly two bar traces, SPY and BTCUSD, on the same buckets (metric 3)", async () => {
    render(ReturnHistogram, { props: FIVE_YEARS });

    await waitFor(() => expect(mocks.react).toHaveBeenCalled());
    const [el, traces, layout] = mocks.react.mock.calls.at(-1)!;
    expect(el).toBe(screen.getByTestId("btc-spy-hist-plot"));
    expect(traces.map((t: { name: string }) => t.name)).toEqual([
      "SPY",
      "BTCUSD",
    ]);
    for (const t of traces) expect(t.type).toBe("bar");
    expect(traces[0].x).toEqual(traces[1].x);
    expect(layout.yaxis.title.text).toBe(HISTOGRAM_Y_TITLE);
    for (const t of layout.xaxis.ticktext) expect(t).toMatch(/%$/);
  });

  test("the summary panels: buy days down today, median and range", () => {
    render(ReturnHistogram, { props: FIVE_YEARS });
    const btc = screen.getByTestId("btc-hist-summary-BTCUSD");
    // Bought at 120,000 or 105,000, BTCUSD is down at 90,000 today.
    expect(btc).toHaveTextContent("2 of 4 (50%)");
    expect(btc).toHaveTextContent("−25.0% to +95.7%");
    const spy = screen.getByTestId("btc-hist-summary-SPY");
    expect(spy).toHaveTextContent("0 of 4 (0%)");
  });

  test("US-379: the intro, caption and chart label name the selected range", () => {
    render(ReturnHistogram, { props: FIVE_YEARS });
    const card = screen.getByRole("region", {
      name: `${HISTOGRAM_TITLE} — price`,
    });
    expect(card).toHaveTextContent(
      "Each bar counts the US business days in the selected range (5Y)"
    );
    expect(screen.getByTestId("btc-hist-caption")).toHaveTextContent(
      "close in the selected range (5Y) and holding to the latest close, Dec 3, 2026."
    );
    expect(screen.getByTestId("btc-spy-hist-plot")).toHaveAttribute(
      "aria-label",
      expect.stringContaining("4 US business days in the 5Y range")
    );
  });

  test.each([
    ["BTCUSD", "Unavailable: no closes are stored for BTCUSD."],
    ["SPY", "Unavailable: no closes are stored for SPY."],
    ["both", "Unavailable: the price service could not be read (broker down)."],
  ])(
    "%s unavailable: the load's message, and no histogram (metric 4)",
    async (_name, message) => {
      const { container } = render(ReturnHistogram, {
        props: {
          data: { ok: false, message },
          basis: "price",
          dateWindow: presetWindow("2026-12-04", "10Y"),
          label: "10Y",
        },
      });
      expect(screen.getByTestId("btc-hist-unavailable")).toHaveTextContent(
        message
      );
      expect(
        container.querySelector('[data-testid="btc-spy-hist-plot"]')
      ).toBeNull();
      expect(screen.queryByTestId("btc-hist-caption")).toBeNull();
      await new Promise((r) => setTimeout(r, 0));
      expect(mocks.react).not.toHaveBeenCalled();
    }
  );
});
