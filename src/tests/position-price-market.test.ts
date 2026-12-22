// US-413: /data/positions shows the price a position used through
// ledger-models' marketPriceDecimal (LM-632), which src/lib/positions.ts
// passes to formatPrice. A bid/ask-only price reads as the mid, not blank.
import { describe, expect, test } from "vitest";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { PriceSourceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb.js";
import { marketPriceDecimal } from "@fintekkers/ledger-models/node/wrappers/models/price/Price";
import { toDecimalProto } from "$lib/decimal";
import { formatPrice } from "$lib/positionPrice";

function proto(sides: {
  price?: string;
  bid?: string;
  ask?: string;
}): PriceProto {
  const p = new PriceProto()
    .setAsOf(
      new LocalTimestampProto()
        .setTimestamp(
          new Timestamp().setSeconds(Date.parse("2026-12-18T22:30:00Z") / 1000)
        )
        .setTimeZone("America/New_York")
    )
    .setPriceSource(PriceSourceProto.MARKET);
  if (sides.price) p.setPrice(toDecimalProto(sides.price));
  if (sides.bid) p.setBid(toDecimalProto(sides.bid));
  if (sides.ask) p.setAsk(toDecimalProto(sides.ask));
  return p;
}

describe("formatPrice with marketPriceDecimal", () => {
  test("a bid/ask-only price shows the mid", () => {
    expect(
      formatPrice(
        proto({ bid: "100.0", ask: "100.015625" }),
        marketPriceDecimal
      )
    ).toBe("100.0078125 · 2026-12-18 · MARKET");
  });

  test("a flat end-of-day 100 with bid and ask shows the mid", () => {
    expect(
      formatPrice(
        proto({ price: "100.0", bid: "100.19", ask: "100.21" }),
        marketPriceDecimal
      )
    ).toBe("100.20 · 2026-12-18 · MARKET");
  });

  test("a price with none of price, bid or ask shows nothing", () => {
    expect(formatPrice(proto({}), marketPriceDecimal)).toBeNull();
  });
});
