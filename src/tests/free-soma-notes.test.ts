/**
 * US-500: What the Fed's notes pay's maths (src/lib/server/soma-notes.ts).
 * From fixed trades, built as proto Positions and read through
 * somaNotesRowOf, the average is weighted by face, counts TREASURY_NOTE
 * only, and leaves out a note maturing on or before the week. The
 * months-in-a-row count and the peak and now faces match hand-worked
 * values. Guardrail 1: a point with no source data is never drawn or
 * carried forward.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { somaNotesSpec } from "$lib/free/charts";
import { SOMA_NOTES_LINE_NAMES } from "$lib/free/soma";
import {
  somaNotesView,
  somaNotesWeeks,
  type SomaNotesWeeks,
} from "$lib/server/soma-notes";
import type { SomaNoteTrade } from "./fixtures/soma-notes-data";
import { somaNotesRowsOf } from "./helpers/somaNotes";

const note = (
  tradeDate: string | null,
  cusip: string | null,
  maturityDate: string | null,
  couponPct: string | null,
  directedQuantity: string | null,
  productType = "TREASURY_NOTE"
): SomaNoteTrade => ({
  tradeDate,
  productType,
  cusip,
  maturityDate,
  couponPct,
  directedQuantity,
});

function weeksOf(trades: SomaNoteTrade[], upTo: string): SomaNotesWeeks {
  const weeks = somaNotesWeeks(somaNotesRowsOf(trades), upTo);
  if (!weeks) throw new Error("expected weeks");
  return weeks;
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("somaNotesWeeks", () => {
  test("metric 1: the average is weighted by face; a bond and a bill are ignored; a note maturing on the week is out and one maturing the next day is in", () => {
    const weeks = weeksOf(
      [
        note("2019-01-02", "A", "2030-01-15", "1.00", "100"),
        note("2019-01-02", "B", "2030-01-15", "3.00", "300"),
        note("2019-01-02", "C", "2030-01-15", "9.00", "10000", "TREASURY_BOND"),
        note("2019-01-02", "D", "2019-06-01", null, "5000", "TBILL"),
        // Matures on the January point: out there, in before.
        note("2019-01-02", "E", "2019-01-30", "9.00", "1000"),
        // Matures the day after: in at the January point.
        note("2019-01-02", "F", "2019-01-31", "2.00", "200"),
        // Zero par: skipped, whatever it lacks.
        note("2019-01-02", "Z", null, null, "0"),
      ],
      "2019-03-06"
    );
    expect(weeks.badFrom).toBeNull();
    // (100×1 + 300×3 + 1000×9 + 200×2) ÷ 1600 = 6.50.
    expect(weeks.weeks[0]).toEqual({
      week: "2019-01-02",
      avgCouponPct: 6.5,
      face: "1600",
    });
    // E is out from its maturity week; C, D and Z never count:
    // (100×1 + 300×3 + 200×2) ÷ 600 = 2.3333…
    const jan = weeks.weeks.find((w) => w.week === "2019-01-30");
    expect(jan?.face).toBe("600");
    expect(jan?.avgCouponPct).toBeCloseTo(2.333333, 5);
    // F drops out the week after it matures.
    const feb = weeks.weeks.find((w) => w.week === "2019-02-06");
    expect(feb).toEqual({ week: "2019-02-06", avgCouponPct: 2.5, face: "400" });
  });

  test.each([
    ["no coupon", note("2019-06-04", "X", "2030-01-15", null, "50")],
    ["no maturity", note("2019-06-04", "X", null, "2.00", "50")],
    ["no quantity", note("2019-06-04", "X", "2030-01-15", "2.00", null)],
    ["no CUSIP", note("2019-06-04", null, "2030-01-15", "2.00", "50")],
  ])(
    "guardrail 1: a note row with %s leaves out the weeks from its trade date on",
    (_, bad) => {
      const weeks = weeksOf(
        [note("2019-01-02", "A", "2030-01-15", "2.00", "100"), bad],
        "2019-07-03"
      );
      expect(weeks.badFrom).toBe("2019-06-04");
      expect(weeks.weeks[weeks.weeks.length - 1].week).toBe("2019-05-29");
    }
  );

  test("guardrail 1: a note row with no trade date leaves out every week", () => {
    expect(
      somaNotesWeeks(
        somaNotesRowsOf([
          note("2019-01-02", "A", "2030-01-15", "2.00", "100"),
          note(null, "X", "2030-01-15", "2.00", "50"),
        ]),
        "2019-07-03"
      )
    ).toBeNull();
  });
});

describe("somaNotesView", () => {
  // N1..N4 bought January to April 2019; each point hand-worked below.
  const BUYS = [
    note("2019-01-02", "N1", "2030-01-15", "1.00", "100"),
    note("2019-02-05", "N2", "2030-01-15", "3.00", "100"),
    note("2019-03-05", "N3", "2030-01-15", "2.00", "100"),
    note("2019-04-02", "N4", "2030-01-15", "4.00", "300"),
  ];
  const SELLS = [
    note("2019-05-08", "N3", "2030-01-15", "2.00", "-100"),
    note("2019-05-08", "N4", "2030-01-15", "4.00", "-300"),
  ];

  test("metric 1: rise, rise, flat, rise gives 1; the peak month comes from the data", () => {
    const view = somaNotesView(
      weeksOf(BUYS, "2019-04-03"),
      "2019-04-03",
      [],
      []
    );
    expect(view?.fed).toEqual([
      // 100×1 ÷ 100.
      { date: "2019-01-30", pct: 1, face: "100" },
      // (100×1 + 100×3) ÷ 200.
      { date: "2019-02-27", pct: 2, face: "200" },
      // (100×1 + 100×3 + 100×2) ÷ 300: flat.
      { date: "2019-03-27", pct: 2, face: "300" },
      // (600 + 300×4) ÷ 600.
      { date: "2019-04-03", pct: 3, face: "600" },
    ]);
    expect(view?.risingMonths).toBe(1);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 1 });
    expect(view?.peak).toEqual({ month: "April 2019", face: "600" });
    expect(view?.peakIsNow).toBe(true);
    expect(view?.faceNow).toBe("600");
    expect(view?.missing).toEqual([]);
  });

  test("metric 1: after sales the peak stays in April and now is below it", () => {
    const view = somaNotesView(
      weeksOf([...BUYS, ...SELLS], "2019-06-05"),
      "2019-06-05",
      [],
      []
    );
    expect(view?.fed).toEqual([
      { date: "2019-01-30", pct: 1, face: "100" },
      { date: "2019-02-27", pct: 2, face: "200" },
      { date: "2019-03-27", pct: 2, face: "300" },
      { date: "2019-04-24", pct: 3, face: "600" },
      // N3 and N4 sold May 8: (100×1 + 100×3) ÷ 200.
      { date: "2019-05-29", pct: 2, face: "200" },
      { date: "2019-06-05", pct: 2, face: "200" },
    ]);
    expect(view?.risingMonths).toBe(0);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 1 });
    expect(view?.peak).toEqual({ month: "April 2019", face: "600" });
    expect(view?.peakIsNow).toBe(false);
    expect(view?.faceNow).toBe("200");
  });

  test("guardrail 1: a bad row after the page's week leaves its view intact; on or before it there is no view", () => {
    const weeks = weeksOf(
      [
        note("2019-01-02", "A", "2030-01-15", "2.00", "100"),
        note("2019-06-04", "X", "2030-01-15", null, "50"),
      ],
      "2019-07-03"
    );
    expect(
      somaNotesView(weeks, "2019-05-01", [], [])?.fed.map((p) => p.date)
    ).toEqual([
      "2019-01-30",
      "2019-02-27",
      "2019-03-27",
      "2019-04-24",
      "2019-05-01",
    ]);
    expect(somaNotesView(weeks, "2019-06-05", [], [])).toBeNull();
  });

  test("a tie for the lowest point goes to the earliest date", () => {
    const weeks: SomaNotesWeeks = {
      badFrom: null,
      weeks: [
        { week: "2019-01-30", avgCouponPct: 2, face: "100" },
        { week: "2019-02-27", avgCouponPct: 1.5, face: "100" },
        { week: "2019-03-27", avgCouponPct: 1.5, face: "100" },
      ],
    };
    expect(somaNotesView(weeks, "2019-04-03", [], [])?.low).toEqual({
      date: "2019-02-27",
      pct: 1.5,
    });
  });

  test("metric 1: 1.4300 then 1.4285 marks the second month", () => {
    const weeks: SomaNotesWeeks = {
      badFrom: null,
      weeks: [
        { week: "2019-01-30", avgCouponPct: 1.43, face: "100" },
        { week: "2019-02-27", avgCouponPct: 1.4285, face: "100" },
      ],
    };
    const view = somaNotesView(weeks, "2019-02-27", [], []);
    expect(view?.fed).toEqual([
      { date: "2019-01-30", pct: 1.43, face: "100" },
      { date: "2019-02-27", pct: 1.43, face: "100" },
    ]);
    expect(view?.low).toEqual({ date: "2019-02-27", pct: 1.43 });
    expect(view?.risingMonths).toBe(0);
  });

  test("metric 1: 2.7417 then 2.7440 counts as a rise", () => {
    const weeks: SomaNotesWeeks = {
      badFrom: null,
      weeks: [
        { week: "2019-01-30", avgCouponPct: 2.7417, face: "100" },
        { week: "2019-02-27", avgCouponPct: 2.744, face: "100" },
      ],
    };
    const view = somaNotesView(weeks, "2019-02-27", [], []);
    expect(view?.fed.map((p) => p.pct)).toEqual([2.74, 2.74]);
    expect(view?.low).toEqual({ date: "2019-01-30", pct: 2.74 });
    expect(view?.risingMonths).toBe(1);
  });

  test("guardrail 1: a holiday Wednesday gives no EFFR point, and the lines never bridge a gap", () => {
    const view = somaNotesView(
      weeksOf(
        [note("2019-01-02", "A", "2030-01-15", "2.00", "100")],
        "2025-01-08"
      ),
      "2025-01-08",
      [
        { date: "2024-12-24", pct: 4.5 },
        // No row on Wednesday 2024-12-25: Christmas.
        { date: "2024-12-26", pct: 4.5 },
        { date: "2025-01-08", pct: 4.5 },
      ],
      []
    );
    expect(view?.fed.map((p) => p.date)).toContain("2024-12-25");
    expect(view?.effr.map((p) => p.date)).toEqual(["2025-01-08"]);
    if (!view) throw new Error("expected a view");
    const spec = somaNotesSpec(view);
    for (const trace of spec.data) {
      expect(trace.connectgaps).toBe(false);
    }
    const effr = spec.data.find(
      (t) => t.name === SOMA_NOTES_LINE_NAMES.effr
    ) as { x: string[] };
    expect(effr.x).not.toContain("2024-12-25");
  });

  test("guardrail 1: the Fiscal line ends at its last record_date, and its end label shows that value and date", () => {
    const view = somaNotesView(
      weeksOf(
        [note("2019-01-02", "A", "2030-01-15", "2.00", "100")],
        "2026-12-23"
      ),
      "2026-12-23",
      [],
      [
        { date: "2018-12-31", pct: 2.4 },
        { date: "2026-10-31", pct: 3.42 },
        { date: "2026-11-30", pct: 3.45 },
        { date: "2026-12-31", pct: 3.5 },
      ]
    );
    expect(view?.fiscal).toEqual([
      { date: "2026-10-31", pct: 3.42 },
      { date: "2026-11-30", pct: 3.45 },
    ]);
    if (!view) throw new Error("expected a view");
    const spec = somaNotesSpec(view);
    const label = (
      spec.layout.annotations as {
        xref?: string;
        x: number;
        xshift?: number;
        text: string;
      }[]
    ).find((a) => a.text.endsWith(SOMA_NOTES_LINE_NAMES.fiscal));
    // In the right margin, off the date axis: the axis ends at the last
    // point.
    expect(label?.xref).toBe("paper");
    expect(label?.x).toBe(1);
    expect(label?.xshift).toBe(6);
    expect(label?.text).toContain("3.45%");
  });
});
