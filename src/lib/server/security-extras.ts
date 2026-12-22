/**
 * US-418: the extra sections of one security's page, read in parallel
 * through the broker with the caller's key:
 *  - dividends and splits (SearchCorporateActions), equities and ETFs only;
 *  - price history (the existing getPriceSeries path), every type.
 *
 * An absent key means no section. A failed read is "unavailable" for that
 * section only, never an empty list. A security with no stored closes has
 * no price-history section.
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

export type SecurityExtrasDeps = {
  searchCorporateActions: SearchCorporateActions;
  getPriceSeries: GetPriceSeries;
};

const DEFAULT_DEPS: SecurityExtrasDeps = {
  searchCorporateActions,
  getPriceSeries,
};

async function corporateActionsSection(
  uuidStr: string,
  apiKey: string,
  call: SearchCorporateActions
): Promise<Section<CorporateActions>> {
  try {
    return {
      status: "ok",
      data: await fetchCorporateActions(uuidStr, apiKey, call),
    };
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
      ? corporateActionsSection(uuidStr, apiKey, deps.searchCorporateActions)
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
