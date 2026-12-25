/**
 * US-418: one security's dividends and splits from
 * Security.SearchCorporateActions (LM-591), through the broker with the
 * caller's key. Follows the raw-client pattern of ./price-series.ts.
 *
 * Read only: this module only searches. It follows next_page_token until
 * it comes back empty; a short page is not the last page (LM-591 ADR).
 * An unset date or amount maps to null, never a default. A gRPC error
 * propagates; a runaway page loop throws CorporateActionsError.
 */
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import type {
  CorporateActions,
  Dividend,
  Split,
  TaxSplit,
} from "$lib/securityExtras";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { QueryCorporateActionsRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_request_pb.js";
import type { QueryCorporateActionsResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_response_pb.js";
import dividend_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/dividend_pb.js";
import type { DividendTaxSplitProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/dividend_pb.js";
import type { DecimalValueProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/decimal_value_pb.js";
import type { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";

const { DividendTaxTypeProto, DividendTaxSplitStatusProto } = dividend_pkg;

/** Pages read before the loop gives up. */
export const MAX_PAGES = 100;

/** A SearchCorporateActions result that breaks its paging contract. */
export class CorporateActionsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CorporateActionsError";
  }
}

/** One SearchCorporateActions call. */
export type SearchCorporateActions = (
  request: QueryCorporateActionsRequestProto,
  apiKey: string
) => Promise<QueryCorporateActionsResponseProto>;

/** Security.SearchCorporateActions through the broker with `apiKey`. */
export const searchCorporateActions: SearchCorporateActions = (
  request,
  apiKey
) => {
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return new Promise((resolve, reject) => {
    client.searchCorporateActions(request, (err, response) => {
      if (err) reject(err);
      else resolve(response);
    });
  });
};

/** One page's request for `securityId` (hyphenated UUID), all ex-dates. */
export function corporateActionsRequest(
  securityId: string,
  pageToken: string
): QueryCorporateActionsRequestProto {
  const request = new QueryCorporateActionsRequestProto();
  stampOwn(request);
  request.addSecurityIds(new UUID(UUID.fromString(securityId)).toUUIDProto());
  request.setPageToken(pageToken);
  return request;
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function isoOf(d: LocalDateProto | undefined): string | null {
  if (!d) return null;
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

/** A hyphenated UUID; null when absent or unset. */
function uuidOf(u: UUIDProto | undefined): string | null {
  const raw = u?.getRawUuid_asU8();
  return raw?.length ? UUID.fromU8Array(raw).toString() : null;
}

/** An absent or unset decimal is null, never "" or 0. */
function decimalOf(d: DecimalValueProto | undefined): string | null {
  return fromDecimalProto(d) || null;
}

// jspb enums are plain name → number objects, with no reverse mapping.
function enumName(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** US-453: one stored tax split (LM-676), names and amount as sent. */
function taxSplitOf(t: DividendTaxSplitProto): TaxSplit {
  const status = t.getStatus();
  return {
    taxType: enumName(DividendTaxTypeProto, t.getTaxType()),
    perShare: decimalOf(t.getAmountPerShare()),
    status:
      status === DividendTaxSplitStatusProto.ESTIMATED
        ? "ESTIMATED"
        : status === DividendTaxSplitStatusProto.FINAL
        ? "FINAL"
        : null,
  };
}

function newestFirst<T extends { exDate: string | null }>(a: T, b: T): number {
  // Undated rows sort last.
  if (a.exDate === b.exDate) return 0;
  if (a.exDate === null) return 1;
  if (b.exDate === null) return -1;
  return a.exDate < b.exDate ? 1 : -1;
}

/** Every page of `securityId`'s dividends and splits, newest first. The
 * shares held are not read here: `sharesHeld` is null. */
export async function fetchCorporateActions(
  securityId: string,
  apiKey: string,
  call: SearchCorporateActions = searchCorporateActions
): Promise<CorporateActions> {
  const dividends: Dividend[] = [];
  const splits: Split[] = [];
  const seen = new Set<string>();
  let token = "";
  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) {
      throw new CorporateActionsError(
        `SearchCorporateActions for ${securityId} ran past ${MAX_PAGES} pages`
      );
    }
    const response = await call(
      corporateActionsRequest(securityId, token),
      apiKey
    );
    for (const d of response.getDividendsList()) {
      dividends.push({
        uuid: uuidOf(d.getUuid()),
        exDate: isoOf(d.getExDate()),
        amount: decimalOf(d.getAmount()),
        currency:
          d.getSettlementCurrency()?.getCashDetails()?.getCashId() || null,
        taxSplits: d.getTaxSplitsList().map(taxSplitOf),
      });
    }
    for (const s of response.getSplitsList()) {
      splits.push({
        exDate: isoOf(s.getExDate()),
        from: decimalOf(s.getFromQuantity()),
        to: decimalOf(s.getToQuantity()),
      });
    }
    token = response.getNextPageToken();
    if (!token) break;
    if (seen.has(token)) {
      throw new CorporateActionsError(
        `SearchCorporateActions for ${securityId} repeated page token ${token}`
      );
    }
    seen.add(token);
  }
  dividends.sort(newestFirst);
  splits.sort(newestFirst);
  return { dividends, splits, sharesHeld: null };
}
