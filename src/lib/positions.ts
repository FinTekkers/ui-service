//Models
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";

//Services
import { PositionClient } from "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js";

//Requests
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import type { QueryPositionResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb";

//Auth
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import type { MeasureProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb";
import type {
  PositionTypeProto,
  PositionViewProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb";

// Import FieldProto as both type and value
import pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
const { FieldProto } = pkg;
import type { FieldProto as FieldProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb";
import { pack } from "@fintekkers/ledger-models/node/wrappers/models/utils/serialization.util";
import { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
// PositionFilterOperator wrapper (ledger-models 0.1.135+) replaces the
// hand-rolled URL-string → proto-enum switch we used to do here. Static
// references like `EQUALS` go through the same `fromName` API so the
// wrapper stays the single mapping point.
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/wrappers/models/position/position_filter_operator";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import LinkResolver from "@fintekkers/ledger-models/node/wrappers/util/link-resolver";
import { marketPriceDecimal } from "@fintekkers/ledger-models/node/wrappers/models/price/Price";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
const { LookthroughLineKindProto } = position_pkg;
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import {
  measureReasonsOfPosition,
  pageMessages,
  warningsOfPosition,
} from "$lib/positionWarnings";
import { priceOfPosition } from "$lib/positionPrice";
import { optionOfPosition } from "$lib/positionOption";

export function searchPositions(
  request: ReturnType<QueryPositionRequest["toProto"]>,
  apiKey?: string
): Promise<Position[]> {
  return searchPositionsWithSummary(request, apiKey).then((r) => r.positions);
}

/**
 * US-393: searchPositions plus the page-level warning texts of every
 * streamed response (pageMessages), each text once.
 */
export function searchPositionsWithSummary(
  request: ReturnType<QueryPositionRequest["toProto"]>,
  apiKey?: string
): Promise<{ positions: Position[]; warnings: string[] }> {
  const conn = getServiceConnection(apiKey);
  const client = new PositionClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  const listPositions: Position[] = [];
  const warnings: string[] = [];
  const stream = client.search(request);
  return new Promise((resolve, reject) => {
    stream.on("data", (response: QueryPositionResponseProto) => {
      response
        .getPositionsList()
        .forEach((p) => listPositions.push(new Position(p)));
      for (const text of pageMessages(response)) {
        if (!warnings.includes(text)) warnings.push(text);
      }
    });
    stream.on("end", () => resolve({ positions: listPositions, warnings }));
    stream.on("error", (err) => reject(err));
  });
}

export async function FetchPosition(
  requestData: { fields: FieldProtoType[]; measures: MeasureProto[] },
  positionViewEnumValue: PositionViewProto,
  positionTypeEnumValue: PositionTypeProto,
  sortBy?: FieldProtoType,
  sortDirection: "asc" | "desc" = "asc",
  identifier?: string,
  tradeDate?: string,
  tradeDateOperator?: string,
  assetClass?: string,
  portfolioId?: string,
  apiKey?: string,
  identifierType?: string,
  // US-393: `lookthrough: true` sets QueryPositionRequestProto.lookthrough
  // (LM-587); otherwise the request is unchanged. `warnings`, when given,
  // receives the response's page-level warning texts. US-428:
  // `view: "strategy"` also asks for FieldProto.STRATEGY, so the page can
  // group rows by it; without it the request is unchanged. US-474:
  // `productType` (a ProductTypeProto name, e.g. "EQUITY_VANILLA") adds a
  // PRODUCT_TYPE EQUALS filter; without it the request is unchanged.
  opts: {
    lookthrough?: boolean;
    warnings?: string[];
    view?: "strategy";
    productType?: string;
  } = {}
): Promise<any> {
  const fields =
    opts.view === "strategy" &&
    !requestData.fields.includes(FieldProto.STRATEGY)
      ? [...requestData.fields, FieldProto.STRATEGY]
      : requestData.fields;
  // Add IDENTIFIER filter if provided. identifierType defaults to CUSIP
  // for backward compat with the pre-#227 callers that only knew about
  // CUSIP. Passing an explicit type (EXCH_TICKER, ISIN, …) is supported
  // now that PositionSelect uses IdentifierFilter.
  const positionFilter = new PositionFilter();
  if (identifier && identifier.trim() !== "") {
    // Identifier.fromName (ledger-models 0.1.133+) constructs the
    // wrapper from a proto-enum name string; replaces the local
    // identifierTypeNameToProtoLocal switch + manual IdentifierProto
    // assembly we used to do here.
    const identifierObj = Identifier.fromName(
      identifierType ?? "CUSIP",
      identifier.trim()
    );
    positionFilter.addObjectFilter(FieldProto.IDENTIFIER, identifierObj);
  }

  // Add TRADE_DATE filter if provided. tradeDateOperator is the proto
  // enum name ('MORE_THAN' / 'LESS_THAN' / 'LESS_THAN_OR_EQUALS' per
  // #229); the wrapper resolves it to the numeric enum value.
  if (tradeDate && tradeDate.trim() !== "" && tradeDateOperator) {
    const tradeDateObj = new Date(tradeDate);
    const operator = PositionFilterOperator.fromName(tradeDateOperator);
    positionFilter.addFilter(FieldProto.TRADE_DATE, operator, tradeDateObj);
  }

  // Add ASSET_CLASS filter if provided.
  // Must use addFilter with fieldValue (not fieldValueString) so pack() wraps the
  // string in google.protobuf.StringValue and the entry is serialised as field_value_packed.
  if (assetClass && assetClass.trim() !== "") {
    positionFilter.addFilter(
      FieldProto.ASSET_CLASS,
      PositionFilterOperator.fromName("EQUALS"),
      assetClass.trim()
    );
  }

  // Add PRODUCT_TYPE filter if asked for, packed as a string like
  // ASSET_CLASS above.
  if (opts.productType && opts.productType.trim() !== "") {
    positionFilter.addFilter(
      FieldProto.PRODUCT_TYPE,
      PositionFilterOperator.fromName("EQUALS"),
      opts.productType.trim()
    );
  }

  // Add PORTFOLIO_ID filter if provided.
  // The ledger-service expects field_value_packed with UUIDProto, so we convert the
  // UUID string to a UUID wrapper object; pack() serialises it as UUIDProto in an Any.
  if (portfolioId && portfolioId.trim() !== "") {
    const portfolioUuid = new UUID(UUID.fromString(portfolioId.trim()));
    positionFilter.addFilter(
      FieldProto.PORTFOLIO_ID,
      PositionFilterOperator.fromName("EQUALS"),
      portfolioUuid
    );
  }

  const request = new QueryPositionRequest(
    positionFilter,
    positionTypeEnumValue,
    positionViewEnumValue,
    fields,
    requestData.measures,
    ZonedDateTime.now()
  );
  // The QueryPositionRequest wrapper has no look-through setter, so set it
  // on the generated proto. Built once: the search and the validation below
  // send the same request.
  const proto = request.toProto();
  if (opts.lookthrough === true) proto.setLookthrough(true);

  try {
    const { positions: results, warnings } = await searchPositionsWithSummary(
      proto,
      apiKey
    );
    opts.warnings?.push(...warnings);

    // Sort results if sortBy field is provided
    if (sortBy) {
      results.sort((a, b) => {
        try {
          const valueA = a.getFieldValue(sortBy);
          const valueB = b.getFieldValue(sortBy);

          // Handle null/undefined values
          if (valueA == null && valueB == null) return 0;
          if (valueA == null) return 1;
          if (valueB == null) return -1;

          let comparison = 0;

          // If values are dates or LocalDate objects, compare them
          if (valueA instanceof Date && valueB instanceof Date) {
            comparison = valueA.getTime() - valueB.getTime();
          }
          // If values have toEpochSecond method (LocalDate/ZonedDateTime)
          else if (
            typeof valueA.toEpochSecond === "function" &&
            typeof valueB.toEpochSecond === "function"
          ) {
            comparison = valueA.toEpochSecond() - valueB.toEpochSecond();
          }
          // Try numeric comparison
          else {
            const numA = Number(valueA);
            const numB = Number(valueB);
            if (!isNaN(numA) && !isNaN(numB)) {
              comparison = numA - numB;
            } else {
              // Fall back to string comparison
              comparison = String(valueA).localeCompare(String(valueB));
            }
          }

          // Reverse comparison if descending
          return sortDirection === "desc" ? -comparison : comparison;
        } catch (error) {
          // If getFieldValue fails, don't sort
          console.warn("Error getting field value for sorting:", error);
          return 0;
        }
      });
    }

    const processedResults = elementsToReturn(
      results,
      opts.lookthrough === true
    );
    if (opts.lookthrough === true) await nameEtfs(processedResults, apiKey);
    return processedResults;
  } catch (error) {
    try {
      const validateConn = getServiceConnection(apiKey);
      const validateClient = new PositionClient(
        validateConn.url,
        validateConn.credentials,
        {
          interceptors: validateConn.interceptors,
          ...validateConn.clientOptions,
        }
      );
      const summary = await new Promise<any>((resolve, reject) => {
        validateClient.validateQueryRequest(proto, (err: any, res: any) => {
          if (err) reject(err);
          else resolve(res);
        });
      });
      summary.getErrorsList().forEach((e: any) => {
        console.error(e.getDetail()?.getMessageForDeveloper());
      });
    } catch (_) {
      /* ignore validation errors */
    }

    console.error("Error fetching positions:", error);
    throw error;
  }
}

// US-405: each row also carries `rowId`, its PositionProto.warnings as
// RowWarnings (`warnings`) and the price its values used (`price`, null
// without a PRICE field). A measure the server left out stays unset, never 0.
// US-472: `reasons` says why, per MeasureProto value, when a warning names it.
// US-471: an option row also carries `option`, its terms and the ledger's
// status (optionOfPosition); other rows have no `option` key.
function elementsToReturn(results: Position[], lookthrough = false) {
  return results.map((element, index) => {
    const processedElement: any = {
      rowId: `p-${index}`,
      warnings: warningsOfPosition(element.proto),
      reasons: measureReasonsOfPosition(element.proto),
      price: priceOfPosition(element.proto, marketPriceDecimal),
    };
    const option = optionOfPosition(element.proto);
    if (option) processedElement.option = option;

    for (let field of element.getFields()) {
      let displayValue: any;
      try {
        displayValue = element.getFieldDisplay(field);
      } catch (error) {
        // getFieldDisplay can throw when optional fields (e.g. STRATEGY) are
        // null/unset on the position. Return null so the render layer can show
        // a graceful fallback (e.g. 'Unassigned') rather than crashing.
        console.warn(
          `Error getting field display for field ${field.getField()}:`,
          error
        );
        displayValue = null;
      }
      processedElement[field.getField()] = displayValue;
    }

    for (let measure of element.getMeasures()) {
      processedElement[measure.getMeasure()] = fromDecimalProto(
        measure.getMeasureDecimalValue()
      );
    }

    if (lookthrough) tagLookthrough(element, processedElement);

    return processedElement;
  });
}

/**
 * US-393: look-through tags on a row of a look-through request, read from
 * the server's PositionProto.lookthrough (LM-587). `_lineKind` is the
 * LookthroughLineKindProto name and `_via` the ETF's ticker; `_securityKey`
 * is the security's UUID when SECURITY or SECURITY_ID was requested, for
 * combine. Nothing here computes a value.
 */
function tagLookthrough(element: Position, row: Record<string, any>) {
  if (element.proto.hasLookthrough()) {
    const lookthrough = element.proto.getLookthrough()!;
    row._lineKind = enumName(
      LookthroughLineKindProto,
      lookthrough.getLineKind()
    );
    const via = lookthrough.getViaSecurity();
    const viaId = via?.getUuid();
    if (via?.getIsLink() && viaId) {
      // LS-261 sends the ETF as a link; nameEtfs resolves it.
      row._viaId = UUID.fromU8Array(viaId.getRawUuid_asU8()).toString();
    } else if (via) {
      row._via = tickerOf(via);
    }
  }
  for (const entry of element.getFields()) {
    try {
      if (entry.getField() === FieldProto.SECURITY) {
        const security = element.getField(entry);
        if (security instanceof Security) {
          row._securityKey = security.getID().toString();
        }
      } else if (entry.getField() === FieldProto.SECURITY_ID) {
        row._securityKey ??= element.getFieldDisplay(entry) || undefined;
      }
    } catch {
      // No key: the row is never combined.
    }
  }
}

/**
 * Names each linked ETF (`_viaId`) by its ticker, looking each one up once
 * through the broker. An ETF that can't be read is named "ETF".
 */
async function nameEtfs(rows: Record<string, any>[], apiKey?: string) {
  const ids = [...new Set(rows.map((r) => r._viaId).filter(Boolean))];
  if (ids.length === 0) return;
  // The default resolver has no API key, and the broker rejects keyless
  // calls (see $lib/transactions).
  const resolver = new LinkResolver({ apiKey });
  const names = new Map<string, string>();
  await Promise.all(
    ids.map(async (id: string) => {
      try {
        const etf = await resolver.getSecurity(new UUID(UUID.fromString(id)));
        names.set(id, tickerOf(etf.proto));
      } catch (error) {
        console.warn(`Could not resolve look-through ETF ${id}:`, error);
        names.set(id, "ETF");
      }
    })
  );
  for (const row of rows) {
    if (!row._viaId) continue;
    row._via = names.get(row._viaId) ?? "ETF";
    delete row._viaId;
  }
}

// jspb enums are plain name → number objects, with no reverse mapping.
function enumName(enumObject: object, value: number): string {
  for (const [name, v] of Object.entries(enumObject)) {
    if (v === value) return name;
  }
  return String(value);
}

/** The ETF's exchange ticker, else its first identifier, else "ETF". */
function tickerOf(via: SecurityProto): string {
  const { IdentifierTypeProto } = identifier_type_pkg;
  const ids = via.getIdentifiersList();
  const ticker = ids.find(
    (id) => id.getIdentifierType() === IdentifierTypeProto.EXCH_TICKER
  );
  return (ticker ?? ids[0])?.getIdentifierValue() || "ETF";
}
