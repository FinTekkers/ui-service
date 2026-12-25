/**
 * Probe-portfolio lifecycle for the portfolios e2e spec (US-211).
 *
 * The spec creates one `qa-221-probe-<timestamp>` portfolio per run and
 * must delete it again so e2e runs leave no ledger data behind. This
 * module holds every piece of that contract that can live outside
 * Playwright, so the vitest suite in `./probe-cleanup.test.ts` covers it
 * against a stubbed ledger:
 *
 * - `isProbeName` — anchored `qa-*-probe-*` full-name match. Only names
 *   that match end to end are ever deleted; `RandomPortfolio 0`,
 *   `qa-221-other` and `xqa-221-probe-y` never match.
 * - Age source — the portfolio `asOf` returned by `Search` is primary;
 *   the base36 `Date.now()` suffix in the name is the fallback. An entry
 *   with neither (e.g. `qa-221-probe-latest` with no usable timestamp) is
 *   skipped: never deleted, never a crash.
 * - `deleteProbe` — deletes one owned probe with the portfolio service
 *   `Delete` RPC. Refuses non-probe names and transaction-linked probes.
 * - `sweepStaleProbes` — deletes stale probes left behind by crashed runs.
 *
 * Every live call goes through the broker at `BROKER_URL` — the same path
 * the create uses — carrying the same `x-fintekkers-tenant` routing header
 * and `x-api-key` the app sends. Nothing here calls a backend service directly, touches
 * transactions or securities, or runs SQL.
 */

import grpc from "@grpc/grpc-js";
import { readFileSync } from "fs";

// US-436: scripts/checks/e2e.sh sets FT_BROKER_URL to its tenant proxy, so
// every probe goes through it with tenant `test`.
export const BROKER_URL = process.env.FT_BROKER_URL ?? "127.0.0.1:8085";
export const PROBE_RETENTION_MS = 3_600_000;

// Same routing header the app sends on every outbound gRPC call
// (src/lib/grpc-auth.ts `getServiceConnection`: the tenant
// interceptor). The broker uses it to pick the ledger-service URL,
// so the raw client here must send it too — otherwise the call may
// never reach the ledger the UI reads. Value mirrors
// `getTenantHeaderValue` (`FINTEKKERS_TENANT ?? "production"`); kept
// local so this module stays free of the `$lib` alias, which
// Playwright specs cannot resolve.
const TENANT_HEADER = "x-fintekkers-tenant";

function tenantValue(): string {
  return process.env.FINTEKKERS_TENANT ?? "production";
}

// The broker authenticates every call by this header (src/lib/grpc-auth.ts
// `getAuthenticatedInterceptor`); the app keeps the key in this cookie.
const API_KEY_HEADER = "x-api-key";
const API_KEY_COOKIE = "ft_api_key";

const PROBE_NAME_RE = /^qa-.+-probe-.+$/;
const PROBE_SUFFIX_RE = /^[0-9a-z]+$/i;
const PROBE_TIMESTAMP_SKEW_MS = 5 * 60 * 1000;
const PROBE_TIMESTAMP_MAX_AGE_MS = 400 * 24 * 60 * 60 * 1000;
const TRANSACTION_CHECK_LIMIT = 100;

export interface ProbePortfolio {
  name: string;
  asOfMs: number | null;
  uuidHex: string | null;
}

export interface ProbeEntry {
  name: string;
  asOfMs?: number | null;
}

export interface ProbeLedger {
  createOrUpdatePortfolio(name: string): Promise<void>;
  searchPortfolios(): Promise<ProbePortfolio[]>;
  hasLinkedTransactions(name: string): Promise<boolean>;
  deletePortfolio(name: string): Promise<void>;
}

export interface CleanupOptions {
  log?: (message: string) => void;
}

export interface SweepOptions extends CleanupOptions {
  nowMs?: number;
  retentionMs?: number;
}

function defaultLog(message: string): void {
  console.error(message);
}

export function isProbeName(name: unknown): name is string {
  return typeof name === "string" && PROBE_NAME_RE.test(name);
}

export function probeTimestampMs(
  name: string,
  nowMs: number = Date.now()
): number | null {
  if (typeof name !== "string") return null;
  const marker = "-probe-";
  const idx = name.lastIndexOf(marker);
  if (idx < 0) return null;
  const suffix = name.slice(idx + marker.length);
  if (!PROBE_SUFFIX_RE.test(suffix)) return null;
  const ts = parseInt(suffix, 36);
  if (!Number.isSafeInteger(ts) || ts <= 0) return null;
  if (ts > nowMs + PROBE_TIMESTAMP_SKEW_MS) return null;
  if (ts < nowMs - PROBE_TIMESTAMP_MAX_AGE_MS) return null;
  return ts;
}

export function probeAgeMs(
  name: string,
  asOfMs: number | null | undefined,
  nowMs: number = Date.now()
): number | null {
  if (
    typeof asOfMs === "number" &&
    Number.isFinite(asOfMs) &&
    asOfMs > 0 &&
    asOfMs <= nowMs + PROBE_TIMESTAMP_SKEW_MS
  ) {
    return nowMs - asOfMs;
  }
  const ts = probeTimestampMs(name, nowMs);
  return ts === null ? null : nowMs - ts;
}

export function isStaleProbe(
  portfolio: ProbeEntry,
  nowMs: number = Date.now(),
  retentionMs: number = PROBE_RETENTION_MS
): boolean {
  if (portfolio === null || portfolio === undefined) return false;
  if (!isProbeName(portfolio.name)) return false;
  const age = probeAgeMs(portfolio.name, portfolio.asOfMs ?? null, nowMs);
  return age !== null && age > retentionMs;
}

export function makeProbeName(nowMs: number = Date.now()): string {
  return `qa-221-probe-${nowMs.toString(36)}`;
}

export async function createProbe(
  ledger: ProbeLedger,
  name: string
): Promise<void> {
  if (!isProbeName(name)) {
    throw new Error(
      `probe-cleanup: refusing to create "${name}": not a qa-*-probe-* name`
    );
  }
  await ledger.createOrUpdatePortfolio(name);
}

async function isSafeToDelete(
  ledger: ProbeLedger,
  name: string,
  log: (message: string) => void
): Promise<boolean> {
  let linked: boolean;
  try {
    linked = await ledger.hasLinkedTransactions(name);
  } catch (err: any) {
    const detail = err?.message ?? String(err);
    log(
      `probe-cleanup: transaction check failed for "${name}" ` +
        `(${detail}); refusing to delete`
    );
    return false;
  }
  if (linked) {
    log(
      `probe-cleanup: refusing to delete "${name}": it has linked transactions`
    );
    return false;
  }
  return true;
}

export async function deleteProbe(
  ledger: ProbeLedger,
  name: string,
  options: CleanupOptions = {}
): Promise<void> {
  const log = options.log ?? defaultLog;
  if (!isProbeName(name)) {
    throw new Error(
      `probe-cleanup: refusing to delete "${name}": not a qa-*-probe-* portfolio`
    );
  }
  if (!(await isSafeToDelete(ledger, name, log))) {
    throw new Error(
      `probe-cleanup: refusing to delete "${name}": linked transactions ` +
        `are present or could not be ruled out`
    );
  }
  await ledger.deletePortfolio(name);
}

export async function sweepStaleProbes(
  ledger: ProbeLedger,
  options: SweepOptions = {}
): Promise<string[]> {
  const nowMs = options.nowMs ?? Date.now();
  const retentionMs = options.retentionMs ?? PROBE_RETENTION_MS;
  const log = options.log ?? defaultLog;
  const portfolios = await ledger.searchPortfolios();
  const stale = portfolios.filter((p) => isStaleProbe(p, nowMs, retentionMs));
  const deleted: string[] = [];
  const refused: string[] = [];
  for (const portfolio of stale) {
    if (await isSafeToDelete(ledger, portfolio.name, log)) {
      await ledger.deletePortfolio(portfolio.name);
      deleted.push(portfolio.name);
    } else {
      refused.push(portfolio.name);
    }
  }
  if (refused.length > 0) {
    throw new Error(
      `probe-cleanup: refused to delete ${refused.length} probe ` +
        `portfolio(s) with linked or unverifiable transactions: ` +
        refused.join(", ")
    );
  }
  return deleted;
}

// --- Live broker client (Playwright e2e only; stubbed in vitest) ---

type AnyModule = { [key: string]: any };

interface LedgerModules {
  PortfolioClient: any;
  QueryPortfolioRequestProto: any;
  CreatePortfolioRequestProto: any;
  PortfolioProto: any;
  TransactionClient: any;
  QueryTransactionRequestProto: any;
  DeleteRequestProto: any;
  EntityTypeProto: any;
  UUIDProto: any;
  PositionFilter: any;
  PositionFilterOperator: any;
  FieldProto: any;
  UUID: any;
  ZonedDateTime: any;
  stampOwn: any;
}

function pick(mod: AnyModule, name: string): any {
  const value = mod?.[name] ?? mod?.default?.[name];
  if (value === undefined || value === null) {
    throw new Error(
      `probe-cleanup: ledger-models module is missing export "${name}"`
    );
  }
  return value;
}

let cachedLedgerModules: LedgerModules | null = null;

async function ledgerModules(): Promise<LedgerModules> {
  if (cachedLedgerModules !== null) return cachedLedgerModules;
  // ESM dynamic-import-of-CJS quirk: the proto modules export named
  // bindings the linker doesn't always destructure, so go through
  // `default` / `module` shapes defensively (same pattern as the spec
  // this helper was extracted from).
  const portfolioGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/portfolio-service/portfolio_service_grpc_pb.js"
  );
  const portfolioQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/portfolio/query_portfolio_request_pb.js"
  );
  const portfolioCreate: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/portfolio/create_portfolio_request_pb.js"
  );
  const portfolioProto: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js"
  );
  const transactionGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js"
  );
  const transactionQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js"
  );
  const deleteProto: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/util/delete_request_pb.js"
  );
  const uuidProto: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js"
  );
  const filterMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js"
  );
  const operatorMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/position/position_filter_operator.js"
  );
  const fieldMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js"
  );
  const uuidMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/utils/uuid.js"
  );
  const datetimeMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js"
  );
  const objectTypesMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/util/object-types.js"
  );
  cachedLedgerModules = {
    PortfolioClient: pick(portfolioGrpc, "PortfolioClient"),
    QueryPortfolioRequestProto: pick(
      portfolioQuery,
      "QueryPortfolioRequestProto"
    ),
    CreatePortfolioRequestProto: pick(
      portfolioCreate,
      "CreatePortfolioRequestProto"
    ),
    PortfolioProto: pick(portfolioProto, "PortfolioProto"),
    TransactionClient: pick(transactionGrpc, "TransactionClient"),
    QueryTransactionRequestProto: pick(
      transactionQuery,
      "QueryTransactionRequestProto"
    ),
    DeleteRequestProto: pick(deleteProto, "DeleteRequestProto"),
    EntityTypeProto: pick(deleteProto, "EntityTypeProto"),
    UUIDProto: pick(uuidProto, "UUIDProto"),
    PositionFilter: pick(filterMod, "PositionFilter"),
    PositionFilterOperator: pick(operatorMod, "PositionFilterOperator"),
    FieldProto: fieldMod.FieldProto ?? fieldMod.default?.FieldProto,
    UUID: pick(uuidMod, "UUID"),
    ZonedDateTime: pick(datetimeMod, "ZonedDateTime"),
    stampOwn: pick(objectTypesMod, "stampOwn"),
  };
  if (!cachedLedgerModules.FieldProto) {
    throw new Error(
      'probe-cleanup: ledger-models module is missing export "FieldProto"'
    );
  }
  return cachedLedgerModules;
}

function asOfToMs(asOf: any): number | null {
  try {
    if (asOf === null || asOf === undefined) return null;
    if (typeof asOf.toDate === "function") {
      const time = asOf.toDate().getTime();
      return typeof time === "number" && Number.isFinite(time) ? time : null;
    }
    const parsed = Date.parse(String(asOf));
    return Number.isFinite(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function uuidHexOf(uuidProto: any): string | null {
  try {
    if (uuidProto === null || uuidProto === undefined) return null;
    return Buffer.from(uuidProto.serializeBinary()).toString("hex");
  } catch {
    return null;
  }
}

function grpcError(err: any): Error {
  return new Error(`${err.code}: ${err.details ?? err.message}`);
}

export function brokerMetadata(apiKey: string | undefined): grpc.Metadata {
  const metadata = new grpc.Metadata();
  metadata.add(TENANT_HEADER, tenantValue());
  // The broker rejects every ledger call without the caller's key.
  if (apiKey) metadata.add(API_KEY_HEADER, apiKey);
  return metadata;
}

async function grpcCreatePortfolio(
  brokerUrl: string,
  apiKey: string | undefined,
  name: string
): Promise<void> {
  const mods = await ledgerModules();
  const portfolio = new mods.PortfolioProto();
  mods.stampOwn(portfolio);
  portfolio.setAsOf(mods.ZonedDateTime.now().toProto());
  portfolio.setPortfolioName(name);
  portfolio.setUuid(mods.UUID.random().toUUIDProto());

  const req = new mods.CreatePortfolioRequestProto();
  mods.stampOwn(req);
  req.setCreatePortfolioInput(portfolio);

  const client = new mods.PortfolioClient(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  await new Promise<void>((resolve, reject) => {
    client.createOrUpdate(req, brokerMetadata(apiKey), (err: any) => {
      if (err) reject(grpcError(err));
      else resolve();
    });
  });
}

async function grpcSearchPortfolios(
  brokerUrl: string,
  apiKey: string | undefined
): Promise<ProbePortfolio[]> {
  const mods = await ledgerModules();
  const client = new mods.PortfolioClient(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  const req = new mods.QueryPortfolioRequestProto();
  mods.stampOwn(req);
  req.setAsOf(mods.ZonedDateTime.now().toProto());
  req.setSearchPortfolioInput(new mods.PositionFilter().toProto());

  const found: ProbePortfolio[] = [];
  await new Promise<void>((resolve, reject) => {
    const stream = client.search(req, brokerMetadata(apiKey));
    stream.on("data", (resp: any) => {
      const list = resp.getPortfolioResponseList?.() ?? [];
      for (const p of list) {
        try {
          found.push({
            name: p.getPortfolioName?.() ?? "",
            asOfMs: asOfToMs(p.getAsOf?.()),
            uuidHex: uuidHexOf(p.getUuid?.()),
          });
        } catch {
          // Skip one malformed row rather than failing the whole sweep
          // (same per-row guard as the portfolios page).
        }
      }
    });
    stream.on("end", () => resolve());
    stream.on("error", (err: any) => reject(grpcError(err)));
  });
  return found;
}

async function grpcHasLinkedTransactions(
  brokerUrl: string,
  apiKey: string | undefined,
  name: string
): Promise<boolean> {
  const mods = await ledgerModules();
  // By each same-named portfolio's UUID, not by PORTFOLIO_NAME: a name
  // filter makes the ledger resolve every transaction's portfolio, and one
  // transaction linking a deleted portfolio fails the whole search
  // (NOT_FOUND "unknown portfolio link", tenant test, 25 Dec 2026). Request
  // shape mirrors wrapper `TransactionService.searchTransaction`.
  const targets = (await grpcSearchPortfolios(brokerUrl, apiKey)).filter(
    (p) => p.name === name
  );
  let count = 0;
  for (const target of targets) {
    if (!target.uuidHex) {
      throw new Error(`portfolio "${name}" has no UUID`);
    }
    const uuid = mods.UUIDProto.deserializeBinary(
      new Uint8Array(Buffer.from(target.uuidHex, "hex"))
    );
    const filter = new mods.PositionFilter();
    filter.addFilter(
      mods.FieldProto.PORTFOLIO_ID,
      mods.PositionFilterOperator.fromName("EQUALS"),
      new mods.UUID(Array.from(uuid.getRawUuid_asU8()))
    );
    const req = new mods.QueryTransactionRequestProto();
    mods.stampOwn(req);
    req.setAsOf(mods.ZonedDateTime.now().toProto());
    req.setSearchTransactionInput(filter.toProto());
    req.setLimit(TRANSACTION_CHECK_LIMIT);

    const client = new mods.TransactionClient(
      brokerUrl,
      grpc.credentials.createInsecure()
    );
    await new Promise<void>((resolve, reject) => {
      const stream = client.search(req, brokerMetadata(apiKey));
      stream.on("data", (resp: any) => {
        count += resp.getTransactionResponseList?.()?.length ?? 0;
      });
      stream.on("end", () => resolve());
      stream.on("error", (err: any) => reject(grpcError(err)));
    });
  }
  return count > 0;
}

// --- Data preconditions for e2e skips (US-225) ---
//
// A spec whose assertions need ledger data the host may lack asks the
// ledger first, over the broker, and skips with a reason when the data is
// absent. The answer never comes from the page under test, so a UI bug that
// renders an empty grid still fails the spec. Any gRPC error (broker down,
// deadline) rejects: an outage fails the test, it never turns into a skip.

export const PRECONDITION_DEADLINE_MS = 5_000;

export interface PreconditionStream {
  on(event: string, listener: (arg: any) => void): unknown;
  cancel(): void;
}

/**
 * Resolves `true` on the first response carrying at least one row (and
 * cancels the stream: one row answers the question), `false` when the
 * stream ends without rows. Rejects on a stream error.
 */
export function streamHasRows(
  stream: PreconditionStream,
  rowsIn: (response: any) => number
): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    let settled = false;
    stream.on("data", (resp: any) => {
      if (settled || rowsIn(resp) === 0) return;
      settled = true;
      resolve(true);
      // The CANCELLED error this triggers arrives after we settled.
      stream.cancel();
    });
    stream.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(false);
    });
    stream.on("error", (err: any) => {
      if (settled) return;
      settled = true;
      reject(grpcError(err));
    });
  });
}

export interface TransactionPrecondition {
  /** `YYYY-MM-DD`: only count trades on or before this date. */
  tradeDateOnOrBefore?: string;
}

/**
 * Does the ledger hold any transaction /data/transactions would list? Same
 * filter as `FetchTransaction` in src/lib/transactions.ts (asset class
 * "Fixed Income", plus the optional trade-date bound the page's
 * `?tradeDate=…&tradeDateOperator=LESS_THAN_OR_EQUALS` applies).
 */
export async function ledgerHasTransactions(
  brokerUrl: string = BROKER_URL,
  apiKey?: string,
  options: TransactionPrecondition = {}
): Promise<boolean> {
  const mods = await ledgerModules();
  const client = new mods.TransactionClient(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  const filter = new mods.PositionFilter();
  filter.addEqualsFilter(mods.FieldProto.ASSET_CLASS, "Fixed Income");
  if (options.tradeDateOnOrBefore) {
    filter.addFilter(
      mods.FieldProto.TRADE_DATE,
      mods.PositionFilterOperator.fromName("LESS_THAN_OR_EQUALS"),
      new Date(options.tradeDateOnOrBefore)
    );
  }
  const req = new mods.QueryTransactionRequestProto();
  mods.stampOwn(req);
  req.setAsOf(mods.ZonedDateTime.now().toProto());
  req.setSearchTransactionInput(filter.toProto());
  req.setLimit(1);
  try {
    return await streamHasRows(
      client.search(req, brokerMetadata(apiKey), {
        deadline: Date.now() + PRECONDITION_DEADLINE_MS,
      }),
      (resp: any) => resp.getTransactionResponseList?.()?.length ?? 0
    );
  } finally {
    client.close();
  }
}

/**
 * Does the price service hold any close for the security with this
 * exchange ticker? Same two calls as the homepage chart
 * (src/lib/server/homepage-chart.ts, US-250): one security search by
 * EXCH_TICKER, then one price search by SECURITY_ID. False when the ticker
 * is unknown or has no prices. US-419: `identifierType` "CUSIP" asks the
 * same for a CUSIP.
 */
export async function priceServiceHasCloses(
  ticker: string,
  brokerUrl: string = BROKER_URL,
  apiKey?: string,
  identifierType: "EXCH_TICKER" | "CUSIP" = "EXCH_TICKER"
): Promise<boolean> {
  const mods = await ledgerModules();
  const securityGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js"
  );
  const securityQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js"
  );
  const identifierProtoMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js"
  );
  const identifierTypeMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js"
  );
  const identifierMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/security/identifier.js"
  );
  const priceGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js"
  );
  const priceQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js"
  );
  const IdentifierTypeProto =
    identifierTypeMod.IdentifierTypeProto ??
    identifierTypeMod.default?.IdentifierTypeProto;

  const securityFilter = new mods.PositionFilter();
  securityFilter.addObjectFilter(
    mods.FieldProto.IDENTIFIER,
    new (pick(identifierMod, "Identifier"))(
      new (pick(identifierProtoMod, "IdentifierProto"))()
        .setIdentifierType(IdentifierTypeProto[identifierType])
        .setIdentifierValue(ticker)
    )
  );
  const securityReq = new (pick(securityQuery, "QuerySecurityRequestProto"))();
  mods.stampOwn(securityReq);
  securityReq.setAsOf(mods.ZonedDateTime.now().toProto());
  securityReq.setSearchSecurityInput(securityFilter.toProto());

  const securityClient = new (pick(securityGrpc, "SecurityClient"))(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  let rawUuid: Uint8Array | null = null;
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = securityClient.search(
        securityReq,
        brokerMetadata(apiKey),
        { deadline: Date.now() + PRECONDITION_DEADLINE_MS }
      );
      stream.on("data", (resp: any) => {
        for (const security of resp.getSecurityResponseList?.() ?? []) {
          const raw = security.getUuid?.()?.getRawUuid_asU8?.();
          if (!rawUuid && raw?.length) rawUuid = raw;
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", (err: any) => reject(grpcError(err)));
    });
  } finally {
    securityClient.close();
  }
  if (!rawUuid) return false;

  const priceFilter = new mods.PositionFilter();
  priceFilter.addObjectFilter(
    mods.FieldProto.SECURITY_ID,
    mods.UUID.fromU8Array(rawUuid)
  );
  const priceReq = new (pick(priceQuery, "QueryPriceRequestProto"))();
  mods.stampOwn(priceReq);
  priceReq.setAsOf(mods.ZonedDateTime.now().toProto());
  priceReq.setSearchPriceInput(priceFilter.toProto());
  const priceClient = new (pick(priceGrpc, "PriceClient"))(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  try {
    return await streamHasRows(
      priceClient.search(priceReq, brokerMetadata(apiKey), {
        deadline: Date.now() + PRECONDITION_DEADLINE_MS,
      }),
      (resp: any) => resp.getPriceResponseList?.()?.length ?? 0
    );
  } finally {
    priceClient.close();
  }
}

/**
 * US-354: does the ledger hold a security with this ISIN? One security
 * search by ISIN through the broker, as /free/corporate-bond/crwv-2030's
 * load makes. A broker error throws.
 */
export interface LookthroughProbe {
  /** Some row came back with PositionProto.lookthrough set (LS-261). */
  honoured: boolean;
  /** Some row is a DERIVED, CASH_AND_OTHER or PREMIUM_DISCOUNT line. */
  etfLines: boolean;
  /** The page-level warning texts, e.g. "no holdings for SPY on or …". */
  warnings: string[];
}

/**
 * US-393: what the ledger does with a look-through request for one
 * portfolio's positions on or before `businessDate`, with the page's
 * fields and measures (FieldProto / MeasureProto names), as /data/positions
 * asks with ?lookthrough=1. A server that ignores the flag returns no
 * tags; LS-261 tags every row, DIRECT ones included. A broker error throws.
 */
export async function ledgerLookthrough(
  portfolioId: string,
  businessDate: string,
  fields: string[],
  measures: string[],
  brokerUrl: string = BROKER_URL,
  apiKey?: string
): Promise<LookthroughProbe> {
  const mods = await ledgerModules();
  const positionGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js"
  );
  const positionMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js"
  );
  const measureMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js"
  );
  const requestMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest.js"
  );
  const PositionTypeProto = pick(positionMod, "PositionTypeProto");
  const PositionViewProto = pick(positionMod, "PositionViewProto");
  const LineKind = pick(positionMod, "LookthroughLineKindProto");

  const filter = new mods.PositionFilter();
  filter.addFilter(
    mods.FieldProto.PORTFOLIO_ID,
    mods.PositionFilterOperator.fromName("EQUALS"),
    new mods.UUID(mods.UUID.fromString(portfolioId))
  );
  filter.addFilter(
    mods.FieldProto.TRADE_DATE,
    mods.PositionFilterOperator.fromName("LESS_THAN_OR_EQUALS"),
    new Date(businessDate)
  );
  const req = new (pick(requestMod, "QueryPositionRequest"))(
    filter,
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    fields.map((f) => mods.FieldProto[f]),
    measures.map((m) => pick(measureMod, "MeasureProto")[m]),
    mods.ZonedDateTime.now()
  ).toProto();
  req.setLookthrough(true);

  const client = new (pick(positionGrpc, "PositionClient"))(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  const found: LookthroughProbe = {
    honoured: false,
    etfLines: false,
    warnings: [],
  };
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = client.search(req, brokerMetadata(apiKey), {
        deadline: Date.now() + 30_000,
      });
      stream.on("data", (resp: any) => {
        for (const position of resp.getPositionsList?.() ?? []) {
          if (!position.hasLookthrough?.()) continue;
          found.honoured = true;
          if (position.getLookthrough().getLineKind() !== LineKind.DIRECT) {
            found.etfLines = true;
          }
        }
        for (const w of resp.getErrorsOrWarnings?.()?.getWarningsList?.() ??
          []) {
          const text = w.getDetail?.()?.getMessageForUser?.();
          if (text) found.warnings.push(text);
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", (err: any) => reject(grpcError(err)));
    });
  } finally {
    client.close();
  }
  return found;
}

export async function ledgerHasIsin(
  isin: string,
  brokerUrl: string = BROKER_URL,
  apiKey?: string
): Promise<boolean> {
  const mods = await ledgerModules();
  const securityGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js"
  );
  const securityQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js"
  );
  const identifierProtoMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js"
  );
  const identifierTypeMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js"
  );
  const identifierMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/security/identifier.js"
  );
  const IdentifierTypeProto =
    identifierTypeMod.IdentifierTypeProto ??
    identifierTypeMod.default?.IdentifierTypeProto;

  const filter = new mods.PositionFilter();
  filter.addObjectFilter(
    mods.FieldProto.IDENTIFIER,
    new (pick(identifierMod, "Identifier"))(
      new (pick(identifierProtoMod, "IdentifierProto"))()
        .setIdentifierType(IdentifierTypeProto.ISIN)
        .setIdentifierValue(isin)
    )
  );
  const request = new (pick(securityQuery, "QuerySecurityRequestProto"))();
  mods.stampOwn(request);
  request.setAsOf(mods.ZonedDateTime.now().toProto());
  request.setSearchSecurityInput(filter.toProto());
  const client = new (pick(securityGrpc, "SecurityClient"))(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  try {
    return await streamHasRows(
      client.search(request, brokerMetadata(apiKey), {
        deadline: Date.now() + PRECONDITION_DEADLINE_MS,
      }),
      (resp: any) => resp.getSecurityResponseList?.()?.length ?? 0
    );
  } finally {
    client.close();
  }
}

/**
 * US-418: does the ledger hold a `to`-for-`from` split with this ex-date
 * (YYYY-MM-DD) for the security with this EXCH_TICKER? One security
 * search, then SearchCorporateActions through the broker, every page. Read
 * only. A broker error throws.
 */
export async function ledgerHasSplit(
  ticker: string,
  exDate: string,
  ratio: { from: number; to: number },
  brokerUrl: string = BROKER_URL,
  apiKey?: string
): Promise<boolean> {
  const mods = await ledgerModules();
  const securityGrpc: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js"
  );
  const securityQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js"
  );
  const corporateActionsQuery: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_request_pb.js"
  );
  const identifierProtoMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js"
  );
  const identifierTypeMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js"
  );
  const identifierMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/security/identifier.js"
  );
  const decimalMod: AnyModule = await import(
    "@fintekkers/ledger-models/node/wrappers/models/utils/decimal.js"
  );
  const IdentifierTypeProto =
    identifierTypeMod.IdentifierTypeProto ??
    identifierTypeMod.default?.IdentifierTypeProto;
  const decimal = (proto: any): number | null =>
    proto
      ? Number(
          pick(
            decimalMod,
            "toCanonicalString"
          )(pick(decimalMod, "decodeDecimal")(proto))
        )
      : null;

  const filter = new mods.PositionFilter();
  filter.addObjectFilter(
    mods.FieldProto.IDENTIFIER,
    new (pick(identifierMod, "Identifier"))(
      new (pick(identifierProtoMod, "IdentifierProto"))()
        .setIdentifierType(IdentifierTypeProto.EXCH_TICKER)
        .setIdentifierValue(ticker)
    )
  );
  const request = new (pick(securityQuery, "QuerySecurityRequestProto"))();
  mods.stampOwn(request);
  request.setAsOf(mods.ZonedDateTime.now().toProto());
  request.setSearchSecurityInput(filter.toProto());
  const client = new (pick(securityGrpc, "SecurityClient"))(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  try {
    let uuidProto: any = null;
    await new Promise<void>((resolve, reject) => {
      const stream = client.search(request, brokerMetadata(apiKey), {
        deadline: Date.now() + PRECONDITION_DEADLINE_MS,
      });
      stream.on("data", (resp: any) => {
        for (const security of resp.getSecurityResponseList?.() ?? []) {
          if (!uuidProto && security.getUuid?.())
            uuidProto = security.getUuid();
        }
      });
      stream.on("end", () => resolve());
      stream.on("error", (err: any) => reject(grpcError(err)));
    });
    if (!uuidProto) return false;

    let token = "";
    for (let page = 0; page < 100; page++) {
      const query = new (pick(
        corporateActionsQuery,
        "QueryCorporateActionsRequestProto"
      ))();
      mods.stampOwn(query);
      query.addSecurityIds(uuidProto);
      query.setPageToken(token);
      const response: any = await new Promise((resolve, reject) =>
        client.searchCorporateActions(
          query,
          brokerMetadata(apiKey),
          { deadline: Date.now() + PRECONDITION_DEADLINE_MS },
          (err: any, resp: any) =>
            err ? reject(grpcError(err)) : resolve(resp)
        )
      );
      for (const split of response.getSplitsList()) {
        const d = split.getExDate();
        const iso = d
          ? `${d.getYear()}-${String(d.getMonth()).padStart(2, "0")}-${String(
              d.getDay()
            ).padStart(2, "0")}`
          : null;
        if (
          iso === exDate &&
          decimal(split.getFromQuantity()) === ratio.from &&
          decimal(split.getToQuantity()) === ratio.to
        ) {
          return true;
        }
      }
      token = response.getNextPageToken();
      if (!token) return false;
    }
    throw new Error(`ledgerHasSplit: ${ticker} ran past 100 pages`);
  } finally {
    client.close();
  }
}

async function grpcDeletePortfolio(
  brokerUrl: string,
  apiKey: string | undefined,
  name: string
): Promise<void> {
  const portfolios = await grpcSearchPortfolios(brokerUrl, apiKey);
  const target = portfolios.find((p) => p.name === name);
  if (!target) return;
  if (!target.uuidHex) {
    throw new Error(
      `probe-cleanup: portfolio "${name}" has no UUID; refusing to delete`
    );
  }
  const mods = await ledgerModules();
  const request = new mods.DeleteRequestProto();
  mods.stampOwn(request);
  request.setUuid(
    mods.UUIDProto.deserializeBinary(
      new Uint8Array(Buffer.from(target.uuidHex, "hex"))
    )
  );
  request.setEntityType(mods.EntityTypeProto.PORTFOLIO);
  const client = new mods.PortfolioClient(
    brokerUrl,
    grpc.credentials.createInsecure()
  );
  await new Promise<void>((resolve, reject) => {
    client.delete(request, brokerMetadata(apiKey), (err: any) => {
      if (err) reject(grpcError(err));
      else resolve();
    });
  });
}

export function createGrpcProbeLedger(
  brokerUrl: string = BROKER_URL,
  apiKey?: string
): ProbeLedger {
  return {
    createOrUpdatePortfolio: (name: string) =>
      grpcCreatePortfolio(brokerUrl, apiKey, name),
    searchPortfolios: () => grpcSearchPortfolios(brokerUrl, apiKey),
    hasLinkedTransactions: (name: string) =>
      grpcHasLinkedTransactions(brokerUrl, apiKey, name),
    deletePortfolio: (name: string) =>
      grpcDeletePortfolio(brokerUrl, apiKey, name),
  };
}

/**
 * The test user's broker API key: the `ft_api_key` cookie in the
 * Playwright storageState the chromium project logs in with
 * (scripts/checks/e2e.sh and auth.setup.ts write it). Returns undefined
 * when the file or cookie is missing; the broker then rejects the call
 * with "API key required".
 */
export function apiKeyFromStorageState(path: string): string | undefined {
  let state: any;
  try {
    state = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return undefined;
  }
  const cookies = Array.isArray(state?.cookies) ? state.cookies : [];
  const cookie = cookies.find((c: any) => c?.name === API_KEY_COOKIE);
  return typeof cookie?.value === "string" && cookie.value !== ""
    ? cookie.value
    : undefined;
}
