/**
 * US-392 metric 4 and guardrail 2. The TAX_LOT / TRANSACTION toggle swaps
 * fixture sets; absent values show —; the totals row shows market value,
 * unrealised and realised P&L, "excludes N" and P&L % = total unrealised
 * P&L ÷ total cost of the included rows, checked against values worked by
 * hand from the fixtures (see positionsPnlFixtures.ts). With none of the new
 * props, PositionGrid shows no P&L preview column, badge or "excludes".
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, test } from "vitest";
import PreviewPage from "../routes/(authenticated)/preview/positions-pnl/+page.svelte";
import PositionGrid from "../components/widgets/PositionGrid.svelte";
import {
  gridShape,
  taxLotResponse,
  toPreviewRows,
} from "$lib/preview/positionsPnlFixtures";
import { pnlTotals } from "$lib/pnlTotals";
import { warningsByPosition, warningsOfPosition } from "$lib/positionWarnings";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { positionRows, rowOf, totalRow } from "./helpers/previewPnlGrid";
const { PositionProto } = position_pkg;
const { MeasureProto } = measure_pkg;

// Worked by hand from the fixtures; the same in both views.
const MARKET_VALUE = 1_012_500 + 22_000 + 250_000 + 32_800 + 2_550; // 1,319,850
const UNREALISED = 17_500 + 4_000 + 0 + 8_800 + 2_550; // 32,850
const COST = 995_000 + 18_000 + 250_000 + 24_000 + 0; // 1,287,000

describe("the TAX_LOT / TRANSACTION toggle", () => {
  test("opens in TAX_LOT and switches to the TRANSACTION set", async () => {
    render(PreviewPage);
    const taxLot = screen.getByRole("button", { name: "TAX_LOT" });
    const transaction = screen.getByRole("button", { name: "TRANSACTION" });
    expect(taxLot.getAttribute("aria-pressed")).toBe("true");
    expect(rowOf("AAPL", "2026-05-20")["Directed Quantity"]).toBe("$50.00");
    expect(positionRows()).toHaveLength(8);

    await fireEvent.click(transaction);

    expect(transaction.getAttribute("aria-pressed")).toBe("true");
    expect(taxLot.getAttribute("aria-pressed")).toBe("false");
    expect(positionRows()).toHaveLength(7);
    // One AAPL row of 110 shares, with its realised P&L: TRANSACTION only.
    const aapl = rowOf("AAPL");
    expect(aapl["Directed Quantity"]).toBe("$110.00");
    expect(aapl["Realized P&L"]).toBe("$1,600.00");
    expect(screen.queryByText("Tax Lot Open Date")).toBeNull();
  });
});

describe("absent values", () => {
  test.each(["TAX_LOT", "TRANSACTION"])(
    "%s: the missing-price row and the zero-cost P&L % show —, and nothing shows NaN",
    async (view) => {
      render(PreviewPage);
      await fireEvent.click(screen.getByRole("button", { name: view }));

      const missing = rowOf("UST 2.875% 2052-05-15");
      expect(missing["Market Value"]).toBe("—");
      expect(missing["Unrealized P&L"]).toBe("—");
      expect(missing["P&L %"]).toBe("—");
      expect(missing["Price used"]).toBe("—");

      const zeroCost = rowOf("GEHC");
      expect(zeroCost["Unrealized P&L"]).toBe("$2,550.00");
      expect(zeroCost["P&L %"]).toBe("—");

      expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity|∞/);
    }
  );

  test("TAX_LOT shows realised P&L as —, as LM-585 makes it absent there", () => {
    render(PreviewPage);
    for (const row of positionRows()) {
      expect(row["Realized P&L"]).toBe("—");
    }
  });
});

describe("totals", () => {
  test("TAX_LOT totals match the hand-worked values", () => {
    render(PreviewPage);
    const total = totalRow();
    expect(total["Market Value"]).toBe("$1,319,850.00");
    expect(MARKET_VALUE).toBe(1_319_850);
    expect(total["Unrealized P&L"]).toBe("$32,850.00");
    expect(UNREALISED).toBe(32_850);
    expect(total["Realized P&L"]).toBe("—");
    expect(total["Security Description"]).toContain("excludes 2");
    expect(total["Security Description"]).toContain(
      "TII 1.125% 2033-01-15 · lot 2026-02-12, UST 2.875% 2052-05-15 · lot 2023-06-01"
    );
    // 32,850 ÷ 1,287,000 = 2.5524…%
    expect(((UNREALISED / COST) * 100).toFixed(2)).toBe("2.55");
    expect(total["P&L %"]).toBe("2.55%");
  });

  test("TRANSACTION totals drop the excluded row's realised P&L", async () => {
    render(PreviewPage);
    await fireEvent.click(screen.getByRole("button", { name: "TRANSACTION" }));
    expect(rowOf("UST 2.875% 2052-05-15")["Realized P&L"]).toBe("$2,000.00");
    const total = totalRow();
    expect(total["Market Value"]).toBe("$1,319,850.00");
    expect(total["Unrealized P&L"]).toBe("$32,850.00");
    // 1,600 (AAPL) only; UST 2052's 2,000 leaves with its row.
    expect(total["Realized P&L"]).toBe("$1,600.00");
    expect(total["Security Description"]).toContain("excludes 2");
    expect(total["P&L %"]).toBe("2.55%");
  });
});

describe("pnlTotals", () => {
  const row = (
    label: string,
    marketValue: unknown,
    unrealised: unknown,
    realised?: unknown
  ) => ({ label, marketValue, unrealised, realised });

  test("P&L % is null, not Infinity, when the included cost is 0", () => {
    const totals = pnlTotals([row("A", "300", "300"), row("B", "50", "50")]);
    expect(totals.cost).toBe(0);
    expect(totals.pnlPercent).toBeNull();
  });

  test("an excluded row's realised P&L is not in the realised total", () => {
    const totals = pnlTotals([
      row("priced", "110", "10", "5"),
      row("no price", undefined, undefined, "2000"),
    ]);
    expect(totals.realised).toBe(5);
    expect(totals.excluded).toBe(1);
    expect(totals.excludedLabels).toEqual(["no price"]);
    expect(totals.pnlPercent).toBe(10);
  });

  test("realised is null when no included row has it, and '' is absent", () => {
    const totals = pnlTotals([row("A", "110", "10", ""), row("B", "", "1")]);
    expect(totals.realised).toBeNull();
    expect(totals.marketValue).toBe(110);
    expect(totals.excluded).toBe(1);
  });
});

describe("warningsByPosition", () => {
  test("groups by row and code, keeps measures and the first message", () => {
    const byRow = warningsByPosition([
      {
        rowId: "a",
        warnings: [{ code: "STALE_PRICE", measure: MeasureProto.PROFIT_LOSS }],
      },
      {
        rowId: "b",
        warnings: [
          { code: "NO_PRICE", measure: MeasureProto.PROFIT_LOSS },
          {
            code: "NO_PRICE",
            measure: MeasureProto.PROFIT_LOSS_PERCENT,
            message: "No price.",
          },
          { code: "NO_PRICE", measure: MeasureProto.PROFIT_LOSS },
          { code: "ZERO_COST" },
        ],
      },
      { rowId: "c", warnings: [] },
    ]);
    expect(byRow.b).toEqual([
      {
        code: "NO_PRICE",
        measures: ["PROFIT_LOSS", "PROFIT_LOSS_PERCENT"],
        message: "No price.",
      },
      { code: "ZERO_COST", measures: [], message: "" },
    ]);
    expect(byRow.a.map((w) => w.code)).toEqual(["STALE_PRICE"]);
    expect(Object.keys(byRow)).toEqual(["a", "b"]);
  });
});

describe("warningsOfPosition", () => {
  test("a position without getWarningsList has none", () => {
    expect(warningsOfPosition(new PositionProto())).toEqual([]);
    expect(warningsOfPosition({})).toEqual([]);
  });

  test("reads WarningProtos: ErrorCode by name, measure 0 or absent as unset, detail text or the default", () => {
    // A narrow fake: today's package has no PositionProto.warnings or
    // WarningProto.measure.
    const w = (code: number, measure?: number, text?: string) => ({
      getCode: () => code,
      ...(measure === undefined ? {} : { getMeasure: () => measure }),
      ...(text === undefined
        ? {}
        : { getDetail: () => ({ getMessageForUser: () => text }) }),
    });
    const position = {
      getWarningsList: () => [
        w(4, MeasureProto.PROFIT_LOSS, "Price dated 2026-10-08."),
        w(5, 0),
        w(6, MeasureProto.PROFIT_LOSS_PERCENT, ""),
        w(7, MeasureProto.REALIZED_PROFIT_LOSS),
        w(8),
        w(
          3,
          MeasureProto.PROFIT_LOSS,
          "NO_CALL_AFTER_SETTLEMENT: not a P&L code"
        ),
        w(0),
        w(99),
      ],
    };
    const read = warningsOfPosition(position);
    expect(read.map(({ code, measure }) => ({ code, measure }))).toEqual([
      { code: "STALE_PRICE", measure: MeasureProto.PROFIT_LOSS },
      { code: "NO_PRICE", measure: undefined },
      { code: "ZERO_COST", measure: MeasureProto.PROFIT_LOSS_PERCENT },
      {
        code: "UNSUPPORTED_IN_VIEW",
        measure: MeasureProto.REALIZED_PROFIT_LOSS,
      },
      { code: "TIPS_NO_CPI", measure: undefined },
    ]);
    expect(read[0].message).toBe("Price dated 2026-10-08.");
    // No detail, or empty text: each code has its own non-empty default.
    const defaults = read.slice(1).map((r) => r.message);
    expect(defaults.every((m) => typeof m === "string" && m.length > 0)).toBe(
      true
    );
    expect(new Set(defaults).size).toBe(defaults.length);
  });
});

describe("PositionGrid with the new props off", () => {
  test("shows no Price used or Warnings column, badge or 'excludes'", () => {
    const { requestData, metadata } = gridShape("TAX_LOT");
    render(PositionGrid, {
      props: {
        positions: toPreviewRows(taxLotResponse(), "TAX_LOT"),
        requestData,
        metadata,
      },
    });
    const headers = Array.from(document.querySelectorAll("thead th")).map(
      (th) => th.textContent?.trim()
    );
    expect(headers).not.toContain("Price used");
    expect(headers).not.toContain("Warnings");
    expect(document.querySelector(".warning-badge")).toBeNull();
    expect(document.body.textContent).not.toContain("excludes");
    // The total row is the existing summary: every numeric MV, no P&L %.
    expect(totalRow()["P&L %"]).toBe("—");
  });
});
