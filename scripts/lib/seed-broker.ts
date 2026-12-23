/**
 * US-447: the broker half both seeds share: per-call tenant metadata, the
 * stream and unary helpers, and the Security/Search requests. The e2e
 * seed's entry point (scripts/seed-e2e-tenant.ts) and the customer tenant
 * seed's deps (tenantSecurityDeps, below) build their calls from these.
 *
 * Every call carries its tenant explicitly. Nothing here reads
 * FINTEKKERS_TENANT or BROKER_HOST, and nothing prints the key.
 */
import grpc from "@grpc/grpc-js";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { CreateSecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/create_security_request_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js";
import { Identifier } from "@fintekkers/ledger-models/node/wrappers/models/security/identifier.js";
import { allAssetClasses } from "@fintekkers/ledger-models/node/wrappers/models/security/product_hierarchy.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types.js";
import { uuidHexOf, uuidProtoOf } from "./seed-securities";
import {
  PRODUCTION,
  type ListedIdentifier,
  type TenantSecurityConfig,
  type TenantSecurityDeps,
} from "./seed-tenant-securities";

const { FieldProto } = field_pkg;

// Security/Search rejects an empty filter, so the e2e seed reads the
// securities one asset class at a time: every code, plus the legacy labels
// some rows still carry (the same set as src/lib/security.ts's universe).
export const ASSET_CLASSES = [
  ...allAssetClasses(),
  "Fixed Income",
  "Equity",
  "Index",
  "Cash",
  "Currency",
];
// A whole asset class can exceed grpc-js's 4 MB default.
export const CHANNEL_OPTIONS = { "grpc.max_receive_message_length": -1 };

/** A call's metadata: its tenant, always explicit, and the key. */
export function metadata(tenant: string, apiKey: string): grpc.Metadata {
  const md = new grpc.Metadata();
  md.add("x-fintekkers-tenant", tenant);
  md.add("x-api-key", apiKey);
  return md;
}

export function collect<T, R>(
  stream: grpc.ClientReadableStream<R>,
  rows: (response: R) => T[]
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const out: T[] = [];
    stream.on("data", (response: R) => out.push(...rows(response)));
    stream.on("end", () => resolve(out));
    stream.on("error", reject);
  });
}

export function unary(
  call: (done: (error: grpc.ServiceError | null) => void) => void
): Promise<void> {
  return new Promise((resolve, reject) =>
    call((error) => (error ? reject(error) : resolve()))
  );
}

function searchRequest(
  filter: PositionFilter,
  asOf: Date
): QuerySecurityRequestProto {
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.from(asOf).toProto());
  request.setSearchSecurityInput(filter.toProto());
  return request;
}

/** The e2e seed's Security/Search: one asset class. */
export function assetClassSearchRequest(
  assetClass: string,
  asOf: Date
): QuerySecurityRequestProto {
  const filter = new PositionFilter();
  filter.addEqualsFilter(FieldProto.ASSET_CLASS, assetClass);
  return searchRequest(filter, asOf);
}

/** The customer seed's Security/Search: one IDENTIFIER equals filter, a
 * typed identifier (the ledger matches type and value; a bare string
 * value is an error there). */
export function identifierSearchRequest(
  identifier: ListedIdentifier,
  asOf: Date
): QuerySecurityRequestProto {
  const proto = new IdentifierProto()
    .setIdentifierType(identifier.type)
    .setIdentifierValue(identifier.value);
  const filter = new PositionFilter();
  filter.addObjectFilter(FieldProto.IDENTIFIER, new Identifier(proto));
  return searchRequest(filter, asOf);
}

/** The customer seed's broker calls: Security/Search as `production`, the
 * rest as the target tenant. No delete, no update path. */
export function tenantSecurityDeps({
  brokerUrl,
  apiKey,
  tenant,
  now,
}: TenantSecurityConfig): TenantSecurityDeps {
  const securities = new SecurityClient(
    brokerUrl,
    grpc.credentials.createInsecure(),
    CHANNEL_OPTIONS
  );
  const search = (as: string, identifier: ListedIdentifier) =>
    collect<SecurityProto, any>(
      securities.search(
        identifierSearchRequest(identifier, now()),
        metadata(as, apiKey)
      ),
      (response) => response.getSecurityResponseList()
    );
  return {
    liveSearch: (identifier) => search(PRODUCTION, identifier),
    targetSearch: (identifier) => search(tenant, identifier),
    targetHas: (uuids) => {
      const request = new QuerySecurityRequestProto();
      stampOwn(request);
      request.setAsOf(ZonedDateTime.from(now()).toProto());
      request.setUuidsList(uuids.map(uuidProtoOf));
      return new Promise<string[]>((resolve, reject) =>
        securities.getByIds(
          request,
          metadata(tenant, apiKey),
          (error, response) => {
            if (error) reject(error);
            else {
              resolve(
                response
                  .getSecurityResponseList()
                  .map((s) => uuidHexOf(s.getUuid()))
              );
            }
          }
        )
      );
    },
    create: (security) => {
      const request = new CreateSecurityRequestProto();
      stampOwn(request);
      request.setSecurityInput(security);
      return unary((done) =>
        securities.createOrUpdate(request, metadata(tenant, apiKey), done)
      );
    },
    close: () => securities.close(),
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
}
