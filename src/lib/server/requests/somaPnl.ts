/**
 * US-444: /free/soma-pnl's Position.Search requests, in one place. The
 * loader (src/lib/server/free-soma-pnl.ts) sends one per date, and the
 * page's code samples (src/lib/free/samples/soma-pnl.ts and .py) are tested
 * against the same values.
 *
 * Each request is /free/soma's (requests/soma.ts: the SOMA portfolio,
 * trades on or before the date, valued at the end of that day in New York,
 * in the TRANSACTION position type the LM-668 measures are defined in),
 * grouped by PRODUCT_TYPE and with agency MBS filtered out.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import type { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import { SOMA_PNL_MEASURE_NAMES, SOMA_PNL_YEAR_ENDS } from "$lib/free/somaPnl";
import { somaRequest } from "./soma";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

export { SOMA_PNL_YEAR_ENDS };

/** The four parts, then MARKET_VALUE, ACCRUED_INTEREST and
 * DIRECTED_QUANTITY (the par a missing part leaves out). */
export const SOMA_PNL_MEASURES: number[] = SOMA_PNL_MEASURE_NAMES.map(
  (name) => MeasureProto[name]
);

/** Every date by type: FRNs are dropped at each date, and the latest
 * week's rows are the split by type. */
export const SOMA_PNL_FIELDS: number[] = [FieldProto.PRODUCT_TYPE];

/** The product type each request leaves out, by its ProductTypeProto
 * name: the ledger takes a PRODUCT_TYPE filter as a string value only. */
export const SOMA_PNL_EXCLUDED_TYPE = "MORTGAGE_BACKED";

/** The 16 year-ends, then the latest week: 17 dates. */
export function somaPnlDates(latestWeek: string): string[] {
  return [...SOMA_PNL_YEAR_ENDS, latestWeek];
}

/** The search for one date: SOMA's positions as of `asOf` other than
 * agency MBS, by type. */
export function somaPnlRequest(asOf: string): QueryPositionRequest {
  const request = somaRequest(asOf, SOMA_PNL_FIELDS, SOMA_PNL_MEASURES);
  request
    .getFilter()
    .addFilter(
      FieldProto.PRODUCT_TYPE,
      PositionFilterOperator.NOT_EQUALS,
      undefined,
      SOMA_PNL_EXCLUDED_TYPE
    );
  return request;
}
