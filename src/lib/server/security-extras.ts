/**
 * US-418: the extra sections of one security's page, read in parallel
 * through the broker with the caller's key:
 *  - dividends and splits (SearchCorporateActions), equities and ETFs only;
 *  - price history (the existing getPriceSeries path), every type;
 *  - US-453: the shares held today (Position/Search by the security's
 *    UUID), equities and ETFs only, for the dividends' tax-split amounts.
 *
 * An absent key means no section. A failed read is "unavailable" for that
 * section only, never an empty list. A security with no stored closes has
 * no price-history section. A failed shares read only leaves sharesHeld
 * null: the tax split then shows per share.
 */
import grpc from "@grpc/grpc-js";
import {
  CORPORATE_ACTION_TYPES,
  type CorporateActions,
  type Section,
  type SecurityExtras,
} from "$lib/securityExtras";
import {
  fetchCorporateActions,
  searchCorporateActions,
  type SearchCorporateActions,
} from "$lib/server/corporate-actions";
import {
  FULL_HISTORY_START,
  getPriceSeries,
  priceSeriesRequest,
  seriesOf,
  type Close,
  type GetPriceSeries,
} from "$lib/server/price-series";
import { searchPositions } from "$lib/positions";
import { fromDecimalProto } from "$lib/decimal";
import { sharesHeldRequest } from "$lib/server/requests/income";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";

const { MeasureProto } = measure_pkg;

export type SecurityExtrasDeps = {
  searchCorporateActions: SearchCorporateActions;
  getPriceSeries: GetPriceSeries;
  searchPositions: typeof searchPositions;
};

const DEFAULT_DEPS: SecurityExtrasDeps = {
  searchCorporateActions,
  getPriceSeries,
  searchPositions,
};

/**
 * The security's DIRECTED_QUANTITY across the caller's portfolios, as
 * sent; null when the read fails or does not come back as exactly one row
 * (never a sum).
 */
async function sharesHeldOf(
  uuidStr: string,
  apiKey: string,
  call: typeof searchPositions
): Promise<string | null> {
  try {
    const rows = await call(sharesHeldRequest(uuidStr), apiKey);
    if (rows.length !== 1) return null;
    const quantity = rows[0]
      .getMeasures()
      .find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY);
    return fromDecimalProto(quantity?.getMeasureDecimalValue()) || null;
  } catch (e: any) {
    console.error(
      `Shares held search failed for ${uuidStr}:`,
      e?.details ?? e?.message ?? e
    );
    return null;
  }
}

async function corporateActionsSection(
  uuidStr: string,
  apiKey: string,
  deps: SecurityExtrasDeps
): Promise<Section<CorporateActions>> {
  try {
    const [actions, sharesHeld] = await Promise.all([
      fetchCorporateActions(uuidStr, apiKey, deps.searchCorporateActions),
      sharesHeldOf(uuidStr, apiKey, deps.searchPositions),
    ]);
    return { status: "ok", data: { ...actions, sharesHeld } };
  } catch (e: any) {
    console.error(
      `SearchCorporateActions failed for ${uuidStr}:`,
      e?.details ?? e?.message ?? e
    );
    return { status: "unavailable" };
  }
}

/** undefined means no section: no stored closes. */
async function priceHistorySection(
  uuidStr: string,
  identifier: string,
  apiKey: string,
  call: GetPriceSeries
): Promise<Section<Close[]> | undefined> {
  try {
    const range = {
      start: FULL_HISTORY_START,
      end: new Date().toISOString().slice(0, 10),
    };
    const response = await call(priceSeriesRequest(uuidStr, range), apiKey);
    // An OK response with no series at all carries no closes: no section,
    // on purpose, rather than seriesOf's missing-basis error.
    if (response.getSeriesList().length === 0) return undefined;
    const price = seriesOf(response, identifier).price;
    return price.length ? { status: "ok", data: price } : undefined;
  } catch (e: any) {
    // ledger-service SecurityAPIGRPCImpl.getPriceSeries (LS-266, javadoc at
    // subledger/src/main/java/service/api/SecurityAPIGRPCImpl.java:819):
    // "no closes in the range is NOT_FOUND, never OK with an empty series".
    if (e?.code === grpc.status.NOT_FOUND) return undefined;
    console.error(
      `GetPriceSeries failed for ${uuidStr}:`,
      e?.details ?? e?.message ?? e
    );
    return { status: "unavailable" };
  }
}

/**
 * `security`'s extra sections. Keyed on `uuidStr`, the hyphenated UUID
 * (never uuidHex, the serialized proto bytes). With no id or no key it
 * makes no calls and returns no sections.
 */
export async function securityExtras(
  security: { uuidStr?: string; productType: string; identifier: string },
  apiKey: string | undefined,
  deps: SecurityExtrasDeps = DEFAULT_DEPS
): Promise<SecurityExtras> {
  const { uuidStr } = security;
  if (!uuidStr || !apiKey) return {};
  const [corporateActions, priceHistory] = await Promise.all([
    CORPORATE_ACTION_TYPES.includes(security.productType)
      ? corporateActionsSection(uuidStr, apiKey, deps)
      : Promise.resolve(undefined),
    priceHistorySection(
      uuidStr,
      security.identifier,
      apiKey,
      deps.getPriceSeries
    ),
  ]);
  const extras: SecurityExtras = {};
  if (corporateActions) extras.corporateActions = corporateActions;
  if (priceHistory) extras.priceHistory = priceHistory;
  return extras;
}
