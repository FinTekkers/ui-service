/**
 * ledger-models 1.1.112 (LM-590): an MBS ProductInput needs a pool history,
 * a prepayment assumption and MbsTerms, passed as forSecurity's `mbs`
 * argument. ui-service has no pool-history feed, so the calculators build a
 * minimal valid set from the looked-up security's MbsExtension:
 *
 *   - history: one month, the as-of month, at the extension's current_factor
 *     (1 when unset);
 *   - prepayment: PSA at the extension's psa_speed (100 when unset), source
 *     USER;
 *   - terms: the extension's pass_through_rate (else the coupon rate), its
 *     program (UMBS when unset) and that program's payment delay.
 */
import {
  PoolMonthProto,
  PrepaymentAssumptionProto,
  PrepaymentConventionProto,
  PrepaymentSourceProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js";
import { MbsProgramProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/mbs_program_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import type { MbsInputs } from "@fintekkers/ledger-models/node/wrappers/models/security/product_inputs.d";
import { toDecimalProto } from "$lib/decimal";

/** Days after the accrual month end each program pays (24 for UMBS 30-year). */
const PAYMENT_DELAY_DAYS: Record<number, number> = {
  [MbsProgramProto.UMBS]: 24,
  [MbsProgramProto.FNMA]: 24,
  [MbsProgramProto.FHLMC_GOLD]: 14,
  [MbsProgramProto.GNMA_I]: 14,
  [MbsProgramProto.GNMA_II]: 19,
};

/** forSecurity's `mbs` argument for `security`, as of `asOf` (UTC month). */
export function mbsInputsFor(security: SecurityProto, asOf: Date): MbsInputs {
  const ext = security.getMbsExtension();
  const program =
    ext && ext.getProgram() !== MbsProgramProto.UNKNOWN_MBS_PROGRAM
      ? ext.getProgram()
      : MbsProgramProto.UMBS;
  const month = new LocalDateProto()
    .setYear(asOf.getUTCFullYear())
    .setMonth(asOf.getUTCMonth() + 1)
    .setDay(1);
  return {
    history: [
      new PoolMonthProto()
        .setMonth(month)
        .setFactor(ext?.getCurrentFactor() ?? toDecimalProto("1")),
    ],
    prepayment: new PrepaymentAssumptionProto()
      .setConvention(PrepaymentConventionProto.PSA)
      .setSpeed(ext?.getPsaSpeed() ?? toDecimalProto("100"))
      .setSource(PrepaymentSourceProto.USER),
    terms: {
      passThroughRate:
        ext?.getPassThroughRate() ?? security.getBondDetails()?.getCouponRate(),
      paymentDelayDays: PAYMENT_DELAY_DAYS[program],
      program,
    },
  };
}
