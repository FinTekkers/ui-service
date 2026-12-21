/**
 * US-392 metric 3: the fixture render. Both views show a bond, a TIPS, a
 * partly sold equity, cash, a stale price, a missing price and a zero-cost
 * lot. Every row's "Price used" is `price · date · source`, read from the
 * position's PRICE field (a packed PriceProto) (the bond's is
 * exactly `101.25 · 2026-10-15 · MARKET`, the stale row's has its older
 * date, the missing-price row's is —). Every LM-585 warning code (ErrorCode
 * STALE_PRICE and up) appears as a badge and in the Warnings panel; the
 * TRANSACTION view is reached through the toggle. A price is stale when its
 * as_of date is before the position's AS_OF field.
 */
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import {
  taxLotResponse,
  toPreviewRows,
  transactionResponse,
} from "$lib/preview/positionsPnlFixtures";
import PreviewPage from "../routes/(authenticated)/preview/positions-pnl/+page.svelte";
import { positionRows, rowOf } from "./helpers/previewPnlGrid";
const { ErrorCode } = error_pkg;
const { FieldProto } = field_pkg;

const LM585_CODES = Object.keys(ErrorCode).filter(
  (name) => ErrorCode[name as keyof typeof ErrorCode] >= ErrorCode.STALE_PRICE
);

const PRICE_USED = /^[\d.,]+ · \d{4}-\d{2}-\d{2} · [A-Z_]+$/;

const KINDS: Array<[string, string]> = [
  ["bond", "UST 4.25% 2031-08-15"],
  ["TIPS", "TII 1.125% 2033-01-15"],
  ["partly sold equity", "AAPL"],
  ["cash", "USD cash"],
  ["stale price", "MSFT"],
  ["missing price", "UST 2.875% 2052-05-15"],
  ["zero-cost lot", "GEHC"],
];

function badgeCodes(): string[] {
  return Array.from(
    screen.getByRole("table").querySelectorAll(".warning-badge[data-code]")
  ).map((el) => el.getAttribute("data-code") as string);
}

function panelCodes(): string[] {
  const panel = screen.getByRole("region", { name: "Warnings" });
  return Array.from(panel.querySelectorAll("li .badge")).map(
    (el) => el.textContent?.trim() as string
  );
}

function checkPricesUsed() {
  const rows = positionRows();
  expect(rows.length).toBeGreaterThanOrEqual(KINDS.length);
  for (const row of rows) {
    if (row["Security Description"] === "UST 2.875% 2052-05-15") {
      expect(row["Price used"]).toBe("—");
    } else {
      expect(row["Price used"]).toMatch(PRICE_USED);
    }
  }
  expect(rowOf("UST 4.25% 2031-08-15")["Price used"]).toBe(
    "101.25 · 2026-10-15 · MARKET"
  );
  const stale = rowOf("MSFT")["Price used"];
  expect(stale).toContain("2026-10-08");
  expect(stale).not.toContain("2026-10-15");
}

describe("/preview/positions-pnl fixtures", () => {
  test("the LM-585 codes are the five this page shows", () => {
    expect(LM585_CODES.sort()).toEqual(
      [
        "NO_PRICE",
        "STALE_PRICE",
        "TIPS_NO_CPI",
        "UNSUPPORTED_IN_VIEW",
        "ZERO_COST",
      ].sort()
    );
  });

  test.each(["TAX_LOT", "TRANSACTION"])(
    "%s shows all seven kinds, each with its price used",
    async (view) => {
      render(PreviewPage);
      await fireEvent.click(screen.getByRole("button", { name: view }));
      const descriptions = positionRows().map(
        (row) => row["Security Description"]
      );
      for (const [, description] of KINDS) {
        expect(descriptions).toContain(description);
      }
      checkPricesUsed();
    }
  );

  test.each([
    ["TAX_LOT", taxLotResponse],
    ["TRANSACTION", transactionResponse],
  ] as const)(
    "%s rows read the price from PRICE and the valuation date from AS_OF",
    (view, response) => {
      const proto = response();
      const bond = proto.getPositionsList()[0];
      const fieldsOf = bond.getFieldsList().map((f) => f.getField());
      expect(fieldsOf).toContain(FieldProto.PRICE);
      expect(fieldsOf).toContain(FieldProto.AS_OF);

      const rows = toPreviewRows(proto, view);
      for (const row of rows) {
        expect(row.asOf).toBe("2026-10-15");
      }
      const byDescription = (d: string) =>
        rows.find((row) => row[FieldProto.SECURITY_DESCRIPTION] === d);
      expect(byDescription("UST 4.25% 2031-08-15")?.price).toBe(
        "101.25 · 2026-10-15 · MARKET"
      );
      expect(byDescription("MSFT")?.price).toBe("410.00 · 2026-10-08 · MARKET");
      expect(
        rows
          .filter((row) => row.priceStale)
          .map((row) => row[FieldProto.SECURITY_DESCRIPTION])
      ).toEqual(["MSFT"]);
      expect(byDescription("UST 2.875% 2052-05-15")?.price).toBeNull();
    }
  );

  test("every LM-585 code is a badge and a Warnings entry, across the toggle", async () => {
    render(PreviewPage);
    const badges = new Set<string>();
    const panel = new Set<string>();

    // TAX_LOT (the default view).
    badgeCodes().forEach((c) => badges.add(c));
    panelCodes().forEach((c) => panel.add(c));
    expect([...badges].sort()).toEqual([...LM585_CODES].sort());

    await fireEvent.click(screen.getByRole("button", { name: "TRANSACTION" }));
    const transactionBadges = badgeCodes();
    transactionBadges.forEach((c) => badges.add(c));
    panelCodes().forEach((c) => panel.add(c));
    // UNSUPPORTED_IN_VIEW is TAX_LOT's: realised P&L is defined in
    // TRANSACTION.
    expect(new Set(transactionBadges)).toEqual(
      new Set(LM585_CODES.filter((c) => c !== "UNSUPPORTED_IN_VIEW"))
    );

    for (const code of LM585_CODES) {
      expect(badges.has(code), `${code} badge`).toBe(true);
      expect(panel.has(code), `${code} in Warnings`).toBe(true);
    }
  });

  test("each badge links to its row's entry in the Warnings panel", () => {
    render(PreviewPage);
    const panel = screen.getByRole("region", { name: "Warnings" });
    const stale = within(screen.getByRole("table"))
      .getAllByRole("link")
      .find((a) => a.getAttribute("data-code") === "STALE_PRICE");
    const target = stale?.getAttribute("href")?.slice(1) as string;
    const entry = panel.querySelector(`li[id="${target}"]`);
    expect(entry?.textContent).toContain("MSFT · lot 2024-09-16");
    expect(entry?.textContent).toContain("2026-10-08");
  });
});
