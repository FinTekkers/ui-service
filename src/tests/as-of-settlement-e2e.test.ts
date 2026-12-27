/**
 * US-488 (owner ruling 1): valuation-service reads the date in the
 * request's zone (VS-271), so the new as-of, the end of the picked date in
 * New York, keeps settlement on the picked date. Proved through the broker,
 * read-only (valuation-service is stateless; the security and price reads
 * are searches), on tenant `test`:
 *
 * - TIPS: 912810RL4 settling 2026-12-24, $1,000 face, through
 *   RunTipsMeasures (the TIPS Pricer's and /free/tips's path). Its figures equal a reference request
 *   at noon New York on 24 Dec, and differ from one on 25 Dec: the check
 *   can tell the two days apart. The old 00:00Z request is logged too.
 * - Curve: the Treasury curve's par yields from RunCurve for one priced
 *   date, through runCurveParYieldsByTenor (/data/treasury_curve's path),
 *   against the same two references and the old 23:59:59.999Z request.
 *
 * Run against the host broker, e.g.
 *   BROKER_HOST=127.0.0.1:8085 FT_E2E_API_KEY=… npx vitest run \
 *     --config vitest.integration.config.js src/tests/as-of-settlement-e2e.test.ts
 * Skips without FT_E2E_API_KEY; a skip is not a pass.
 */
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { DateTime } from "luxon";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { MeasureMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { InflationIndexInput } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js";
import {
  CurveInputProto,
  CurveRequestProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/curve_request_pb.js";
import type { CurveResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/curve_response_pb.js";
import { ValuationClient } from "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js";
import { forSecurity } from "@fintekkers/ledger-models/node/wrappers/models/security/product_inputs";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { fromInstant } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { BUSINESS_ZONE } from "$lib/asOf";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { getServiceConnection } from "$lib/grpc-auth";
import { runCurveParYieldsByTenor } from "$lib/runCurve";
import { FetchSecurityProtoByCusip } from "$lib/security";
import {
  findLatestBuildableDate,
  type CurveConstituent,
} from "$lib/treasuryCurveData";
import { RunTipsMeasures, runValuationCore } from "$lib/valuation";

const { MeasureProto } = measure_pkg;

const API_KEY = process.env.FT_E2E_API_KEY;
const CUSIP = "912810RL4";
const SETTLEMENT = "2026-12-24";
const PRICE = "66.765";
const REFERENCE_CPI = "334.6032";
/** A position of $1,000 face: the measures are of DIRECTED_QUANTITY. */
const FACE = "1000";
const MEASURES = [
  MeasureProto.ACCRUED_INTEREST,
  MeasureProto.YIELD_TO_MATURITY,
];

/** Noon on `date` in New York, labelled New York: unambiguously that day. */
function noonInNewYork(date: string): ZonedDateTime {
  const noon = DateTime.fromISO(`${date}T12:00`, { zone: BUSINESS_ZONE });
  return new ZonedDateTime(fromInstant(noon, BUSINESS_ZONE));
}

function nextDay(date: string): string {
  return DateTime.fromISO(date, { zone: "utc" })
    .plus({ days: 1 })
    .toISODate() as string;
}

let savedTenant: string | undefined;

describe.skipIf(!API_KEY)("US-488: settlement stays on the picked date", () => {
  const apiKey = API_KEY as string;

  beforeAll(() => {
    savedTenant = process.env.FINTEKKERS_TENANT;
    process.env.FINTEKKERS_TENANT = "test";
  });
  afterAll(() => {
    if (savedTenant === undefined) delete process.env.FINTEKKERS_TENANT;
    else process.env.FINTEKKERS_TENANT = savedTenant;
  });

  test(`TIPS ${CUSIP} settling ${SETTLEMENT}`, async () => {
    const security = await FetchSecurityProtoByCusip(CUSIP, apiKey);
    const run = await RunTipsMeasures(
      {
        mode: "cusip",
        cusip: CUSIP,
        price: PRICE,
        currentCpi: REFERENCE_CPI,
        settlementDate: SETTLEMENT,
      },
      MEASURES,
      apiKey,
      { security, directedQuantity: FACE }
    );
    if ("error" in run) throw new Error(run.error);
    const sent = MEASURES.map((m) => run.values.get(m));

    const reference = async (asOf: ZonedDateTime) => {
      const input = forSecurity(
        security,
        new PriceProto().setPrice(toDecimalProto(PRICE)),
        {
          cpi: new InflationIndexInput().setReferenceCpi(
            toDecimalProto(REFERENCE_CPI)
          ),
        }
      );
      const position = stampOwn(new PositionProto()).setMeasuresList([
        new MeasureMapEntry()
          .setMeasure(MeasureProto.DIRECTED_QUANTITY)
          .setMeasureDecimalValue(toDecimalProto(FACE)),
      ]);
      const response = await runValuationCore(
        input,
        MEASURES,
        apiKey,
        asOf,
        position
      );
      const values = new Map(
        response
          .getMeasureResultsList()
          .map((e) => [
            e.getMeasure(),
            fromDecimalProto(e.getMeasureDecimalValue()),
          ])
      );
      return MEASURES.map((m) => values.get(m));
    };
    const day = await reference(noonInNewYork(SETTLEMENT));
    const after = await reference(noonInNewYork(nextDay(SETTLEMENT)));
    const old = await reference(
      ZonedDateTime.from(new Date(`${SETTLEMENT}T00:00:00Z`))
    );
    console.log(
      `US-488 TIPS ${CUSIP} @ ${SETTLEMENT} [ACCRUED_INTEREST, YIELD_TO_MATURITY]:` +
        ` sent ${JSON.stringify(sent)}; noon NY 24 Dec ${JSON.stringify(
          day
        )};` +
        ` noon NY 25 Dec ${JSON.stringify(after)}; old 00:00Z ${JSON.stringify(
          old
        )}`
    );

    expect(day[0]).toBeTruthy();
    expect(after[0]).not.toBe(day[0]); // the two days differ
    expect(sent).toEqual(day);
  }, 120_000);

  test("Treasury curve par yields for a priced date", async () => {
    const latest = await findLatestBuildableDate(new Date(), 30, apiKey);
    const date = latest.date;
    const bundle = latest.bundle;
    expect(date).toBeTruthy();
    expect(bundle?.pricedCount ?? 0).toBeGreaterThanOrEqual(2);
    const constituents = bundle!.constituents;

    const sent = await runCurveParYieldsByTenor(constituents, date!, apiKey);

    const reference = async (asOf: ZonedDateTime) => {
      const request = stampOwn(new CurveRequestProto());
      request.setAsofDatetime(asOf.toProto());
      request.setCurveTypesList([MeasureProto.PAR_YIELD]);
      for (const c of constituents as CurveConstituent[]) {
        if (c.cleanPrice === null) continue;
        const input = new CurveInputProto();
        input.setSecurity((c.bond as any).proto);
        input.setCleanPrice(toDecimalProto(c.cleanPrice.toString()));
        request.addCurveInputs(input);
      }
      const conn = getServiceConnection(apiKey);
      const client = new ValuationClient(conn.url, conn.credentials, {
        interceptors: conn.interceptors,
      });
      const response = await new Promise<CurveResponseProto>(
        (resolve, reject) =>
          client.runCurve(request, (err, resp) =>
            err ? reject(err) : resolve(resp)
          )
      );
      return response
        .getCurveResultsList()
        .flatMap((r) => r.getPointsList())
        .map((p) => fromDecimalProto(p.getYield()));
    };
    // runCurveParYieldsByTenor joins the fitted points to tenors; compare
    // the fitted points it was given by sending the new as-of directly too.
    const newPoints = await reference(
      new ZonedDateTime(
        fromInstant(
          DateTime.fromISO(date!, { zone: BUSINESS_ZONE }).endOf("day").toUTC(),
          BUSINESS_ZONE
        )
      )
    );
    const day = await reference(noonInNewYork(date!));
    const after = await reference(noonInNewYork(nextDay(date!)));
    const old = await reference(
      ZonedDateTime.from(new Date(`${date}T23:59:59.999Z`))
    );
    console.log(
      `US-488 curve ${date}: ${
        bundle!.pricedCount
      } priced; by tenor ${JSON.stringify([
        ...sent.entries(),
      ])}; par points new ${JSON.stringify(newPoints)};` +
        ` noon NY ${JSON.stringify(day)}; noon NY next day ${JSON.stringify(
          after
        )}; old 23:59:59.999Z ${JSON.stringify(old)}`
    );

    expect(sent.size).toBeGreaterThan(0);
    expect(day.length).toBeGreaterThan(0);
    expect(after).not.toEqual(day); // the two days differ
    expect(newPoints).toEqual(day);
  }, 300_000);
});
