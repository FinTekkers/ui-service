/**
 * US-422 metric 5 (the on-page part): /free/btc-vs-spy, /free/tech-vs-sp500
 * and /free/sigma-moves each end with a "Use it in code" section holding
 * the page's TypeScript and Python samples, verbatim, each card with the
 * page's note saying what it computes, and the key from
 * $FINTEKKERS_API_KEY. The section is static: it shows the same with the
 * page's figures loaded and with every series unavailable (no key).
 *
 * Vitest renders the SSR build, where onMount never runs, so Plotly never
 * loads here; the built page's samples are checked by the e2e spec.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { render, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import { BTC_VS_SPY_CODE_NOTE, type Close } from "$lib/free/btcVsSpy";
import { TECH_VS_SP500_CODE_NOTE } from "$lib/free/techVsSp500";
import { SIGMA_CODE_NOTE } from "$lib/free/sigma";
import type { ByBasis } from "$lib/free/basis";
import { loadFreeBtcVsSpy } from "$lib/server/free-btc-vs-spy";
import { loadFreeTechVsSp500 } from "$lib/server/free-tech-vs-sp500";
import { loadFreeSigma } from "$lib/server/free-sigma";
import { loadFreeChop } from "$lib/server/free-chop";
import BtcVsSpyPage from "../routes/free/btc-vs-spy/+page.svelte";
import TechVsSp500Page from "../routes/free/tech-vs-sp500/+page.svelte";
import SigmaMovesPage from "../routes/free/sigma-moves/+page.svelte";

const KEY = "sentinel-code-section-key-422";
const NOW = new Date("2026-12-22T15:00:00Z");
const DAY = 86_400_000;

/** 600 daily closes to 2026-12-22, varying, distinct per ticker. */
async function series(ticker: string): Promise<ByBasis<Close[]>> {
  const last = Date.parse("2026-12-22T00:00:00Z");
  const k = ticker.length;
  const closes: Close[] = [];
  for (let i = 599; i >= 0; i--) {
    const date = new Date(last - i * DAY).toISOString().slice(0, 10);
    closes.push({ date, close: 100 * k + 10 * Math.sin(i / (3 + k)) + i / 10 });
  }
  return { price: closes, total: closes };
}

/** Each page: its component, its title, note and data (with or without a
 * key: none makes every figure unavailable). */
const PAGES = {
  "btc-vs-spy": {
    Page: BtcVsSpyPage,
    title: "Pull BTCUSD and SPY from the API",
    note: BTC_VS_SPY_CODE_NOTE,
    data: (apiKey?: string) => loadFreeBtcVsSpy(apiKey, series, NOW),
  },
  "tech-vs-sp500": {
    Page: TechVsSp500Page,
    title: "Pull XLK and SPY from the API",
    note: TECH_VS_SP500_CODE_NOTE,
    data: (apiKey?: string) => loadFreeTechVsSp500(apiKey, series),
  },
  "sigma-moves": {
    Page: SigmaMovesPage,
    title: "Pull SPY and TQQQ from the API",
    note: SIGMA_CODE_NOTE,
    data: async (apiKey?: string) => ({
      ...(await loadFreeSigma(apiKey, series)),
      chop: await loadFreeChop(apiKey, series),
    }),
  },
} as const;

type Page = keyof typeof PAGES;

describe.each(Object.keys(PAGES) as Page[])(
  "/free/%s: Use it in code",
  (page) => {
    const { Page, title, note, data } = PAGES[page];
    const samples = {
      TypeScript: readFileSync(
        path.resolve(`src/lib/free/samples/${page}.ts`),
        "utf8"
      ),
      Python: readFileSync(
        path.resolve(`src/lib/free/samples/${page}.py`),
        "utf8"
      ),
    };

    test.each([
      ["with the page's figures", KEY],
      ["with no key, every figure unavailable", undefined],
    ])("shows both samples and the note, %s", async (_, apiKey) => {
      const loaded = await data(apiKey);
      if (apiKey) expect(JSON.stringify(loaded)).toContain('"ok":true');
      else expect(JSON.stringify(loaded)).not.toContain('"ok":true');
      const { getByRole } = render(Page as unknown as typeof TechVsSp500Page, {
        props: { data: loaded as never },
      });

      const section = getByRole("region", { name: title });
      const scoped = within(section);
      expect(scoped.getByText("Use it in code")).toBeTruthy();
      expect(section.textContent).toContain("Security.GetPriceSeries");
      expect(section.textContent).toContain("$FINTEKKERS_API_KEY");

      for (const lang of ["TypeScript", "Python"] as const) {
        const pre = scoped.getByLabelText(
          `Ticker search and price series, ${lang} sample`
        );
        expect(pre.textContent).toBe(samples[lang].trimEnd());
        const card = pre.parentElement as HTMLElement;
        expect(
          card.querySelector(".note")?.textContent?.replace(/^Note/, "")
        ).toBe(note);
      }
      // The note says what the page computes, and that the samples stop at
      // the points.
      expect(note).toMatch(/^The page /);
      expect(note).toMatch(
        /The samples make the same calls and stop at the points\.$/
      );

      // The section is the page's last block, after its figures.
      expect(section.nextElementSibling).toBeNull();
      expect(section.previousElementSibling).not.toBeNull();
    });
  }
);
