/**
 * US-472 metrics 3 and 5: an option's Valuation card, built by
 * optionValuationView from a fixture Security/GetValuation response and
 * rendered by OptionValuationCard. Labels and units are read from the
 * ledger-models catalog at test time, never typed in here.
 */
import { describe, expect, test } from "vitest";
import { render } from "@testing-library/svelte";
import OptionValuationCard from "../components/widgets/OptionValuationCard.svelte";
import { optionValuationView } from "$lib/server/option-valuation";
import { measureByName, securityOptionMeasures } from "$lib/measureCatalog";
import type { OptionValuation } from "$lib/optionValuation";
import { LM } from "./helpers/us472LedgerModels";
import {
  US472_FULL,
  US472_LONG_DECIMAL,
  US472_NO_VOL,
  buildUs472Response,
  type Us472Valuation,
} from "./fixtures/options-us472";

/** The seven card measures, in the order the item names them. */
const CARD = [
  "MODEL_PRICE",
  "IMPLIED_VOLATILITY",
  "DELTA",
  "GAMMA",
  "VEGA",
  "THETA",
  "RHO",
];

function view(v: Us472Valuation): OptionValuation {
  return optionValuationView(buildUs472Response(v, LM));
}

function tiles(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("li.tile")];
}

function tileFor(container: HTMLElement, measure: string): HTMLElement {
  const label = measureByName(measure)!.display_name;
  const tile = tiles(container).find(
    (t) => t.querySelector(".label")?.textContent?.trim() === label
  );
  if (!tile) throw new Error(`no tile labelled ${label}`);
  return tile;
}

describe("US-472: the card's measures come from the catalog", () => {
  test("the seven security-level option measures, DELTA_SHARES left out", () => {
    expect(securityOptionMeasures().map((m) => m.name)).toEqual(CARD);
  });
});

describe("US-472 metric 5: every measure returned", () => {
  test("seven tiles with label, formatted value and catalog units, 4 + 3", () => {
    const { container } = render(OptionValuationCard, {
      props: { valuation: view(US472_FULL) },
    });
    expect(tiles(container)).toHaveLength(7);
    // US-487: implied volatility as a percent, the rest at most 4 decimals.
    const shown: Record<string, string> = {
      MODEL_PRICE: "1.42",
      IMPLIED_VOLATILITY: "38.60%",
      DELTA: "0.142",
      GAMMA: "0.0121",
      VEGA: "0.104",
      THETA: "-0.086",
      RHO: "0.1235",
    };
    for (const measure of CARD) {
      const entry = measureByName(measure)!;
      const tile = tileFor(container, measure);
      expect(tile.querySelector(".value")?.textContent?.trim()).toBe(
        shown[measure]
      );
      expect(entry.units).toBeTruthy();
      expect(tile.querySelector(".unit")?.textContent?.trim()).toBe(
        entry.units
      );
    }
  });

  test("the price date and each input's own date come from the two prices", () => {
    const { getByText, queryByText } = render(OptionValuationCard, {
      props: { valuation: view(US472_FULL) },
    });
    expect(getByText("Price date 2026-09-30")).toBeTruthy();
    expect(getByText("1.42, as of 2026-09-30")).toBeTruthy();
    expect(getByText("245.10, as of 2026-09-29")).toBeTruthy();
    // option_inputs_used.price_date is never shown.
    expect(queryByText(/2026-09-28/)).toBeNull();
  });

  test("each dividend shows its dates and amount; each projected one is flagged", () => {
    const { container, getByText } = render(OptionValuationCard, {
      props: { valuation: view(US472_FULL) },
    });
    const rows = [...container.querySelectorAll("tbody tr")].map((r) =>
      [...r.querySelectorAll("td")].map((td) => td.textContent?.trim())
    );
    expect(rows).toEqual([
      ["2026-10-09", "2026-10-23", "0.75", "Announced"],
      ["2027-01-08", "2027-01-22", "0.75", "Projected"],
    ]);
    expect(container.querySelectorAll(".flag")).toHaveLength(
      US472_FULL.dividends.filter((d) => d.projected).length
    );
    expect(
      getByText(/Projected dividends have not been announced/)
    ).toBeTruthy();
  });

  test(`US-487: a long decimal (${US472_LONG_DECIMAL}) shows at most 4 decimals`, () => {
    const { container } = render(OptionValuationCard, {
      props: { valuation: view(US472_FULL) },
    });
    expect(
      tileFor(container, "RHO").querySelector(".value")?.textContent?.trim()
    ).toBe("0.1235");
  });

  test("US-487: a 28-digit volatility shows as 29.67%; a tiny greek keeps 4 significant digits", () => {
    const { container } = render(OptionValuationCard, {
      props: {
        valuation: view({
          ...US472_FULL,
          values: {
            ...US472_FULL.values,
            IMPLIED_VOLATILITY: "0.2967123456789012345678901234",
            GAMMA: "0.0000123456789",
          },
        }),
      },
    });
    expect(
      tileFor(container, "IMPLIED_VOLATILITY")
        .querySelector(".value")
        ?.textContent?.trim()
    ).toBe("29.67%");
    expect(
      tileFor(container, "GAMMA").querySelector(".value")?.textContent?.trim()
    ).toBe("0.00001235");
  });
});

describe("US-472 metric 3: no implied volatility", () => {
  test("price, volatility and every greek show the response's reason, never 0 or blank", () => {
    const { container } = render(OptionValuationCard, {
      props: { valuation: view(US472_NO_VOL) },
    });
    expect(tiles(container)).toHaveLength(7);
    for (const measure of CARD) {
      const warning = US472_NO_VOL.warnings.find((w) => w.measure === measure)!;
      const tile = tileFor(container, measure);
      expect(tile.querySelector(".value")).toBeNull();
      expect(tile.querySelector(".reason")?.textContent?.trim()).toBe(
        warning.message
      );
      expect(tile.querySelector(".reason-code")?.textContent?.trim()).toBe(
        warning.code
      );
      // The catalog units (e.g. ">= 0") are the only other text.
      const text = [...tile.querySelectorAll("p")]
        .filter((p) => !p.matches(".label, .unit"))
        .map((p) => p.textContent?.trim());
      expect(text).toEqual([warning.message, warning.code]);
    }
  });

  test("a value absent with no warning shows a fixed label, not a code", () => {
    const { container } = render(OptionValuationCard, {
      props: {
        valuation: view({
          ...US472_FULL,
          values: Object.fromEntries(
            Object.entries(US472_FULL.values).filter(([m]) => m !== "GAMMA")
          ),
        }),
      },
    });
    const tile = tileFor(container, "GAMMA");
    expect(tile.querySelector(".no-reason")?.textContent?.trim()).toBe(
      "No reason returned"
    );
    expect(tile.querySelector(".reason-code")).toBeNull();
    expect(tile.querySelector(".value")).toBeNull();
  });
});

describe("US-472: the card's other states", () => {
  test("while the call runs it says so", () => {
    const { getByRole } = render(OptionValuationCard, {
      props: { valuation: null },
    });
    expect(getByRole("status").textContent?.trim()).toBe("Valuing…");
  });

  test("a failed call shows its error and no figures", () => {
    const { getByRole, container } = render(OptionValuationCard, {
      props: {
        valuation: { state: "error", message: "UNAVAILABLE: broker down" },
      },
    });
    expect(getByRole("alert").textContent).toContain(
      "UNAVAILABLE: broker down"
    );
    expect(tiles(container)).toHaveLength(0);
  });
});
