import { FetchSecurity, FetchSecurityUniverse } from "$lib/security";
import type { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import {
  PriceHistoryIncompleteError,
  asOfMillis,
  createPriceSearch,
  priceValueOf,
  readAllPrices,
} from "$lib/server/closes";
import {
  fetchCloseSeries,
  parseCloseView,
  type CloseView,
} from "$lib/server/price-series";
import { CORPORATE_ACTION_TYPES } from "$lib/securityExtras";
import {
  priceEventsFamily,
  priceEventsFor,
  type PriceEventsInput,
} from "$lib/server/price-events";
import grpc from "@grpc/grpc-js";

const { FieldProto } = field_pkg;

interface PriceEntry {
  date: string;
  price: number;
  asOfMs: number;
}

const VALID_TYPES = new Set(["cusip", "ticker", "isin", "series"]);

function parseIdentifierType(raw: string | null): string {
  const v = (raw ?? "").toLowerCase();
  if (v === "ticker") return "EXCH_TICKER";
  if (v === "isin") return "ISIN";
  if (v === "series") return "SERIES_ID";
  return "CUSIP";
}

function uuidHexToString(uuidHex: string): string {
  const uuidProto = UUIDProto.deserializeBinary(
    new Uint8Array(Buffer.from(uuidHex, "hex"))
  );
  const rawBytes = uuidProto.getRawUuid_asU8();
  const uuidStr = Array.from(rawBytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `${uuidStr.slice(0, 8)}-${uuidStr.slice(8, 12)}-${uuidStr.slice(
    12,
    16
  )}-${uuidStr.slice(16, 20)}-${uuidStr.slice(20)}`;
}

/**
 * US-525: the price axis unit for one security's page. Display text only:
 * it labels the closes the page already shows ("USD a share" for a stock's
 * GetPriceSeries closes, "per 100 par" for a bond's stored prices, "index
 * level" for an index or series, "price" otherwise). No new request: the
 * loader already reads the security. The owner ruled no shared
 * ledger-models helper is needed yet.
 */
function priceUnitFor(
  productType: string | undefined,
  fixedIncome: boolean
): string {
  if (
    productType &&
    (CORPORATE_ACTION_TYPES as readonly string[]).includes(productType)
  ) {
    return "USD a share";
  }
  if (fixedIncome) return "per 100 par";
  if (
    productType &&
    (productType.includes("INDEX") || productType.endsWith("SERIES"))
  ) {
    return "index level";
  }
  return "price";
}

/** @type {import('../../../../../.svelte-kit/types/src/routes').PageServerLoad} */
// Default landing view when no identifier is in the URL. Sidesteps is_link
// resolution on a no-filter price scan (PriceProto returns link-stub securities,
// so a "Latest Prices" table can't show real identifiers without an extra
// resolution round-trip per UUID — see second-brain#196). Defaulting to a known
// security keeps the same shape as the cpi_index page: identity is known up
// front, prices are fetched by UUID.
const DEFAULT_IDENTIFIER = "AAPL";
const DEFAULT_IDENTIFIER_TYPE = "ticker";

export async function load({ locals, request }) {
  const searchParams = new URLSearchParams(request.url.split("?")[1]);

  // URL contract: ?type=cusip|ticker|isin|series&id=<value>
  // Legacy alias:  ?cusip=<value> → treated as type=cusip&id=<value>
  // No args:       defaults to type=ticker&id=AAPL.
  // Source text asserted by src/tests/prices-default.test.ts.
  // prettier-ignore
  let typeRaw = searchParams.get('type');
  // Source text asserted by src/tests/prices-default.test.ts.
  // prettier-ignore
  let identifierValue = (searchParams.get('id') ?? '').trim();
  // Source text asserted by src/tests/prices-default.test.ts.
  // prettier-ignore
  const legacyCusip = (searchParams.get('cusip') ?? '').trim();
  if (!identifierValue && legacyCusip) {
    identifierValue = legacyCusip;
    if (!typeRaw) typeRaw = "cusip";
  }
  if (!identifierValue) {
    identifierValue = DEFAULT_IDENTIFIER;
    typeRaw = DEFAULT_IDENTIFIER_TYPE;
  }
  const identifierType = parseIdentifierType(typeRaw);
  const identifierTypeUrl = VALID_TYPES.has((typeRaw ?? "").toLowerCase())
    ? (typeRaw as string).toLowerCase()
    : "cusip";

  // Streamed promise — universe loads in parallel, page paints without waiting.
  const universe = FetchSecurityUniverse(locals.user?.apiKey).catch((e) => {
    console.error("Failed to load security universe:", e);
    return [];
  });

  let prices: PriceEntry[] = [];
  let securityDescription = "";
  let priceError = "";
  let priceUnit = "price";
  // US-450: stocks and ETFs show GetPriceSeries closes, split-adjusted
  // unless ?view=as-traded. Other securities have no view and no switch.
  const requestedView = parseCloseView(searchParams.get("view"));
  let view: CloseView | null = null;
  // US-460: what the streamed events read needs, once the prices are in.
  let eventsInput: PriceEventsInput | null = null;
  let oldest: PriceEventsInput["oldest"] = null;

  try {
    const matches = await FetchSecurity(
      null,
      null,
      identifierValue,
      identifierType,
      undefined,
      undefined,
      locals.user?.apiKey
    );

    const sec = matches.find((s) => s.uuidHex);
    if (!sec) {
      const typeLabel =
        identifierType === "EXCH_TICKER"
          ? "Ticker"
          : identifierType === "SERIES_ID"
          ? "Series ID"
          : identifierType;
      priceError = `${typeLabel} ${identifierValue} not found`;
    } else {
      const couponPart = sec.couponRate ? ` ${sec.couponRate}%` : "";
      const maturityPart = sec.maturityDate ? ` ${sec.maturityDate}` : "";
      securityDescription =
        `${sec.identifier} — ${sec.issuerName}${couponPart}${maturityPart}`.trim();
      priceUnit = priceUnitFor(
        sec.productType,
        sec.cards?.fixedIncome ?? false
      );

      if (CORPORATE_ACTION_TYPES.includes(sec.productType)) {
        view = requestedView;
        prices = await readCloseSeries(
          uuidHexToString(sec.uuidHex!),
          view,
          identifierValue,
          locals.user?.apiKey
        );
      } else {
        const filter = new PositionFilter();
        // Wrapper's addObjectFilter signature is too narrow (declares
        // only Identifier); runtime accepts UUID for SECURITY_ID filters.
        // Cast preserves runtime behavior; signature widening is upstream.
        filter.addObjectFilter(
          FieldProto.SECURITY_ID,
          new UUID(
            UUID.fromString(uuidHexToString(sec.uuidHex!))
          ) as unknown as Identifier
        );

        // US-350: every stored price, not the service's default 1,000; a
        // read cut short throws PriceHistoryIncompleteError.
        const rawPrices = await readAllPrices(
          createPriceSearch(locals.user?.apiKey),
          filter.toProto(),
          new Date()
        );
        prices = rawPrices
          .map((p) => {
            const asOfMs = asOfMillis(p);
            // US-413: the market value (bid/ask mid first), as the curves read it.
            const value = priceValueOf(p);
            // US-460: the oldest row's value as read, for the coupon dates.
            if (!oldest || asOfMs < oldest.asOfMs) oldest = { value, asOfMs };
            return {
              date: new Date(asOfMs).toISOString().slice(0, 10),
              price: Number(value),
              asOfMs,
            };
          })
          .sort((a, b) => b.asOfMs - a.asOfMs);
      }
      eventsInput = {
        securityId: uuidHexToString(sec.uuidHex!),
        productType: sec.productType,
        fixedIncome: sec.cards?.fixedIncome ?? false,
        oldest,
        range: { from: "", to: "" },
        view,
        today: new Date().toISOString().slice(0, 10),
      };
    }
  } catch (e: any) {
    priceError = e.details ?? e.message ?? "Failed to fetch prices";
    // US-450: a failed series shows its own message, never stored rows.
    if (e instanceof CloseSeriesError) {
      prices = [];
      priceError = e.message;
    }
    // Never a silently short list: say the history is incomplete, no rows.
    if (e instanceof PriceHistoryIncompleteError) {
      prices = [];
      priceError = `Price history incomplete: ${e.message}`;
    }
    console.error("Price fetch error:", priceError);
  }

  // US-460: dividends and splits, or coupon dates, as a streamed promise
  // that never rejects; null (nothing shown) for other securities.
  let events: ReturnType<typeof priceEventsFor> | null = null;
  if (
    eventsInput &&
    prices.length > 0 &&
    !priceError &&
    priceEventsFamily(eventsInput)
  ) {
    eventsInput.range = {
      from: prices[prices.length - 1].date,
      to: prices[0].date,
    };
    events = priceEventsFor(eventsInput, locals.user?.apiKey);
  }

  return {
    universe, // un-awaited Promise — streamed
    // US-460: nested, so it streams: SvelteKit 1 awaits a top-level
    // promise before the page is sent.
    streamed: { events },
    prices,
    selectedIdentifier: identifierValue,
    selectedIdentifierType: identifierTypeUrl,
    securityDescription,
    priceError,
    priceUnit,
    // US-450: the view showing, or null with no switch for non-equities.
    view,
    viewSwitch: view !== null,
    user: locals.user,
  };
}

/** A GetPriceSeries read that failed, its message ready for the page. */
class CloseSeriesError extends Error {}

/**
 * US-450: one view of a stock's closes from GetPriceSeries, newest first,
 * values as sent. NOT_FOUND (no closes in the range) and every other
 * failure throw CloseSeriesError: never a fallback to Price.Search.
 */
async function readCloseSeries(
  securityId: string,
  view: CloseView,
  identifier: string,
  apiKey: string | undefined
): Promise<PriceEntry[]> {
  try {
    const closes = await fetchCloseSeries(securityId, view, apiKey ?? "");
    return closes
      .map((c) => ({
        date: c.date,
        price: c.close,
        asOfMs: Date.parse(c.date),
      }))
      .sort((a, b) => b.asOfMs - a.asOfMs);
  } catch (e: any) {
    if (e?.code === grpc.status.NOT_FOUND) {
      throw new CloseSeriesError(`No ${view} closes for ${identifier}`);
    }
    throw new CloseSeriesError(
      `Couldn't load ${view} closes for ${identifier}: ${
        e?.details ?? e?.message ?? "GetPriceSeries failed"
      }`
    );
  }
}
