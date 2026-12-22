// MDI-183: since 27 Nov 2026 FedInvest publishes no end-of-day price, so its
// stored rows carry only bid and ask. priceValueOf resolves them through
// ledger-models' Price wrapper instead of rejecting them, which had left
// /free/tips with no live price (6 Dec). US-413: it reads the market value
// (marketPriceDecimal, LM-632), so bid and ask beat a flat end-of-day 100.
import { describe, expect, test } from "vitest";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { toDecimalProto } from "$lib/decimal";
import { priceValueOf } from "$lib/server/closes";

function proto(sides: {
  price?: string;
  bid?: string;
  ask?: string;
}): PriceProto {
  const p = new PriceProto();
  if (sides.price) p.setPrice(toDecimalProto(sides.price));
  if (sides.bid) p.setBid(toDecimalProto(sides.bid));
  if (sides.ask) p.setAsk(toDecimalProto(sides.ask));
  return p;
}

describe("priceValueOf", () => {
  test("a flat end-of-day 100 with bid and ask reads as their midpoint", () => {
    // 912810UY2 on 17 Dec 2026: END OF DAY 100.000 against a bid of 100.19.
    expect(
      priceValueOf(proto({ price: "100.0", bid: "100.19", ask: "100.21" }))
    ).toBe("100.20");
  });

  test("a price with end-of-day and no bid or ask reads its price", () => {
    expect(priceValueOf(proto({ price: "91.9375" }))).toBe("91.9375");
  });

  test("bid and ask without a price read as their midpoint", () => {
    // 91282CPU9 on 4 Dec 2026: SELL 91.75 (bid), BUY 91.78125 (ask), no end-of-day.
    expect(priceValueOf(proto({ bid: "91.75", ask: "91.78125" }))).toBe(
      "91.765625"
    );
  });

  test("one side alone reads as that side", () => {
    // 912797WE3 on 4 Dec 2026: SELL 99.957667 only.
    expect(priceValueOf(proto({ bid: "99.957667" }))).toBe("99.957667");
  });

  test("a price with no price, bid or ask still throws the reader's error", () => {
    expect(() => priceValueOf(new PriceProto())).toThrow(
      "Price search returned a price with no value"
    );
  });
});
