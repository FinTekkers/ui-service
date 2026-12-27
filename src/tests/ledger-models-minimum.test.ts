/**
 * US-495: the minimum is raised to 1.1.159, the LM-712 release (first where
 * the Python ProtoSerializationUtil stamps an aware datetime with its true
 * moment and zone, whatever the host zone, so the /free/soma and
 * /free/soma-pnl Python samples can pass their New York end-of-day to the
 * public PositionService.search; 1.1.158 reads its wall clock as the host's
 * local time, checked by src/tests/free-samples-py-as-of.test.ts).
 * US-488 had raised it to 1.1.157, the LM-707 release (first with
 * endOfDay and fromInstant in node/wrappers/models/utils/localTimestamp,
 * which $lib/asOf and the /free TIPS and SOMA samples build every as-of
 * from a date with; 1.1.156 has no localTimestamp module, checked in its
 * tarball).
 * US-472 had raised it to 1.1.156, the LM-704 release (first with
 * Security.GetValuation and SecurityValuationRequestProto/ResponseProto,
 * which an option's /data/securities/<uuid> Valuation card calls,
 * src/lib/server/option-valuation.ts; 1.1.155 lacks them, checked in its
 * tarball).
 * US-473 needs 1.1.155, the LM-690 release (first with
 * buildExerciseChildren and premiumBasisAdjustment, which the
 * /data/transactions exercise and assignment forms build with,
 * src/lib/server/optionEvents.ts; position_effect and the OPTION_* types
 * are already in 1.1.154, checked in its tarball).
 * US-471 had raised it to 1.1.155, the release LS-332 is built
 * against (ledger-service's `[1.1.155,)`): LS-332 sends the expired-option
 * statuses the positions grid shows, and LS-327 the options the create form
 * makes and the search finds. The approved plan takes the highest release of
 * LM-685, LS-327 and LS-332. The UI's own new calls first ship earlier:
 * OptionDetailsProto, option_rules buildOsiSymbol / isOption and its field
 * paths in 1.1.147 (LM-685), ErrorCode.EXPIRED / MISSING_INPUT in 1.1.148
 * (checked in the tarballs).
 * US-475 had raised it to 1.1.152, the LM-699 release (first with
 * QueryTransactionRequestProto.order_by / TransactionOrderByProto and the
 * TransactionService orderBy argument, which the portfolio page's Recent
 * transactions send, src/lib/server/requests/portfolioDetail.ts; checked in
 * the 1.1.147–1.1.152 tarballs).
 * US-453 had raised it to 1.1.143, the LM-676 release (first with
 * MeasureProto.DIVIDEND_INCOME, FieldProto.SETTLEMENT_STATUS,
 * SettlementStatusProto, TransactionProto.dividend_id and
 * DividendProto.tax_splits, which the portfolios income card and the
 * security page's tax-split columns read, src/lib/server/requests/income.ts
 * and src/lib/server/corporate-actions.ts).
 * US-423 had raised it to 1.1.137, the LM-661 release (first where
 * PriceService.search takes limit, dateRange and horizon options, which the
 * /free/tips TypeScript sample sends to make the loader's Price.Search
 * requests).
 * US-428 had raised it to 1.1.135, the LM-654 release (first with
 * FieldProto.TRADE_NAME, which the campaign statement's Transaction/Search
 * and Position/Search filter on, src/lib/server/requests/campaign.ts).
 * US-422 needed no raise: its /free/btc-vs-spy, /free/tech-vs-sp500 and
 * /free/sigma-moves TypeScript samples call SecurityService.getPriceSeries
 * (LM-636), already in 1.1.127 (checked in its .d.ts).
 * US-424 and US-421 had raised it to 1.1.127, the LM-636 release
 * (first with the ValuationService wrapper and SecurityService(apiKey), which
 * the /free/corporate-bond/crwv-2030 TypeScript sample calls, and first where
 * SecurityMetricService takes an apiKey and its default gRPC fetcher sends
 * it as x-api-key, which the /free/etf samples construct their service
 * with).
 * US-417 had raised it to 1.1.126, the LM-634 release (first where
 * Security.getProductClass() returns the product class instead of throwing;
 * 1.1.124, LM-633, first read an equity's issue date from
 * EquityDetailsProto.first_trade_date). The securities grid and
 * /data/securities/<uuid> read both through securityDataOf.
 * US-413 had raised it to 1.1.123, the LM-632 release (first with
 * marketPriceDecimal in node/wrappers/models/price/Price, which the curve
 * pages and closes.ts priceValueOf read market prices through).
 * US-405 reads PositionProto.warnings, WarningProto.measure and
 * QueryPositionResponseProto.errors_or_warnings, and requests FieldProto.PRICE
 * and AS_OF; all are in 1.1.120 (checked in its .d.ts), so it needed no raise.
 * US-394: the minimum is raised to 1.1.120, the first release with both
 * ValuationResponseProto.psa_speed_used (LM-597, 1.1.115), which the MBS
 * calculator labels its model price with, and WEIGHTED_AVERAGE_LIFE in the
 * mbs arm's measuresForArm list (LM-595), which it sends for WAL.
 * US-396 had raised it to 1.1.105, the LM-592 release (first with
 * Security.GetPriceSeries and PriceSeriesRequestProto/ResponseProto, which
 * the /free/btc-vs-spy, /free/tech-vs-sp500 and /free/sigma-moves loaders
 * read through $lib/server/price-series).
 * US-393 had raised it to 1.1.102, the LM-587 release (first with
 * QueryPositionRequestProto.lookthrough and PositionProto.lookthrough, which
 * the /data/positions "Look through ETFs" toggle sends and reads).
 * US-392 had raised it to 1.1.98, the LM-585 release (first with
 * MeasureProto.REALIZED_PROFIT_LOSS, which the /preview/positions-pnl fixtures
 * build). Main fix (5 Dec) had raised it to 1.1.77, the release with LM-531
 * (PriceProto field 10 renamed back from mid to price; this code calls
 * getPrice/setPrice). US-355 had raised it to the LM-508 release
 * (1.1.64, first with PriceProto.mid, which replaces PriceProto.price on the
 * same wire field), and no further. US-336 had raised it to the LM-491 release
 * (1.1.55, first with SecurityMetricTypeProto.EXPENSE_RATIO). US-334 had raised it to the LM-485
 * release (1.1.53, first with SecurityMetricService). US-307 had raised it to the LM-433 release (1.1.31, first with
 * MeasureProto.INFLATION_COMPENSATION, which /free/soma requests). US-303 had raised it to the LM-427
 * release (1.1.27, ProductInputs.measuresForArm). The lockfile resolves a
 * release at or above that minimum: the checks' install step refreshes
 * ledger-models to
 * the newest version in range, so no exact version is held (never a pin).
 */
import fs from "fs";
import path from "path";
import { describe, expect, test } from "vitest";

const MINIMUM = "1.1.159";

const readJson = (file: string) =>
  JSON.parse(fs.readFileSync(path.resolve(file), "utf-8"));

/** Compares dotted numeric versions, e.g. "1.1.32" vs "1.1.31". */
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

describe("ledger-models minimum is the LM-712 release", () => {
  test("the spec is a minimum only: >=, no upper bound, no exact version", () => {
    const spec: string =
      readJson("package.json").dependencies["@fintekkers/ledger-models"];
    expect(spec.startsWith(">=")).toBe(true);
    expect(spec).not.toContain("<");
    expect(spec).not.toMatch(/^\d/);
  });

  test(`package.json declares exactly ">=${MINIMUM}"`, () => {
    expect(
      readJson("package.json").dependencies["@fintekkers/ledger-models"]
    ).toBe(`>=${MINIMUM}`);
  });

  test(`package-lock.json declares ">=${MINIMUM}" and resolves a release at or above it`, () => {
    const lock = readJson("package-lock.json");
    expect(lock.packages[""].dependencies["@fintekkers/ledger-models"]).toBe(
      `>=${MINIMUM}`
    );
    const resolved: string =
      lock.packages["node_modules/@fintekkers/ledger-models"].version;
    expect(resolved).toMatch(/^\d+\.\d+\.\d+$/);
    expect(compareVersions(resolved, MINIMUM)).toBeGreaterThanOrEqual(0);
  });
});
