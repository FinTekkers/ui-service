/**
 * US-471: create an option through the broker (Security/ValidateCreateOrUpdate,
 * then Security/CreateOrUpdate), with the caller's key.
 *
 * The UI checks no option rule: the ledger runs ledger-models' rules (LS-327,
 * LM-685) and every violation it returns is passed back as sent, field and
 * message. The OSI identifier is ledger-models' buildOsiSymbol of the terms.
 * The only lookups are existence ones: the underlier by its ticker, and the
 * ledger's USD cash security for the settlement currency.
 */
import grpc from "@grpc/grpc-js";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import create_request_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/security/create_security_request_pb.js";
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import type { SecurityProto as SecurityProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { SummaryProto } from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb";
import { buildOsiSymbol } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";
import { assetClassOf } from "@fintekkers/ledger-models/node/wrappers/models/security/product_hierarchy";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { getServiceConnection } from "$lib/grpc-auth";
import { FetchSecurityProtoByIdentifier } from "$lib/security";
import { optionDetailsOf, type OptionFormInput } from "$lib/optionForm";

const { CreateSecurityRequestProto } = create_request_pkg;
const { SecurityProto } = security_pkg;
const { IdentifierProto } = identifier_pkg;

/** One ledger violation, as sent. field is "" when the ledger names none. */
export type Violation = { field: string; message: string };

export type CreateOptionResult =
  | { ok: true; uuid: string }
  | { ok: false; status: 422; violations: Violation[] }
  | { ok: false; status: 404 | 409 | 422 | 502; error: string };

/**
 * Every error in a ledger SummaryProto, as sent: each field violation's
 * field and message, or, for an error with none, its message for the user.
 */
export function violationsOf(summary: SummaryProto | undefined): Violation[] {
  if (!summary) return [];
  return summary.getErrorsList().flatMap((error) => {
    const violations = error.getViolationsList();
    if (violations.length > 0) {
      return violations.map((v) => ({
        field: v.getField(),
        message: v.getMessage(),
      }));
    }
    const detail = error.getDetail();
    const message =
      detail?.getMessageForUser() || detail?.getMessageForDeveloper() || "";
    return message ? [{ field: "", message }] : [];
  });
}

/** The ledger security with this identifier, or null when there is none. */
async function lookup(
  type: IdentifierTypeProto,
  value: string,
  apiKey?: string
): Promise<SecurityProtoType | null> {
  try {
    return await FetchSecurityProtoByIdentifier(type, value, apiKey);
  } catch (e: any) {
    // FetchSecurityProtoByIdentifier throws a plain Error for no match; a
    // gRPC failure carries a code.
    if (e?.code === undefined && /^No security found/.test(e?.message ?? "")) {
      return null;
    }
    throw e;
  }
}

/**
 * The option SecurityProto the form describes. Product type and the terms
 * are as typed (unset when unreadable); the underlier and USD, when found,
 * are linked. The OSI identifier is added only when ledger-models can build
 * one; otherwise the ledger names the terms that stop it.
 */
export function optionSecurityOf(
  input: OptionFormInput,
  underlier: SecurityProtoType | null,
  usd: SecurityProtoType | null
): SecurityProtoType {
  const asOf = ZonedDateTime.now();
  const option = optionDetailsOf(input);
  if (underlier) {
    const id = underlier.getUuid();
    if (id) {
      option.setUnderlier(
        Security.linkOf(UUID.fromU8Array(id.getRawUuid_asU8()), asOf)
      );
    }
    option.setUnderlierProductType(underlier.getProductType());
  }
  const security = new SecurityProto().setOptionDetails(option);
  if (
    Object.prototype.hasOwnProperty.call(ProductTypeProto, input.productType)
  ) {
    security.setProductType(
      ProductTypeProto[input.productType as keyof typeof ProductTypeProto]
    );
    const assetClass = assetClassOf(input.productType);
    if (assetClass) security.setAssetClass(assetClass);
  }
  const osi = buildOsiSymbol(option);
  if (osi !== undefined) {
    security.addIdentifiers(
      new IdentifierProto()
        .setIdentifierType(IdentifierTypeProto.OSI)
        .setIdentifierValue(osi)
    );
  }
  if (usd) security.setSettlementCurrency(usd);
  stampOwn(security);
  security.setUuid(UUID.random().toUUIDProto());
  security.setAsOf(asOf.toProto());
  return security;
}

function client(apiKey?: string): any {
  const conn = getServiceConnection(apiKey);
  return new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
}

function call<T>(
  method: string,
  request: unknown,
  apiKey?: string
): Promise<T> {
  return new Promise((resolve, reject) =>
    client(apiKey)[method](request, (err: any, response: T) =>
      err ? reject(err) : resolve(response)
    )
  );
}

/** A gRPC failure's status for the form, with its text as sent. */
function grpcFailure(e: any): CreateOptionResult {
  const error = e?.details || e?.message || String(e);
  const status =
    e?.code === grpc.status.ALREADY_EXISTS
      ? 409
      : e?.code === grpc.status.INVALID_ARGUMENT
      ? 422
      : 502;
  return { ok: false, status, error };
}

/**
 * Validates, then creates, the option. A refusal returns the ledger's
 * violations; a missing underlier is a 404; any other broker failure
 * returns its text.
 */
export async function createOption(
  input: OptionFormInput,
  apiKey?: string
): Promise<CreateOptionResult> {
  let underlier: SecurityProtoType | null = null;
  let usd: SecurityProtoType | null = null;
  try {
    // An empty underlier is not looked up: the ledger names it.
    if (input.underlier !== "") {
      underlier = await lookup(
        IdentifierTypeProto.EXCH_TICKER,
        input.underlier,
        apiKey
      );
      if (!underlier) {
        return {
          ok: false,
          status: 404,
          error: `Underlier ${input.underlier} not found`,
        };
      }
    }
    usd = await lookup(IdentifierTypeProto.CASH, "USD", apiKey);
  } catch (e) {
    return grpcFailure(e);
  }

  const request = new CreateSecurityRequestProto();
  stampOwn(request);
  request.setSecurityInput(optionSecurityOf(input, underlier, usd));
  try {
    const summary = await call<SummaryProto>(
      "validateCreateOrUpdate",
      request,
      apiKey
    );
    const violations = violationsOf(summary);
    if (violations.length > 0) return { ok: false, status: 422, violations };
    const response = await call<any>("createOrUpdate", request, apiKey);
    const id =
      response?.getSecurityResponse?.()?.getUuid() ??
      request.getSecurityInput()!.getUuid()!;
    return {
      ok: true,
      uuid: UUID.fromU8Array(id.getRawUuid_asU8()).toString(),
    };
  } catch (e) {
    return grpcFailure(e);
  }
}
