/**
 * US-417: SecurityDetail shows per-type cards. Coupon and Issuance appear
 * for bond, TIPS, FRN and MBS (and a T-bill, whose missing coupon shows
 * "—", never 0); never for equity or cash. A missing value shows "—".
 */
import { render, screen, cleanup } from "@testing-library/svelte";
import { afterEach, describe, expect, test } from "vitest";
import SecurityDetail from "../components/widgets/SecurityDetail.svelte";
import { us417Row, type Us417Key } from "./helpers/us417Securities";

function renderDetail(key: Us417Key) {
  render(SecurityDetail, { props: { security: us417Row(key) } });
}

function headings(): string[] {
  return screen
    .getAllByRole("heading")
    .map((h) => (h.textContent ?? "").trim());
}

function fieldValue(label: string): string {
  const labelEl = screen.getByText(label, { selector: ".field-label" });
  return (labelEl.nextElementSibling?.textContent ?? "").trim();
}

describe("US-417: SecurityDetail per-type cards", () => {
  afterEach(() => cleanup());

  test.each(["bond", "tips", "frn", "mbs", "tbill"] as Us417Key[])(
    "%s shows the Coupon and Issuance cards",
    (key) => {
      renderDetail(key);
      expect(headings()).toEqual([
        "Security",
        "Coupon",
        "Issuance",
        "Reference",
      ]);
    }
  );

  test.each(["equity", "equityNoDate", "cash"] as Us417Key[])(
    "%s never shows the Coupon or Issuance cards",
    (key) => {
      renderDetail(key);
      expect(headings()).toEqual(["Security", "Reference"]);
      expect(screen.queryByText("Coupon")).toBeNull();
      expect(screen.queryByText("Issuance")).toBeNull();
    }
  );

  test("bond shows its coupon, maturity and outstanding", () => {
    renderDetail("bond");
    expect(fieldValue("Rate")).toBe("4.375%");
    expect(fieldValue("Maturity Date")).toBe("2030/11/30");
    expect(fieldValue("Outstanding")).toBe("$72,416,000,000.00");
    expect(fieldValue("Product Class")).toBe("BondSecurity");
  });

  test("a T-bill's missing coupon shows —, never 0", () => {
    renderDetail("tbill");
    expect(fieldValue("Rate")).toBe("—");
  });

  test("a bond with no outstanding or maturity shows — for both", () => {
    renderDetail("bondNoQtyNoMaturity");
    expect(fieldValue("Outstanding")).toBe("—");
    expect(fieldValue("Maturity Date")).toBe("—");
  });

  test("equity shows its first trade date and settlement currency", () => {
    renderDetail("equity");
    expect(fieldValue("First Trade Date")).toBe("1980/12/12");
    expect(fieldValue("Settlement CCY")).toBe("USD");
    expect(fieldValue("Product Class")).toBe("EquitySecurity");
  });

  test("an equity with no first_trade_date shows it as missing", () => {
    renderDetail("equityNoDate");
    expect(fieldValue("First Trade Date")).toBe("—");
  });

  test("cash shows its issue date and product class", () => {
    renderDetail("cash");
    expect(fieldValue("Issue Date")).toBe("1792/04/02");
    expect(fieldValue("Product Class")).toBe("CashSecurity");
  });
});
