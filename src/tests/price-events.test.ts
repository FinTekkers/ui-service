/**
 * US-460: the events on /data/prices' chart, from stored corporate actions
 * and from RunCashflowSchedule rows ($lib/priceEvents). Pure: no call
 * leaves the process, and "today" is fixed in every coupon test.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { describe, expect, test } from "vitest";
import type { CorporateActions } from "$lib/securityExtras";
import type { CashflowRow } from "$lib/valuation";
import {
  corporateActionEvents,
  couponAmountText,
  couponEvents,
  dividendAmountText,
  eventDateText,
  splitRatioText,
} from "$lib/priceEvents";

/** RunCashflowSchedule's rows for 91282CMM0, captured live 22 Dec 2026
 * (US-419): 17 coupons of 23.125 per 1,000 face, then the principal. */
const LIVE = JSON.parse(
  readFileSync(
    resolve(__dirname, "fixtures/cashflows-91282CMM0-live.json"),
    "utf8"
  )
) as {
  cashflows: { date: string; fvAmount?: string; couponRate?: string }[];
};
const LIVE_ROWS: CashflowRow[] = LIVE.cashflows.map((cf) => ({
  date: cf.date,
  coupon: cf.couponRate !== undefined,
  ...(cf.fvAmount ? { fvAmount: cf.fvAmount } : {}),
  ...(cf.couponRate ? { couponRate: cf.couponRate } : {}),
}));

/** AAPL as SearchCorporateActions returns it (newest first): quarterly
 * dividends, one stored with no amount, and the 2020 4-for-1 split. */
const AAPL: CorporateActions = {
  dividends: [
    {
      uuid: null,
      exDate: "2026-11-10",
      amount: "0.260000",
      currency: null,
      taxSplits: [],
    },
    {
      uuid: null,
      exDate: "2026-08-11",
      amount: "0.26",
      currency: null,
      taxSplits: [],
    },
    {
      uuid: null,
      exDate: "2026-02-09",
      amount: null,
      currency: null,
      taxSplits: [],
    },
    {
      uuid: null,
      exDate: "2020-08-07",
      amount: "0.82",
      currency: null,
      taxSplits: [],
    },
    { uuid: null, exDate: null, amount: "0.5", currency: null, taxSplits: [] },
  ],
  splits: [{ exDate: "2020-08-31", from: "1.000000", to: "4.000000" }],
  sharesHeld: null,
};
const AAPL_RANGE = { from: "2020-08-03", to: "2026-12-21" };

const TODAY = "2026-12-23";

describe("metric 1: a stock's dividends and splits", () => {
  test("become D and S events, newest first, with date and amount or ratio", () => {
    const events = corporateActionEvents(AAPL, "as-traded", AAPL_RANGE);

    expect(
      events.map((e) => [e.kind, e.date, e.dateText, e.amountText])
    ).toEqual([
      ["D", "2026-11-10", "10 Nov 2026", "$0.26 per share"],
      ["D", "2026-08-11", "11 Aug 2026", "$0.26 per share"],
      ["D", "2026-02-09", "9 Feb 2026", "—"],
      ["S", "2020-08-31", "31 Aug 2020", "4-for-1"],
      ["D", "2020-08-07", "7 Aug 2020", "$0.82 per share"],
    ]);
    expect(events[0].hover).toBe("Dividend<br>10 Nov 2026<br>$0.26 per share");
    expect(events[3].hover).toBe("Split<br>31 Aug 2020<br>4-for-1");
  });

  test("a missing amount shows —, never 0; a stored 0 shows $0", () => {
    expect(dividendAmountText(null)).toBe("—");
    expect(dividendAmountText("")).toBe("—");
    expect(dividendAmountText("0")).toBe("$0 per share");
    expect(splitRatioText(null, "4")).toBe("—");
    expect(splitRatioText("1", null)).toBe("—");
    expect(splitRatioText("2.000000", "3.000000")).toBe("3-for-2");
    const missing = corporateActionEvents(AAPL, null, AAPL_RANGE).find(
      (e) => e.date === "2026-02-09"
    )!;
    expect(missing.amountText).toBe("—");
    expect(missing.hover).not.toMatch(/\$|\b0\b/);
  });

  test("only ex-dates in the chart's range, both ends included", () => {
    const events = corporateActionEvents(AAPL, null, {
      from: "2020-08-31",
      to: "2026-11-10",
    });
    expect(events.map((e) => e.date)).toEqual([
      "2026-11-10",
      "2026-08-11",
      "2026-02-09",
      "2020-08-31",
    ]);
  });
});

describe("guardrail 2: the split-adjusted view keeps the stored amount", () => {
  test("a dividend before a split says it is as stored and names the split", () => {
    const events = corporateActionEvents(AAPL, "split-adjusted", AAPL_RANGE);
    const before = events.find((e) => e.date === "2020-08-07")!;
    expect(before.amountText).toBe("$0.82 per share");
    expect(before.hover).toBe(
      "Dividend<br>7 Aug 2020<br>$0.82 per share<br>" +
        "As stored.<br>A 4-for-1 split followed on 31 Aug 2020."
    );
    // No later split: no note. As traded: no note.
    const after = events.find((e) => e.date === "2026-11-10")!;
    expect(after.hover).toBe("Dividend<br>10 Nov 2026<br>$0.26 per share");
    const asTraded = corporateActionEvents(AAPL, "as-traded", AAPL_RANGE);
    expect(asTraded.find((e) => e.date === "2020-08-07")!.hover).not.toContain(
      "As stored"
    );
  });
});

describe("metric 2: a fixed-coupon bond's coupons", () => {
  const RANGE = { from: "2027-02-15", to: "2028-08-14" };

  test("one C per coupon date in range at its amount per $100, and the next coupon", () => {
    const { events, nextCoupon } = couponEvents(LIVE_ROWS, {
      arm: "bond",
      face: "1000",
      range: RANGE,
      today: TODAY,
    });
    expect(events.map((e) => [e.kind, e.dateText, e.amountText])).toEqual([
      ["C", "15 Feb 2028", "$2.3125 per $100"],
      ["C", "15 Aug 2027", "$2.3125 per $100"],
      ["C", "15 Feb 2027", "$2.3125 per $100"],
    ]);
    expect(events[0].hover).toBe("Coupon<br>15 Feb 2028<br>$2.3125 per $100");
    expect(nextCoupon).toBe("Next coupon: 15 Feb 2027, $2.3125 per $100");
  });

  test("range edges: before from none, on from one, after to none but still the next coupon", () => {
    const after = couponEvents(LIVE_ROWS, {
      arm: "bond",
      face: "1000",
      range: { from: "2027-02-16", to: "2027-08-15" },
      today: TODAY,
    });
    expect(after.events.map((e) => e.date)).toEqual(["2027-08-15"]);
    expect(after.nextCoupon).toBe("Next coupon: 15 Feb 2027, $2.3125 per $100");

    const before = couponEvents(LIVE_ROWS, {
      arm: "bond",
      face: "1000",
      range: { from: "2025-03-03", to: "2026-12-21" },
      today: TODAY,
    });
    expect(before.events).toEqual([]);
    expect(before.nextCoupon).toBe(
      "Next coupon: 15 Feb 2027, $2.3125 per $100"
    );
  });

  test("the principal row is not a coupon", () => {
    const { events } = couponEvents(LIVE_ROWS, {
      arm: "bond",
      face: "1000",
      range: { from: "2035-02-15", to: "2035-02-15" },
      today: TODAY,
    });
    expect(events).toHaveLength(1);
    expect(events[0].amountText).toBe("$2.3125 per $100");
  });

  test("the amount per $100 is only a change of units; no amount or face is —", () => {
    expect(couponAmountText("23.125000", "1000")).toBe("$2.3125 per $100");
    expect(couponAmountText("21.875", "1000.000")).toBe("$2.1875 per $100");
    expect(couponAmountText(undefined, "1000")).toBe("—");
    expect(couponAmountText("23.125", null)).toBe("—");
    expect(couponAmountText("23.125", "0")).toBe("—");
  });

  test("a matured bond has no next coupon", () => {
    expect(
      couponEvents(LIVE_ROWS, {
        arm: "bond",
        face: "1000",
        range: { from: "2027-01-01", to: "2035-12-31" },
        today: "2035-03-01",
      }).nextCoupon
    ).toBeNull();
  });
});

describe("metric 2, guardrail 1: TIPS and FRN show past dates with no amount", () => {
  const ROWS: CashflowRow[] = [
    { date: "2025-07-15", coupon: true, fvAmount: "6.25", couponRate: "1.25" },
    { date: "2026-01-15", coupon: true, fvAmount: "6.31", couponRate: "1.25" },
    { date: "2026-07-15", coupon: true, fvAmount: "6.40", couponRate: "1.25" },
    { date: "2026-12-23", coupon: true, fvAmount: "6.45", couponRate: "1.25" },
    { date: "2027-01-15", coupon: true, fvAmount: "6.48", couponRate: "1.25" },
    { date: "2030-01-15", coupon: false, fvAmount: "1103.2" },
  ];

  test.each(["tips", "frn"])(
    "%s: dates on or before today in range, — for the amount, no next-coupon line",
    (arm) => {
      const { events, nextCoupon } = couponEvents(ROWS, {
        arm,
        face: "1000",
        range: { from: "2025-03-03", to: "2026-12-23" },
        today: TODAY,
      });
      expect(events.map((e) => [e.kind, e.date, e.amountText])).toEqual([
        ["C", "2026-12-23", "—"],
        ["C", "2026-07-15", "—"],
        ["C", "2026-01-15", "—"],
        ["C", "2025-07-15", "—"],
      ]);
      // Nothing worked out from the service's projected amounts.
      for (const e of events) expect(e.hover).not.toContain("$");
      expect(nextCoupon).toBeNull();
    }
  );

  test("a bill or STRIPS (principal only) gives no C and no next coupon", () => {
    const principalOnly: CashflowRow[] = [
      { date: "2027-03-25", coupon: false, fvAmount: "1000" },
    ];
    expect(
      couponEvents(principalOnly, {
        arm: "bond",
        face: "1000",
        range: { from: "2026-01-01", to: "2027-12-31" },
        today: TODAY,
      })
    ).toEqual({ events: [], nextCoupon: null });
  });

  test("an arm with no coupon rule (mbs) gives none", () => {
    expect(
      couponEvents(ROWS, {
        arm: "mbs",
        face: "1000",
        range: { from: "2025-01-01", to: "2030-12-31" },
        today: TODAY,
      })
    ).toEqual({ events: [], nextCoupon: null });
  });
});

test("dates read d MMM yyyy", () => {
  expect(eventDateText("2027-02-15")).toBe("15 Feb 2027");
  expect(eventDateText("2026-12-01")).toBe("1 Dec 2026");
});
