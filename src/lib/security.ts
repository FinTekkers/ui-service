import pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { GetFieldValuesRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/get_field_values_request_pb.js";
import { StringValue } from "google-protobuf/google/protobuf/wrappers_pb.js";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { getServiceConnection } from "$lib/grpc-auth";
// M5 / #260: ProductTypeProto + product_hierarchy registry. SecurityType
// wrapper retired in 0.2.1; consumer-side filtering is by productType
// (name string) via the wrapper.
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import {
  assetClassMatches,
  instrumentTypeOf,
  allAssetClasses,
  parentOf,
} from "@fintekkers/ledger-models/node/wrappers/models/security/product_hierarchy";
import { Tenor } from "@fintekkers/ledger-models/node/wrappers/models/security/term";
import { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb";
// PositionFilterOperator wrapper (ledger-models 0.1.135+); see positions.ts
// for the migration rationale (#229).
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/wrappers/models/position/position_filter_operator";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { optionTermsOf, type OptionTerms } from "$lib/positionOption";

const { FieldProto } = pkg;

export interface securityData {
  identifier: string; // primary identifier value (CUSIP or ISIN)
  identifierType: string; // "CUSIP" | "ISIN" | "UNKNOWN"
  settlementCurrency: string; // "USD" | "GBP" | "" if not set
  cusip: string; // deprecated alias for identifier; kept for compatibility
  uuidHex?: string;
  uuidStr?: string; // human-readable UUID (hyphenated)
  issueDate: string; // "YYYY/MM/DD", or "" when the security has none
  maturityDate: string; // "YYYY/MM/DD", or "" when the security has none
  outstandingAmount?: string; // undefined when there is no issuance quantity
  issuerName: string;
  assetClass: string;
  productType: string;
  productClass: string; // ledger-models Security.getProductClass()
  tenor?: string;
  couponRate?: string;
  couponType?: string;
  couponFrequency?: string;
  faceValue?: string;
  datedDate?: string;
  // #266: TIPS-only field. Populated for TREASURY_TIPS securities whose
  // tips_details.base_cpi (or legacy flat base_cpi) is set on the wire.
  // The TIPS calculator auto-fills its Reference CPI input from this
  // value when the user picks a CUSIP — manual override (PR #164) stays
  // as the fallback when the field is absent.
  baseCpi?: string;
  asOf: string;
  // M5 / #260: numeric ProductTypeProto value, for code paths that need
  // to dispatch on enum equality (e.g. /data/calculators picking TIPS
  // vs TREASURY_FRN buckets). `productType: string` above carries the
  // name form for display + URL serialization.
  productTypeEnum?: number;
  // US-417: which per-type cards SecurityDetail shows, from the wrapper's
  // own isBond() (bond, TIPS, FRN, MBS, T-bill …), isEquity(), isCash().
  cards: { fixedIncome: boolean; equity: boolean; cash: boolean };
  // US-471: an option's strike, expiry and call/put, as sent; absent for
  // every other product.
  option?: OptionTerms;
}

/**
 * Fetches security data based on asset class and issuer name.
 * @param {string} assetClass - The asset class of the securities to fetch.
 * @param {string} issuerName - The name of the issuer of the securities to fetch.
 * @returns {Promise<securityData[]>} A promise resolving to an array of security data.
 */

// Phase 1 of second-brain#226: support every IdentifierTypeProto entry the
// platform currently models. The names + iteration order live in
// $lib/securityFilterTypes (browser-safe, no grpc deps); we re-export them
// here so existing callers of $lib/security keep working.
import {
  IDENTIFIER_TYPE_NAMES,
  PRODUCT_TYPE_NAMES,
} from "./securityFilterTypes";
export { IDENTIFIER_TYPE_NAMES, PRODUCT_TYPE_NAMES };

// M6 #263 bug 3: BondSecurity.getProductType() in ledger-models 0.2.1
// overrides the base Security wrapper and returns a tenor-derived
// coarse string ('BILL' / 'NOTE' / 'BOND'), instead of the proto's
// canonical leaf name. Because Security.create() returns BondSecurity
// for TREASURY_NOTE / TIPS / TREASURY_FRN, calling getProductType() on
// any of those instances loses the leaf identity — a 30Y TIPS shows up
// as 'BOND', a 10Y note as 'NOTE', etc. That mis-display also breaks
// downstream lookups in product_hierarchy (instrumentTypeOf,
// ON_THE_RUN_PRODUCT_TYPES set membership) that key on leaf names.
//
// Sidestep the override by resolving the numeric proto enum to its
// canonical name directly. Exported for treasuryCurveSelection + the
// transaction grid which both need leaf-accurate product types.
export function productTypeNameOf(security: Security): string {
  const value = security.proto.getProductType();
  const entries = Object.entries(ProductTypeProto) as Array<[string, number]>;
  const found = entries.find(([, v]) => v === value);
  return found?.[0] ?? "UNKNOWN_PRODUCT_TYPE";
}

// US-232: TIPS-only base CPI (tips_extension.base_cpi) as a string, for
// the TIPS Pricer's Reference CPI auto-fill. Keyed on the proto product
// type and the wrapper's own getBaseCpi() accessor, not on class
// identity: a TIPSBond class imported into this module is not the one
// Security.create instantiates (ESM/CJS default-import interop, and the
// SSR build bundles the wrapper in more than one chunk), so an identity
// check is always false at runtime. Returns undefined for non-TIPS rows,
// a missing base CPI, or an accessor that throws.
function baseCpiOf(security: Security): string | undefined {
  if (security.proto.getProductType() !== ProductTypeProto.TIPS)
    return undefined;
  const getBaseCpi = (security as any).getBaseCpi;
  if (typeof getBaseCpi !== "function") return undefined;
  try {
    return getBaseCpi.call(security)?.toString();
  } catch {
    return undefined;
  }
}

// #347 (clean redo of #313): identifier display contract.
//
//   - primaryIdentifier(security) returns the best typed identifier per
//     product family (bonds → CUSIP→ISIN, equities → EXCH_TICKER, indices
//     → SERIES_ID, currencies → CASH, etc.); falls back to any other
//     typed identifier on the security; returns undefined only when the
//     security carries no typed identifier at all.
//   - identifierString(security) returns the chosen identifier's value
//     or the literal MISSING_IDENTIFIER_MARKER ('UNKNOWN'). It NEVER
//     returns the UUID hex — a UUID rendered in the Identifier column
//     is the bug the #347/#313 fix is undoing. Surfacing 'UNKNOWN'
//     keeps the data-quality issue visible to the user instead of
//     hiding behind a 36-char hex string that looks like a value.
//   - hasMissingIdentifier(security) is the boolean form for UI flags
//     (icons / banners on /data/securities + downstream grids).
//
// UNKNOWN_IDENTIFIER_TYPE = 0 is the proto3 default. Any identifier
// carrying that type is treated as missing — it never came from a
// loader that knew what kind of identifier it was writing, and rendering
// its value as if it were canonical would be misleading. The matching
// outgoing-write guard lives in the ledger-models library (handled by
// ledger-models-dev), not here.

/** Sentinel returned by identifierString when no typed identifier is
 *  present on the Security — the data-quality flag for #347. */
export const MISSING_IDENTIFIER_MARKER = "UNKNOWN";

const BOND_ORDER: readonly IdentifierTypeProto[] = [
  IdentifierTypeProto.CUSIP,
  IdentifierTypeProto.ISIN,
  IdentifierTypeProto.FIGI,
];
const EQUITY_ORDER: readonly IdentifierTypeProto[] = [
  IdentifierTypeProto.EXCH_TICKER,
  IdentifierTypeProto.ISIN,
  IdentifierTypeProto.FIGI,
  IdentifierTypeProto.CUSIP,
];
const INDEX_ORDER: readonly IdentifierTypeProto[] = [
  IdentifierTypeProto.SERIES_ID,
  IdentifierTypeProto.INDEX_NAME,
];
const CURRENCY_ORDER: readonly IdentifierTypeProto[] = [
  IdentifierTypeProto.CASH,
];
const COMMODITY_OR_CRYPTO_ORDER: readonly IdentifierTypeProto[] = [
  IdentifierTypeProto.EXCH_TICKER,
  IdentifierTypeProto.ISIN,
  IdentifierTypeProto.FIGI,
];

// US-280: keyed on the top-level node of the ledger-models product_type
// tree, so a new leaf picks up its family's order without a code change.
const ORDER_BY_PRODUCT_FAMILY: Record<string, readonly IdentifierTypeProto[]> =
  {
    BOND: BOND_ORDER,
    STOCK: EQUITY_ORDER,
    INDEX: INDEX_ORDER,
    CASH_INSTRUMENT: CURRENCY_ORDER,
    CRYPTO: COMMODITY_OR_CRYPTO_ORDER,
    COMMODITY_SPOT: COMMODITY_OR_CRYPTO_ORDER,
  };

function preferenceOrderFor(
  productType: number
): readonly IdentifierTypeProto[] {
  const entries = Object.entries(ProductTypeProto) as Array<[string, number]>;
  let node = entries.find(([, v]) => v === productType)?.[0];
  // Walk up to the root; parentOf returns null for roots and unknown names.
  for (let p = node && parentOf(node); p; p = parentOf(p)) node = p;
  // Unknown types and families without an order (futures, swaps, …) keep
  // the bond order.
  return node !== undefined &&
    Object.prototype.hasOwnProperty.call(ORDER_BY_PRODUCT_FAMILY, node)
    ? ORDER_BY_PRODUCT_FAMILY[node]
    : BOND_ORDER;
}

function isTypedIdentifier(id: Identifier): boolean {
  // Any identifier whose type is proto3's default (0 / UNKNOWN_IDENTIFIER_TYPE)
  // is a data-quality miss — the loader didn't know what kind of identifier
  // it was writing. Skip it so the search keeps looking for a real typed one.
  return id.getIdentifierType() !== IdentifierTypeProto.UNKNOWN_IDENTIFIER_TYPE;
}

export function primaryIdentifier(security: Security): Identifier | undefined {
  // Skip the wrapper's typed lookup on link-mode Securities (it throws);
  // index lookthrough fan-out hands us those mid-pipeline.
  if (security.proto.getIsLink()) return undefined;

  const productType = security.proto.getProductType();
  const order = preferenceOrderFor(productType);

  for (const type of order) {
    const found = security.getIdentifierByType(type);
    if (found && isTypedIdentifier(found)) return found;
  }

  // Off-convention writes — an equity with only an OSI, etc. Pick any
  // present typed identifier before giving up. UNKNOWN-typed entries
  // are skipped here too so we never surface a value that lacks a type.
  for (const id of security.getIdentifiers()) {
    if (isTypedIdentifier(id)) return id;
  }

  return undefined;
}

export function identifierString(security: Security): string {
  // Never return security.getID().toString() (the UUID hex). The whole
  // point of the fix is that a UUID is not an identifier — it's an
  // internal handle. If the security has no typed identifier, render
  // the MISSING_IDENTIFIER_MARKER so the data gap is visible.
  return (
    primaryIdentifier(security)?.getIdentifierValue() ??
    MISSING_IDENTIFIER_MARKER
  );
}

export function hasMissingIdentifier(security: Security): boolean {
  return primaryIdentifier(security) === undefined;
}

// US-277: resolve through the generated enum (own keys only). An unknown
// name or UNKNOWN_IDENTIFIER_TYPE throws — never a fallback to CUSIP.
function identifierTypeNameToProto(name: string): IdentifierTypeProto {
  if (
    !Object.prototype.hasOwnProperty.call(IdentifierTypeProto, name) ||
    IdentifierTypeProto[name as keyof typeof IdentifierTypeProto] ===
      IdentifierTypeProto.UNKNOWN_IDENTIFIER_TYPE
  ) {
    throw new Error(`Unknown identifier type: ${name}`);
  }
  return IdentifierTypeProto[name as keyof typeof IdentifierTypeProto];
}

export async function FetchSecurity(
  assetClass: string | null,
  issuerName: string | null,
  identifier?: string,
  identifierType?: string,
  issueDate?: string,
  // Accepts the full PositionFilterOperator name set — the backend's
  // security search supports every operator (EQUALS, NOT_EQUALS,
  // LESS_THAN, LESS_THAN_OR_EQUALS, MORE_THAN, MORE_THAN_OR_EQUALS).
  // Mirrors the operator handling in positions.ts and transactions.ts
  // post-#229; consumers that want a narrower UX (e.g. SecuritySelect's
  // 2-option dropdown) restrict via the DateFilter `operators` prop,
  // not by trimming the type here.
  issueDateOperator?: string,
  apiKey?: string,
  productType?: string,
  instrumentType?: string
): Promise<securityData[]> {
  // #306: ledger-service rejects an empty filter ("There was no UUID list
  // nor security filter in the request"), so when EVERY user-driven filter
  // is absent we fan out one request per legacy asset-class display name
  // and concat. The set is the same one FetchSecurityUniverse uses for
  // autocomplete (proven to round-trip with the server today). Without
  // this fanout, dropping the legacy DEFAULT_ISSUER_NAME (#306) would
  // leave the no-params landing view permanently broken.
  const allUserFiltersAbsent =
    !assetClass &&
    !issuerName &&
    (!identifier || identifier.trim() === "") &&
    !productType &&
    !instrumentType;
  if (allUserFiltersAbsent) {
    // #306-followup: ASSET_CLASS-only fanout returns ≤20 rows because
    // ledger-service's `Fixed Income` filter response (12,734 rows ≈ 6.5
    // MB) exceeds the broker→UI gRPC ceiling and surfaces as `ServiceError`.
    // Fanning out per ISSUER instead — each issuer has ≪200 rows, well
    // under the limit, and there are only ~525 distinct issuers in the
    // current ledger.
    const issuerNames = await fetchDistinctIssuerNames(apiKey);
    if (issuerNames.length === 0) {
      console.warn(
        "[#306-fo] no distinct issuers found via getFieldValues — returning empty list"
      );
      return [];
    }
    const concurrency = 16;
    const results: securityData[] = [];
    for (let i = 0; i < issuerNames.length; i += concurrency) {
      const slice = issuerNames.slice(i, i + concurrency);
      const batches = await Promise.all(
        slice.map((iss) =>
          FetchSecurity(
            null,
            iss,
            identifier,
            identifierType,
            issueDate,
            issueDateOperator,
            apiKey,
            productType,
            instrumentType
          ).catch((e: any) => {
            console.warn(
              `[#306-fo] issuer=${JSON.stringify(iss)} failed: ${
                e?.message ?? e
              }`
            );
            return [] as securityData[];
          })
        )
      );
      for (const b of batches) results.push(...b);
    }
    return results;
  }

  const filterSecurity = new PositionFilter();

  if (assetClass) {
    // M5 / #260: assetClass is tree-aware. Selecting an internal
    // node (FIXED_INCOME) matches its descendant set
    // (RATES, CREDIT). Selecting a leaf (RATES) matches just that
    // leaf. The PositionFilter today only supports addEqualsFilter
    // (single value); we walk the descendants set and rely on the
    // post-filter below to cover the multi-match case, since the
    // gRPC filter currently can't express IN.
    //
    // For a leaf input, descendants is [], so the eq-filter alone
    // is correct. For an internal node, we pass the node itself to
    // the eq-filter (best-effort server-side narrowing) and the
    // post-filter widens to the descendant set.
    filterSecurity.addEqualsFilter(FieldProto.ASSET_CLASS, assetClass);
  }

  if (issuerName) {
    filterSecurity.addEqualsFilter(FieldProto.SECURITY_ISSUER_NAME, issuerName);
  }

  if (identifier && identifier.trim() !== "") {
    const idType = identifierTypeNameToProto(identifierType ?? "CUSIP");
    const identifierProto = new IdentifierProto()
      .setIdentifierType(idType)
      .setIdentifierValue(identifier.trim());
    filterSecurity.addObjectFilter(
      FieldProto.IDENTIFIER,
      new Identifier(identifierProto)
    );
  }

  if (issueDate && issueDate.trim() !== "" && issueDateOperator) {
    const issueDateObj = new Date(issueDate);
    const operator = PositionFilterOperator.fromName(issueDateOperator);
    filterSecurity.addFilter(FieldProto.ISSUE_DATE, operator, issueDateObj);
  }

  // productType + instrumentType are post-filtered after streaming.
  // The PositionFilter proto has no PRODUCT_TYPE / INSTRUMENT_TYPE
  // field today, so we can't push these filters server-side; instead
  // we filter the streamed results below by
  // security.proto.getProductType() / instrumentTypeOf(productType).
  // The result set for /data/securities is already capped (universe
  // loop uses ~1000/class), so post-filter cost is bounded.
  const productTypeProtoValue: number | null =
    productType !== undefined && productType !== null
      ? (ProductTypeProto as unknown as Record<string, number>)[productType] ??
        null
      : null;

  try {
    const conn = getServiceConnection(apiKey);
    const client = new SecurityClient(conn.url, conn.credentials, {
      interceptors: conn.interceptors,
      ...conn.clientOptions,
    });
    const searchRequest = new QuerySecurityRequestProto();
    stampOwn(searchRequest);
    searchRequest.setAsOf(ZonedDateTime.now().toProto());
    searchRequest.setSearchSecurityInput(filterSecurity.toProto());

    // Keep partials on mid-stream error. The security service can throw
    // validation errors on individual records during streaming (e.g. a bond
    // missing maturity_date); aborting the whole batch on the first bad
    // record loses all the good ones that already arrived.
    const securities = await new Promise<Security[]>((resolve) => {
      const list: Security[] = [];
      const stream = client.search(searchRequest);
      stream.on("data", (response: any) => {
        response.getSecurityResponseList().forEach((proto: any) => {
          list.push(Security.create(proto));
        });
      });
      stream.on("end", () => resolve(list));
      stream.on("error", (err: any) => {
        console.warn(
          `Security search stream error after ${list.length} records: ${
            err.details ?? err.message
          }`
        );
        resolve(list);
      });
    });

    return securities.reduce((acc: securityData[], security: Security) => {
      try {
        // Post-filter on productType (M5 / #260: no PRODUCT_TYPE
        // FieldProto, so the gRPC search can't narrow server-side).
        if (
          productTypeProtoValue !== null &&
          security.proto.getProductType() !== productTypeProtoValue
        ) {
          return acc;
        }

        // Post-filter on instrumentType — wrapper resolves the leaf
        // productType to its instrument_type via hierarchy.json.
        // M6 #263 bug 3: must use productTypeNameOf, not
        // security.getProductType(), because the latter is overridden
        // on BondSecurity to return tenor-derived 'BILL'/'NOTE'/'BOND'
        // which aren't keys in product_hierarchy → would always return
        // null and silently drop bond rows.
        const productTypeName = productTypeNameOf(security);
        if (
          instrumentType &&
          instrumentTypeOf(productTypeName) !== instrumentType
        ) {
          return acc;
        }

        // Tree-aware asset-class post-filter (US-207): ledger-models'
        // assetClassMatches is the one rule. Picking an internal node
        // like FIXED_INCOME keeps rows stored as RATES / CREDIT (and
        // legacy labels such as "Fixed Income"); rows it doesn't match,
        // including blank asset classes, are dropped.
        if (
          assetClass &&
          !assetClassMatches(assetClass, security.getAssetClass())
        ) {
          return acc;
        }
        const bondSec = security.isBond() ? security : null;
        const issuances = bondSec?.getIssuances() ?? [];
        const issuance = issuances.length > 0 ? issuances[0] : null;

        // US-417: equity / index / cash securities have no maturity, and
        // the wrapper returns null for it. A null maturity keeps the row,
        // as the old 1970 epoch sentinel did.
        const maturityDate = security.getMaturityDate();

        // Determine whether to include this security based on issuance info.
        // US Treasuries carry issuance auction records; non-US bonds (e.g. Gilts) do not.
        // Non-bond securities have no issuance — include unconditionally.
        if (issuance && maturityDate) {
          const qty = issuance.getPostAuctionOutstandingQuantity();
          if (!qty && maturityDate.getFullYear() > 2009) {
            return acc;
          } else if (
            !qty &&
            maturityDate.getFullYear() <= 2009 &&
            maturityDate.getFullYear() > 1970
          ) {
            return acc;
          }
        }

        acc.push(securityDataOf(security));
      } catch (perRecordErr: any) {
        // Skip individual records that throw during deserialization rather than
        // dropping the whole batch.
        console.warn(
          `Skipping security during deserialization: ${
            perRecordErr?.message ?? perRecordErr
          }`
        );
      }
      return acc;
    }, []);
  } catch (error: any) {
    console.error("Error fetching security data:", error.message);
    return [];
  }
}

// US-417: a wrapper date as "YYYY/MM/DD", or "" when the wrapper has none.
// Never a placeholder date. The wrapper's dates are local midnight, so
// read local parts (toISOString would move them a day east of UTC).
function fmtDate(d: Date | null): string {
  if (!d) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
}

function identifierTypeNameOf(ident: Identifier | undefined): string {
  const idTypeNum = ident?.getIdentifierType() ?? 0;
  return idTypeNum === IdentifierTypeProto.CUSIP
    ? "CUSIP"
    : idTypeNum === IdentifierTypeProto.ISIN
    ? "ISIN"
    : idTypeNum === IdentifierTypeProto.EXCH_TICKER
    ? "EXCH_TICKER"
    : idTypeNum === IdentifierTypeProto.FIGI
    ? "FIGI"
    : idTypeNum === IdentifierTypeProto.SERIES_ID
    ? "SERIES_ID"
    : idTypeNum === IdentifierTypeProto.OSI
    ? "OSI"
    : idTypeNum === IdentifierTypeProto.INDEX_NAME
    ? "INDEX_NAME"
    : idTypeNum === IdentifierTypeProto.CASH
    ? "CASH"
    : "UNKNOWN";
}

/**
 * US-417: the one mapper from a ledger-models Security to a grid / detail
 * row. Product class and issue date come straight from the wrapper
 * (getProductClass, getIssueDate — first_trade_date for an equity); a
 * missing date is "" and a missing outstanding amount is undefined, never
 * a default. Throws when the wrapper does (e.g. a product type with no
 * product class); callers decide whether that drops a row or fails a page.
 */
export function securityDataOf(security: Security): securityData {
  // #347: never fall through to the UUID hex. identifierString returns
  // MISSING_IDENTIFIER_MARKER ('UNKNOWN') when no typed identifier is
  // present, which keeps the data-quality issue visible in the grid
  // rather than masquerading as a value. The UUID stays on `uuidStr`.
  const id = identifierString(security);

  // Resolve settlement currency
  let settlementCurrency = "";
  try {
    const settlementSec = (security.proto as any).getSettlementCurrency?.();
    settlementCurrency = settlementSec?.getCashDetails?.()?.getCashId?.() ?? "";
  } catch {
    /* optional field */
  }

  // M5 / #260: bond detection goes through the wrapper's type guard.
  const bondSecurity = security.isBond() ? security : null;
  const issuances = bondSecurity?.getIssuances() ?? [];
  const issuance = issuances.length > 0 ? issuances[0] : null;

  // Serialize UUID for delete support
  const uuidProto = security.proto.getUuid();
  const uuidHex = uuidProto
    ? Buffer.from(uuidProto.serializeBinary()).toString("hex")
    : undefined;

  const result: securityData = {
    identifier: id,
    identifierType: identifierTypeNameOf(primaryIdentifier(security)),
    settlementCurrency,
    cusip: id, // backward-compat alias
    uuidHex,
    uuidStr: security.getID().toString(),
    issueDate: fmtDate(security.getIssueDate()),
    maturityDate: fmtDate(security.getMaturityDate()),
    outstandingAmount: issuance
      ?.getPostAuctionOutstandingQuantity()
      ?.toString(),
    issuerName: security.getIssuerName(),
    assetClass: security.getAssetClass(),
    // M6 #263 bug 3: resolve from the proto enum directly.
    // BondSecurity overrides getProductType() to return a
    // tenor-derived 'BILL' / 'NOTE' / 'BOND' string, which
    // hides the actual leaf (TREASURY_NOTE, TIPS, TREASURY_FRN)
    // for ~all bond-shape rows and produces phantom 'BOND'
    // entries that don't exist on the wire.
    productType: productTypeNameOf(security),
    productClass: security.getProductClass(),
    asOf: security.getAsOf().toString().split(" ")[0], // "YYYY/MM/DD"
    productTypeEnum: security.proto.getProductType(),
    cards: {
      fixedIncome: security.isBond(),
      equity: security.isEquity(),
      cash: security.isCash(),
    },
  };

  const option = optionTermsOf(security.proto);
  if (option) result.option = option;

  // Add bond-specific fields if available
  if (bondSecurity) {
    try {
      const tenor = bondSecurity.getTenor();
      result.tenor = tenor?.getTenorDescription() ?? undefined;
    } catch (e) {
      // Tenor might not be available
    }

    try {
      result.couponRate = bondSecurity.getCouponRate()?.toString() ?? undefined;
    } catch (e) {
      // Coupon rate might not be available
    }

    try {
      result.couponType = bondSecurity.getCouponType().name();
    } catch (e) {
      // Coupon type might not be available
    }

    try {
      result.couponFrequency = bondSecurity.getCouponFrequency()?.toString();
    } catch (e) {
      // Coupon frequency might not be available
    }

    try {
      result.faceValue = bondSecurity.getFaceValue()?.toString() ?? undefined;
    } catch (e) {
      // Face value might not be available
    }

    try {
      // #302: v0.4.x getDatedDate() returns Date | null directly.
      const datedDate = fmtDate(bondSecurity.getDatedDate());
      if (datedDate) result.datedDate = datedDate;
    } catch (e) {
      // Dated date might not be available
    }

    // #266 / US-232: TIPS-only base CPI for the calculator
    // auto-populate. See baseCpiOf for why this avoids a class
    // identity check.
    const baseCpi = baseCpiOf(security);
    if (baseCpi) result.baseCpi = baseCpi;
  }

  return result;
}

export interface UniverseEntry {
  identifier: string;
  identifierType: string; // "CUSIP" | "ISIN" | "EXCH_TICKER" | "UNKNOWN"
  description: string;
  uuidHex: string;
  assetClass: string;
}

const UNIVERSE_TTL_MS = 5 * 60 * 1000;
const UNIVERSE_CAP_PER_CLASS = 1000;
// Asset classes seeded by data-sourcing pipelines (market-data-inputs, app-soma-analytics).
// The security service rejects an empty position filter, so we fan out one query per class.
// Cap is per class so Fixed Income doesn't crowd out equities. Set generously since
// universe is deduped to one entry per (identifierType, identifier).
// #306-followup: kept for FetchSecurityUniverse autocomplete only —
// the per-asset-class fanout was the wrong axis once we discovered the
// 6.5 MB / 4 MB broker-pipe ceiling. The no-filter landing now fans out
// per issuer (see fetchDistinctIssuerNames below). UNIVERSE_ASSET_CLASSES
// is unioned (M5 + legacy) so the autocomplete still surfaces every
// asset_class string the running ledger has on the wire.
const M5_ASSET_CLASSES: readonly string[] = allAssetClasses();
const LEGACY_ASSET_CLASSES: readonly string[] = [
  "Fixed Income",
  "Equity",
  "Index",
  "Cash",
  "Currency",
];
const UNIVERSE_ASSET_CLASSES: readonly string[] = [
  ...M5_ASSET_CLASSES,
  ...LEGACY_ASSET_CLASSES,
];

/**
 * #306-followup: enumerate the distinct SECURITY_ISSUER_NAME values via
 * SecurityAPI.GetFieldValues. Returns the canonical set of strings the
 * server stores; the no-filter-fanout in FetchSecurity then issues one
 * per-issuer search to side-step the 4 MB broker ceiling that an
 * unfiltered or asset-class-only query would hit.
 *
 * Cached per API key for 5 minutes (ISSUER_NAMES_TTL_MS) — issuers
 * are added rarely and the cost of a slightly-stale cache (a brand-new
 * issuer missing from the no-params landing for a few minutes) is much
 * lower than the per-request gRPC round-trip. A miss for one key never
 * reads another key's entry.
 */
const ISSUER_NAMES_TTL_MS = 5 * 60 * 1000; // 5 min
const issuerNamesCache = new Map<
  string,
  { value: string[]; fetchedAt: number }
>();

async function fetchDistinctIssuerNames(apiKey?: string): Promise<string[]> {
  const cacheKey = apiKey ?? "__no_key__";
  const cached = issuerNamesCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < ISSUER_NAMES_TTL_MS) {
    return cached.value;
  }
  try {
    const conn = getServiceConnection(apiKey);
    const client = new SecurityClient(conn.url, conn.credentials, {
      interceptors: conn.interceptors,
      ...conn.clientOptions,
    });
    const req = new GetFieldValuesRequestProto();
    stampOwn(req);
    req.setField(FieldProto.SECURITY_ISSUER_NAME);

    const issuers: string[] = await new Promise((resolve, reject) => {
      client.getFieldValues(req, (err: any, resp: any) => {
        if (err) return reject(err);
        const list = resp.getValuesList?.() ?? [];
        const out: string[] = [];
        for (const any of list) {
          if (
            typeof any?.getTypeUrl === "function" &&
            any.getTypeUrl().endsWith("StringValue")
          ) {
            const sv = any.unpack(
              StringValue.deserializeBinary,
              "google.protobuf.StringValue"
            );
            const v = sv?.getValue?.();
            if (typeof v === "string" && v.length > 0) out.push(v);
          }
        }
        resolve(out);
      });
    });

    issuerNamesCache.set(cacheKey, { value: issuers, fetchedAt: Date.now() });
    return issuers;
  } catch (e: any) {
    console.warn(
      `[#306-fo] fetchDistinctIssuerNames failed: ${e?.message ?? e}`
    );
    return [];
  }
}
const universeCache = new Map<
  string,
  { value: UniverseEntry[]; fetchedAt: number }
>();

export function clearUniverseCache(): void {
  universeCache.clear();
}

function dedupeLatestPerIdentifier(secs: securityData[]): securityData[] {
  // The security service streams every historical version of each security.
  // For autocomplete we only want one entry per (identifierType, identifier).
  // Pick the latest by asOf when available.
  const byKey = new Map<string, securityData>();
  for (const s of secs) {
    if (!s.uuidHex) continue;
    const key = `${s.identifierType}:${s.identifier}`;
    const existing = byKey.get(key);
    if (!existing || (s.asOf ?? "") > (existing.asOf ?? "")) {
      byKey.set(key, s);
    }
  }
  return [...byKey.values()];
}

export async function FetchSecurityUniverse(
  apiKey?: string
): Promise<UniverseEntry[]> {
  const cacheKey = apiKey ?? "__no_key__";
  const cached = universeCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < UNIVERSE_TTL_MS) {
    return cached.value;
  }

  const perClass = await Promise.all(
    UNIVERSE_ASSET_CLASSES.map(async (cls) => {
      try {
        const all = await FetchSecurity(
          cls,
          null,
          undefined,
          undefined,
          undefined,
          undefined,
          apiKey
        );
        return dedupeLatestPerIdentifier(all).slice(0, UNIVERSE_CAP_PER_CLASS);
      } catch (e: any) {
        console.warn(
          `Universe fetch failed for asset class ${cls}:`,
          e?.message ?? e
        );
        return [];
      }
    })
  );

  const universe: UniverseEntry[] = [];
  for (const secs of perClass) {
    for (const sec of secs) {
      const couponPart = sec.couponRate ? ` ${sec.couponRate}%` : "";
      const maturityPart =
        sec.maturityDate && sec.assetClass === "Fixed Income"
          ? ` ${sec.maturityDate}`
          : "";
      const description =
        `${sec.issuerName}${couponPart}${maturityPart}`.trim();
      universe.push({
        identifier: sec.identifier,
        identifierType: sec.identifierType,
        description,
        uuidHex: sec.uuidHex!,
        assetClass: sec.assetClass,
      });
    }
  }

  universeCache.set(cacheKey, { value: universe, fetchedAt: Date.now() });
  return universe;
}

/**
 * US-417: every stored version of the security with this hyphenated UUID,
 * mapped by securityDataOf. Asks Security/GetByIds for the UUID list
 * (QuerySecurityRequestProto.uuids), over the same broker channel as
 * FetchSecurity. Rejects when the broker call fails or a row can't be
 * mapped, so a caller can tell "unavailable" from "not found" ([]).
 */
export async function FetchSecurityByUuid(
  uuidStr: string,
  apiKey?: string
): Promise<securityData[]> {
  const versions = await versionsByUuid(uuidStr, apiKey);
  return versions.map((v) => v.security);
}

async function versionsByUuid(
  uuidStr: string,
  apiKey?: string
): Promise<{ security: securityData; proto: SecurityProto }[]> {
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  request.addUuids(new UUID(UUID.fromString(uuidStr)).toUUIDProto());
  // US-419: GetByIds, not Search: the live Search ignores `uuids` and
  // streams every security, so the page showed whichever was newest.
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const protos = await new Promise<SecurityProto[]>((resolve, reject) =>
    client.getByIds(request, (err: any, response: any) =>
      err ? reject(err) : resolve(response.getSecurityResponseList())
    )
  );
  return protos.map((proto) => ({
    security: securityDataOf(Security.create(proto)),
    proto,
  }));
}

/**
 * US-417/US-419: the security for /data/securities/<uuid>: the latest
 * stored version by as-of, as the page's display row and the SecurityProto
 * it came from, from one lookup. Undefined when no security has that UUID;
 * rejects when the broker call fails.
 */
export async function fetchSecurityVersion(
  uuidStr: string,
  apiKey?: string
): Promise<{ security: securityData; proto: SecurityProto } | undefined> {
  const versions = await versionsByUuid(uuidStr, apiKey);
  return versions.reduce<
    { security: securityData; proto: SecurityProto } | undefined
  >(
    (latest, v) =>
      !latest || v.security.asOf >= latest.security.asOf ? v : latest,
    undefined
  );
}

/**
 * The raw SecurityProto for one CUSIP, as the calculators send it to
 * valuation-service. Throws when no security matches.
 */
export async function FetchSecurityProtoByCusip(
  cusip: string,
  apiKey?: string
): Promise<SecurityProto> {
  const results = await searchByIdentifier(
    IdentifierTypeProto.CUSIP,
    cusip,
    apiKey
  );
  if (results.length === 0) {
    throw new Error(`No security found for CUSIP: ${cusip}`);
  }
  return results[0];
}

/**
 * US-334: the raw SecurityProto for one identifier of any type (e.g. the
 * EXCH_TICKER "SPY"). Throws, naming the type, when no security matches.
 */
export async function FetchSecurityProtoByIdentifier(
  type: IdentifierTypeProto,
  value: string,
  apiKey?: string
): Promise<SecurityProto> {
  const results = await searchByIdentifier(type, value, apiKey);
  if (results.length === 0) {
    const typeName =
      Object.entries(IdentifierTypeProto).find(([, v]) => v === type)?.[0] ??
      String(type);
    throw new Error(`No security found for ${typeName}: ${value}`);
  }
  return results[0];
}

async function searchByIdentifier(
  type: IdentifierTypeProto,
  value: string,
  apiKey?: string
): Promise<SecurityProto[]> {
  const filter = new PositionFilter();
  const identifierProto = new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value.trim());
  filter.addObjectFilter(
    FieldProto.IDENTIFIER,
    new Identifier(identifierProto)
  );

  const searchRequest = new QuerySecurityRequestProto();
  stampOwn(searchRequest);
  searchRequest.setAsOf(ZonedDateTime.now().toProto());
  searchRequest.setSearchSecurityInput(filter.toProto());
  return streamSearch(searchRequest, apiKey);
}

function streamSearch(
  searchRequest: QuerySecurityRequestProto,
  apiKey?: string
): Promise<SecurityProto[]> {
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });

  return new Promise<SecurityProto[]>((resolve, reject) => {
    const list: SecurityProto[] = [];
    const stream = client.search(searchRequest);
    stream.on("data", (response: any) => {
      response
        .getSecurityResponseList()
        .forEach((proto: any) => list.push(proto));
    });
    stream.on("end", () => resolve(list));
    stream.on("error", (err: any) => reject(err));
  });
}
