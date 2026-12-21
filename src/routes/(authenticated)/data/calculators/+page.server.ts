import {
  RunValuation,
  RunTipsValuation,
  RunFrnValuation,
  LookupCurrentCpi,
} from "$lib/valuation";
import type {
  BondCalculatorInputs,
  TipsCalculatorInputs,
  FrnCalculatorInputs,
} from "$lib/valuation";
import { FetchSecurity } from "$lib/security";
import {
  currentCpiFromLookup,
  fetchCpiReadings,
  parseSettlementDate,
  type CurrentCpiState,
} from "$lib/cpi";

type SecurityItem = {
  cusip: string;
  issuerName: string;
  couponRate?: string;
  maturityDate: string;
  // #266: TIPS-only — auto-populates the Reference CPI input on CUSIP
  // pick. Undefined for non-TIPS items.
  baseCpi?: string;
};

/** @type {import('../../../../../.svelte-kit/types/src/routes').PageServerLoad} */
export async function load({ locals, request }) {
  const apiKey = locals.user?.apiKey;
  const searchParams = new URLSearchParams(request.url.split("?")[1]);

  // Stream securities in the background — page renders immediately,
  // autocomplete dropdowns populate when the fetch completes.
  // US-237: search by issuer=US Government only. The asset_class=RATES
  // search returns 0, because ledger-service's Java bond model reports
  // every bond's asset class as "Fixed Income" to the filter
  // (https://github.com/FinTekkers/ledger-models/issues/361). Restore
  // "RATES" here once ledger-service runs a ledger-models with that fix.
  // The split below sorts bonds, TIPS and FRNs by productType.
  const securitiesPromise = FetchSecurity(
    null,
    "US Government",
    undefined,
    undefined,
    undefined,
    undefined,
    apiKey
  )
    .then((allSecurities) => {
      const today = new Date().toISOString().slice(0, 10).replace(/-/g, "/");
      const bondSecurities: SecurityItem[] = [];
      const tipsSecurities: SecurityItem[] = [];
      const frnSecurities: SecurityItem[] = [];

      for (const s of allSecurities) {
        if (s.maturityDate < today) continue;
        const item: SecurityItem = {
          cusip: s.cusip,
          issuerName: s.issuerName,
          couponRate: s.couponRate,
          maturityDate: s.maturityDate,
          baseCpi: s.baseCpi,
        };
        // M5 / #260: dispatch by productType *name* (proto enum name
        // string) so we don't have to import ProductTypeProto here.
        // Floating-rate notes are 'TREASURY_FRN' in the v0.2.1 product registry.
        if (s.productType === "TIPS") tipsSecurities.push(item);
        else if (s.productType === "TREASURY_FRN") frnSecurities.push(item);
        else bondSecurities.push(item);
      }
      return { bondSecurities, tipsSecurities, frnSecurities };
    })
    .catch((e) => {
      console.error("Failed to load securities for autocomplete:", e);
      return {
        bondSecurities: [] as SecurityItem[],
        tipsSecurities: [] as SecurityItem[],
        frnSecurities: [] as SecurityItem[],
      };
    });

  const tab = searchParams.get("tab");
  const emptyResults = {
    result: null,
    tipsResult: null,
    frnResult: null,
    tipsCpi: null as CurrentCpiState | null,
  };

  // --- TIPS Calculator ---
  if (tab === "tips") {
    const tipsMode = searchParams.get("tipsMode") as "cusip" | "manual" | null;
    const tipsPrice = searchParams.get("tipsPrice");
    const settlementDate = searchParams.get("settlementDate") ?? undefined;
    const tipsCusip = searchParams.get("tipsCusip") ?? undefined;

    // US-229: in CUSIP mode, Current CPI comes from the price service's
    // CPI-U readings for the settlement date, unless the user typed one
    // (currentCpiSource=manual), which is never looked up or overwritten.
    let tipsCpi: CurrentCpiState | null = null;
    if (
      tipsMode === "cusip" &&
      tipsCusip?.trim() &&
      settlementDate &&
      parseSettlementDate(settlementDate) &&
      searchParams.get("currentCpiSource") !== "manual"
    ) {
      tipsCpi = currentCpiFromLookup(
        settlementDate,
        await fetchCpiReadings(settlementDate, apiKey)
      );
    }

    if (!tipsMode || !tipsPrice) {
      return {
        ...emptyResults,
        tipsCpi,
        streamed: { securities: securitiesPromise },
        activeTab: "tips",
        user: locals.user,
      };
    }

    const tipsInputs: TipsCalculatorInputs = {
      mode: tipsMode,
      price: tipsPrice,
      currentCpi: searchParams.get("currentCpi") ?? undefined,
      cpiReadings: tipsCpi?.readings,
      settlementDate,
      cusip: tipsCusip,
      faceValue: searchParams.get("tipsFaceValue") ?? undefined,
      realCouponRate: searchParams.get("realCouponRate") ?? undefined,
      couponFrequency:
        (searchParams.get(
          "tipsCouponFrequency"
        ) as TipsCalculatorInputs["couponFrequency"]) ?? undefined,
      referenceCpi: searchParams.get("referenceCpi") ?? undefined,
      issueDate: searchParams.get("tipsIssueDate") ?? undefined,
      maturityDate: searchParams.get("tipsMaturityDate") ?? undefined,
    };

    // Preview (cpiPreview=1): only the REFERENCE_CPI for the field, no
    // results. valuation-service needs clean_price, so the widget asks
    // for it only once Price is filled in.
    if (searchParams.get("cpiPreview") === "1") {
      if (tipsCpi?.source === "price-service") {
        const preview = await LookupCurrentCpi(tipsInputs, apiKey);
        if (preview.value) tipsCpi.value = preview.value;
        else console.error("REFERENCE_CPI preview failed:", preview.error);
      }
      return {
        ...emptyResults,
        tipsCpi,
        streamed: { securities: securitiesPromise },
        activeTab: "tips",
        user: locals.user,
      };
    }

    const tipsResult = await RunTipsValuation(tipsInputs, apiKey);
    if (tipsCpi?.source === "price-service" && tipsResult.referenceCpi) {
      tipsCpi.value = tipsResult.referenceCpi;
    }
    return {
      ...emptyResults,
      tipsResult,
      tipsCpi,
      streamed: { securities: securitiesPromise },
      activeTab: "tips",
      user: locals.user,
    };
  }

  // --- FRN Calculator ---
  if (tab === "frn") {
    const frnMode = searchParams.get("frnMode") as "cusip" | "manual" | null;

    if (!frnMode) {
      return {
        ...emptyResults,
        streamed: { securities: securitiesPromise },
        activeTab: "frn",
        user: locals.user,
      };
    }

    const frnInputs: FrnCalculatorInputs = {
      mode: frnMode,
      price: searchParams.get("frnPrice") ?? undefined,
      referenceRate: searchParams.get("referenceRate") ?? "",
      spread: searchParams.get("frnSpread") ?? "",
      cusip: searchParams.get("frnCusip") ?? undefined,
      faceValue: searchParams.get("frnFaceValue") ?? undefined,
      couponFrequency:
        (searchParams.get(
          "frnCouponFrequency"
        ) as FrnCalculatorInputs["couponFrequency"]) ?? undefined,
      maturityDate: searchParams.get("frnMaturityDate") ?? undefined,
      referenceRateIndex:
        (searchParams.get(
          "referenceRateIndex"
        ) as FrnCalculatorInputs["referenceRateIndex"]) ?? undefined,
    };

    const frnResult = await RunFrnValuation(frnInputs, apiKey);
    return {
      ...emptyResults,
      frnResult,
      streamed: { securities: securitiesPromise },
      activeTab: "frn",
      user: locals.user,
    };
  }

  // --- Bond Calculator ---
  const mode = searchParams.get("mode") as "cusip" | "manual" | null;
  const price = searchParams.get("price");
  // US-394: an MBS may be priced from a model yield, so a submitted form
  // (price present, even blank) is valued; a missing input is then the
  // valuation's error, never a default.
  const psaSpeed = searchParams.get("psaSpeed") ?? undefined;
  const modelYield = searchParams.get("modelYield") ?? undefined;

  if (!mode || (price === null && !modelYield)) {
    return {
      ...emptyResults,
      streamed: { securities: securitiesPromise },
      activeTab: "bond",
      user: locals.user,
    };
  }

  const inputs: BondCalculatorInputs = {
    mode,
    price: price ?? "",
    psaSpeed,
    modelYield,
    cusip: searchParams.get("cusip") ?? undefined,
    faceValue: searchParams.get("faceValue") ?? undefined,
    couponRate: searchParams.get("couponRate") ?? undefined,
    couponFrequency:
      (searchParams.get(
        "couponFrequency"
      ) as BondCalculatorInputs["couponFrequency"]) ?? undefined,
    issueDate: searchParams.get("issueDate") ?? undefined,
    maturityDate: searchParams.get("maturityDate") ?? undefined,
    issuerName: searchParams.get("issuerName") ?? undefined,
  };

  const result = await RunValuation(inputs, apiKey);
  return {
    ...emptyResults,
    result,
    streamed: { securities: securitiesPromise },
    activeTab: "bond",
    user: locals.user,
  };
}
