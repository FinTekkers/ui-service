/**
 * US-419: the security page's Cashflows card, one component for every
 * product: rows, "Cashflows unavailable: no price", unavailable (a muted
 * note, not an error), error, and no card for equity and cash.
 */
import { describe, expect, test } from "vitest";
import { render } from "@testing-library/svelte";
import CashflowSchedule from "../components/widgets/CashflowSchedule.svelte";
import type { CashflowSchedule as Schedule } from "$lib/valuation";

const PRICE = { value: "97.7890625", date: "2026-12-21" };

function bodyCells(container: HTMLElement): string[][] {
  return [...container.querySelectorAll("tbody tr")].map((row) =>
    [...row.querySelectorAll("td")].map((td) => td.textContent?.trim() ?? "")
  );
}

describe("US-419 metric 1: a bond's schedule", () => {
  test("one row per date with date, coupon and principal; maturity shows both", () => {
    const schedule: Schedule = {
      state: "rows",
      price: PRICE,
      rows: [
        { date: "2027-02-15", coupon: "23.125000" },
        { date: "2027-08-15", coupon: "23.125000" },
        { date: "2035-02-15", coupon: "23.125000", principal: "1000.0" },
      ],
    };
    const { container, getByRole, getAllByRole, getByText } = render(
      CashflowSchedule,
      { props: { schedule } }
    );

    expect(getByRole("heading", { name: "Cashflows" })).toBeTruthy();
    expect(getByRole("table", { name: "Cashflows" })).toBeTruthy();
    expect(
      getAllByRole("columnheader").map((th) => th.textContent?.trim())
    ).toEqual(["Date", "Coupon / interest", "Principal"]);
    expect(bodyCells(container)).toEqual([
      ["2027-02-15", "23.125000", "—"],
      ["2027-08-15", "23.125000", "—"],
      ["2035-02-15", "23.125000", "1000.0"],
    ]);
    expect(
      getByText("Valued at stored price 97.7890625 · price as of 2026-12-21")
    ).toBeTruthy();
  });

  test("a missing amount shows a dash, never 0", () => {
    const { container } = render(CashflowSchedule, {
      props: {
        schedule: {
          state: "rows",
          price: PRICE,
          rows: [
            { date: "2027-05-15" },
            { date: "2027-11-15", principal: "1000" },
          ],
        },
      },
    });
    expect(bodyCells(container)).toEqual([
      ["2027-05-15", "—", "—"],
      ["2027-11-15", "—", "1000"],
    ]);
    const amounts = [...container.querySelectorAll("td.num")].map((td) =>
      td.textContent?.trim()
    );
    expect(amounts).not.toContain("0");
  });
});

describe("US-419 metric 3: no stored price", () => {
  test('shows "Cashflows unavailable: no price" and no price line', () => {
    const { getByRole, queryByRole, container } = render(CashflowSchedule, {
      props: { schedule: { state: "no-price" } },
    });
    expect(getByRole("status").textContent?.trim()).toBe(
      "Cashflows unavailable: no price"
    );
    expect(queryByRole("table")).toBeNull();
    expect(container.textContent).not.toContain("Valued at");
  });
});

describe("US-419 metric 4: unavailable is not an error", () => {
  test.each([
    [
      "none-returned",
      PRICE,
      "Cashflows unavailable: valuation returned no cashflows for this security.",
    ],
    [
      "not-computed",
      undefined,
      "Cashflows unavailable: valuation does not compute cashflows for this security type.",
    ],
  ] as const)("%s renders a muted note", (reason, price, text) => {
    const { getByRole, queryByRole, container } = render(CashflowSchedule, {
      props: {
        schedule: { state: "unavailable", reason, ...(price ? { price } : {}) },
      },
    });
    expect(getByRole("status").textContent?.replace(/\s+/g, " ").trim()).toBe(
      text
    );
    expect(container.querySelector(".error-banner")).toBeNull();
    expect(queryByRole("alert")).toBeNull();
    expect(container.textContent?.toLowerCase()).not.toContain("error");
    expect(queryByRole("table")).toBeNull();
  });
});

describe("US-419: other states", () => {
  test("an error shows the service's message as an alert", () => {
    const { getByRole } = render(CashflowSchedule, {
      props: {
        schedule: {
          state: "error",
          message:
            "INVALID_ARGUMENT: CashflowSchedule requires a non-zero coupon frequency",
        },
      },
    });
    expect(getByRole("alert").textContent).toContain(
      "INVALID_ARGUMENT: CashflowSchedule requires a non-zero coupon frequency"
    );
  });

  test("not-applicable (equity, cash) renders no card", () => {
    const { container } = render(CashflowSchedule, {
      props: { schedule: { state: "not-applicable" } },
    });
    expect(container.querySelector("section")).toBeNull();
    expect(container.textContent?.trim()).toBe("");
  });
});
