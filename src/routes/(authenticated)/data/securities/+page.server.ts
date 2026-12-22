import { error, redirect } from "@sveltejs/kit";
import {
  FetchSecurity,
  IDENTIFIER_TYPE_NAMES,
  PRODUCT_TYPE_NAMES,
} from "$lib/security";
import {
  INSTRUMENT_TYPE_NAMES,
  ASSET_CLASS_NAMES,
} from "$lib/securityFilterTypes";
import { securityDeleteActions } from "$lib/server/securityDeleteActions";
import { securityExtras } from "$lib/server/security-extras";

// #306: no default for issuerName either. Same reasoning as the
// post-M5 (#260) drop of the 'Fixed Income' asset class default —
// hard-coded landing-view filters silently hide real data (here:
// every non-US-Government issuer, including all equities). Selecting
// nothing must mean "all issuers", consistent with assetClass /
// productType / every other dropdown on this page. Explicit
// `?issuerName=US Government` still works as before.

/** @type {import('../../../../../.svelte-kit/types/src/routes').PageServerLoad} */
export async function load({ locals, request }) {
  const searchParams = new URLSearchParams(request.url.split("?")[1]);
  // US-417: an old ?uuid= link opens the security's own page.
  const uuid = searchParams.get("uuid");
  if (uuid) {
    throw redirect(308, `/data/securities/${encodeURIComponent(uuid)}`);
  }
  // Accept both 'identifier' (new) and 'cusip' (old) param names during migration
  const identifier =
    searchParams.get("identifier") ?? searchParams.get("cusip");
  const rawIdType = searchParams.get("identifierType");
  // Phase 1 of second-brain#226: accept the full IdentifierTypeProto set.
  // US-277: a type outside the allowlist (including UNKNOWN_*) is a 400,
  // never a silent CUSIP search. An absent type stays undefined, so legacy
  // `?cusip=` URLs still search by CUSIP in FetchSecurity.
  if (rawIdType && !IDENTIFIER_TYPE_NAMES.includes(rawIdType)) {
    throw error(
      400,
      `Unknown identifier type: ${rawIdType}. Valid types: ${IDENTIFIER_TYPE_NAMES.join(
        ", "
      )}`
    );
  }
  const identifierType: string | undefined = rawIdType || undefined;
  const issueDate = searchParams.get("issueDate");
  // FetchSecurity accepts the full PositionFilterOperator set; the
  // wrapper's fromName (in $lib/security) is the only validator
  // (#229 review: no UI-side normalization).
  const issueDateOperator = searchParams.get("issueDateOperator") ?? undefined;
  // assetClass / issuerName are URL-driven. M5 / #260: asset class is
  // tree-aware — selecting an internal node (FIXED_INCOME) widens
  // server-side. The allowlist validates against the hierarchy tree
  // set (allAssetClasses()).
  const rawAssetClass = searchParams.get("assetClass");
  const assetClass: string | null =
    rawAssetClass && ASSET_CLASS_NAMES.includes(rawAssetClass)
      ? rawAssetClass
      : null;
  // #306: rawIssuerName === null means no issuer filter (all issuers),
  // matching the assetClass null-default behavior post-M5.
  const issuerName = searchParams.get("issuerName");

  // productType (M5 / #260: replaces ?securityType=). Post-filtered in
  // FetchSecurity since PositionFilter has no PRODUCT_TYPE today.
  // Allowlist sourced from product_hierarchy.activeProductTypes().
  const rawProductType = searchParams.get("productType");
  const productType: string | undefined =
    rawProductType && PRODUCT_TYPE_NAMES.includes(rawProductType)
      ? rawProductType
      : undefined;

  // instrumentType (NEW in M5 / #260) — CASH / DERIVATIVE /
  // REFERENCE_INDEX, sourced from product_hierarchy.allInstrumentTypes().
  // Post-filtered via hierarchy.json's per-leaf instrument_type mapping.
  const rawInstrumentType = searchParams.get("instrumentType");
  const instrumentType: string | undefined =
    rawInstrumentType && INSTRUMENT_TYPE_NAMES.includes(rawInstrumentType)
      ? rawInstrumentType
      : undefined;

  const security = await FetchSecurity(
    assetClass,
    issuerName || null,
    identifier || undefined,
    identifierType,
    issueDate || undefined,
    issueDateOperator,
    locals.user?.apiKey,
    productType,
    instrumentType
  );

  // US-418: a search that finds one security renders its detail, so it
  // gets the same extra sections as /data/securities/<uuid>.
  const extras =
    security.length === 1
      ? await securityExtras(security[0], locals.user?.apiKey)
      : {};

  return {
    security: security,
    user: locals.user,
    extras,
  };
}

export const actions = securityDeleteActions;
