/**
 * US-418: the security page's Dividends and splits and Price history
 * sections. Each dividend (ex-date, amount) and split (ex-date, ratio)
 * renders exactly (metric 2); an equity with none says "No dividends or
 * splits" (metric 3); a bond's page has no corporate-actions section
 * (metric 4); price history shows only when the series has points
 * (metric 5). A missing field is "—"; a failed read is "unavailable",
 * never empty. Chart checks are on the section DOM only: Plotly never
 * draws under Vitest.
 */
import { render, screen, cleanup, within } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import CorporateActionsSection from "../components/widgets/CorporateActionsSection.svelte";
import SecurityExtrasSections from "../components/widgets/SecurityExtrasSections.svelte";
import type { CorporateActions, SecurityExtras } from "$lib/securityExtras";

const ok = (
  data: Omit<CorporateActions, "sharesHeld"> & { sharesHeld?: string | null }
) => ({
  status: "ok" as const,
  data: { sharesHeld: null, ...data },
});

function rows(name: string): string[][] {
  return within(screen.getByRole("table", { name }))
    .getAllByRole("row")
    .slice(1)
    .map((tr) =>
      Array.from(tr.querySelectorAll("td")).map((td) =>
        (td.textContent ?? "").trim()
      )
    );
}

describe("CorporateActionsSection", () => {
  afterEach(() => cleanup());

  test("renders each dividend's ex-date and amount and each split's ratio (metric 2)", () => {
    render(CorporateActionsSection, {
      props: {
        section: ok({
          dividends: [
            {
              uuid: null,
              exDate: "2020-11-06",
              amount: "0.205",
              currency: "USD",
              taxSplits: [],
            },
            {
              uuid: null,
              exDate: "2020-08-07",
              amount: "0.82",
              currency: "USD",
              taxSplits: [],
            },
          ],
          splits: [{ exDate: "2020-08-31", from: "1.000000", to: "4.000000" }],
        }),
      },
    });
    expect(rows("Dividends")).toEqual([
      ["2020-11-06", "USD 0.205", "not known yet", "not known yet"],
      ["2020-08-07", "USD 0.82", "not known yet", "not known yet"],
    ]);
    expect(rows("Splits")).toEqual([["2020-08-31", "4-for-1"]]);
    expect(
      screen.getByText(/Stored corporate actions · 2 dividends, 1 split/)
    ).toBeTruthy();
  });

  test("a 2-to-3 split reads 3-for-2", () => {
    render(CorporateActionsSection, {
      props: {
        section: ok({
          dividends: [],
          splits: [{ exDate: "2010-01-04", from: "2", to: "3" }],
        }),
      },
    });
    expect(rows("Splits")).toEqual([["2010-01-04", "3-for-2"]]);
    // Only splits stored: the other table says so.
    expect(screen.getByText("None stored")).toBeTruthy();
  });

  test("an equity with no rows shows No dividends or splits and no error (metric 3)", () => {
    render(CorporateActionsSection, {
      props: { section: ok({ dividends: [], splits: [] }) },
    });
    expect(screen.getByText("No dividends or splits")).toBeTruthy();
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  test("a missing amount, date or ratio side shows —, never 0 or a guess", () => {
    render(CorporateActionsSection, {
      props: {
        section: ok({
          dividends: [
            {
              uuid: null,
              exDate: "2024-11-08",
              amount: null,
              currency: "USD",
              taxSplits: [],
            },
            {
              uuid: null,
              exDate: null,
              amount: "0.25",
              currency: null,
              taxSplits: [],
            },
          ],
          splits: [{ exDate: "2014-06-09", from: null, to: "7" }],
        }),
      },
    });
    expect(rows("Dividends")).toEqual([
      ["2024-11-08", "—", "not known yet", "not known yet"],
      ["—", "0.25", "not known yet", "not known yet"],
    ]);
    expect(rows("Splits")).toEqual([["2014-06-09", "—"]]);
  });

  test("a failed read says unavailable, never No dividends or splits", () => {
    render(CorporateActionsSection, {
      props: { section: { status: "unavailable" } },
    });
    expect(screen.getByText("Corporate actions unavailable")).toBeTruthy();
    expect(screen.queryByText("No dividends or splits")).toBeNull();
  });
});

describe("SecurityExtrasSections", () => {
  afterEach(() => cleanup());

  const renderExtras = (extras: SecurityExtras) =>
    render(SecurityExtrasSections, { props: { extras } });

  test("a bond with no stored series renders neither section (metric 4)", () => {
    renderExtras({});
    expect(screen.queryByTestId("corporate-actions")).toBeNull();
    expect(screen.queryByText("Dividends and splits")).toBeNull();
    expect(screen.queryByTestId("price-history")).toBeNull();
  });

  test("a series with points renders the price history section (metric 5)", () => {
    renderExtras({
      priceHistory: {
        status: "ok",
        data: [
          { date: "2024-01-02", close: 185.64 },
          { date: "2026-12-21", close: 254.5 },
        ],
      },
    });
    const section = screen.getByTestId("price-history");
    expect(within(section).getByRole("heading").textContent).toBe(
      "Price history"
    );
    expect(section.textContent).toContain(
      "Stored price series · 2024-01-02 to 2026-12-21 · 2 points"
    );
    expect(screen.getByTestId("price-history-chart")).toBeTruthy();
  });

  test("an empty series (no priceHistory key) renders no price history section", () => {
    renderExtras({ corporateActions: ok({ dividends: [], splits: [] }) });
    expect(screen.queryByTestId("price-history")).toBeNull();
    expect(screen.queryByText("Price history")).toBeNull();
    expect(screen.getByTestId("corporate-actions")).toBeTruthy();
  });

  test("a failed price read says unavailable", () => {
    renderExtras({ priceHistory: { status: "unavailable" } });
    expect(screen.getByText("Price history unavailable")).toBeTruthy();
    expect(screen.queryByTestId("price-history-chart")).toBeNull();
  });
});
