/**
 * LM-590: mbsInputsFor reads the looked-up security's MbsExtension, and
 * falls back to a minimal valid set (factor 1, PSA 100, UMBS, the coupon
 * rate as pass-through, 24 days' delay) for what it leaves unset. The
 * fallback set is covered through the calculators in
 * pricer-arm-from-security.test.ts.
 */
import { describe, expect, test } from "vitest";
import { MbsExtensionProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { MbsProgramProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/mbs_program_pb.js";
import { checkProductInput, forSecurity } from "$lib/productInputs";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { mbsInputsFor } from "$lib/mbsInputs";
import { lookedUp } from "./fixtures/pricer-securities";

const AS_OF = new Date("2026-10-28T15:00:00Z");

function withExtension(program: number) {
  return lookedUp("MBS").setMbsExtension(
    new MbsExtensionProto()
      .setCurrentFactor(toDecimalProto("0.8125"))
      .setPsaSpeed(toDecimalProto("175"))
      .setPassThroughRate(toDecimalProto("5"))
      .setProgram(program)
  );
}

describe("mbsInputsFor", () => {
  test("reads factor, PSA speed, pass-through and program from the MbsExtension", () => {
    const mbs = mbsInputsFor(withExtension(MbsProgramProto.GNMA_II), AS_OF);

    const month = mbs.history[0].getMonth();
    expect([month?.getYear(), month?.getMonth(), month?.getDay()]).toEqual([
      2026, 10, 1,
    ]);
    expect(fromDecimalProto(mbs.history[0].getFactor())).toBe("0.8125");
    expect(fromDecimalProto(mbs.prepayment?.getSpeed())).toBe("175");
    expect(fromDecimalProto(mbs.terms.passThroughRate)).toBe("5");
    expect(mbs.terms.program).toBe(MbsProgramProto.GNMA_II);
    expect(mbs.terms.paymentDelayDays).toBe(19);
  });

  test.each([
    [MbsProgramProto.UNKNOWN_MBS_PROGRAM, MbsProgramProto.UMBS, 24],
    [MbsProgramProto.FNMA, MbsProgramProto.FNMA, 24],
    [MbsProgramProto.FHLMC_GOLD, MbsProgramProto.FHLMC_GOLD, 14],
    [MbsProgramProto.GNMA_I, MbsProgramProto.GNMA_I, 14],
  ])("program %s is sent as %s with %s days' delay", (set, sent, delay) => {
    const mbs = mbsInputsFor(withExtension(set), AS_OF);
    expect(mbs.terms.program).toBe(sent);
    expect(mbs.terms.paymentDelayDays).toBe(delay);
  });

  test("the built inputs pass ledger-models' MBS checks", () => {
    const security = withExtension(MbsProgramProto.UMBS);
    const input = forSecurity(
      security,
      new PriceProto().setPrice(toDecimalProto("99.5")),
      {},
      mbsInputsFor(security, AS_OF)
    );
    expect(() => checkProductInput(input)).not.toThrow();
  });
});
