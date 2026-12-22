/**
 * US-436: the seed scripts/checks/e2e.sh runs before every e2e run, so the
 * suite reads tenant `test` (ledger_test, BS-49) and never the live ledger.
 * Idempotent: it writes only what tenant `test` lacks or holds differently,
 * and a second run writes nothing.
 *
 * 1. Securities: every live security, read with Security/Search as tenant
 *    `production` (the one live call, read-only; owner ruling, 22 Dec), is
 *    written to `test` with the same UUID and as_of, so price-service's
 *    prices, keyed by UUID, resolve. Only missing or changed versions are
 *    written. A test-only security holding a live security's identifier
 *    (ledger-service test junk, e.g. 17 TSLAs) is deleted first with
 *    Security/Delete, as the ledger refuses a duplicate identifier; no
 *    other security is ever deleted.
 * 2. Portfolios: ValuationTest and the SOMA portfolio, each under a UUID
 *    derived from its name, so overlapping runs converge on one row. Any
 *    other portfolio is junk and deleted with its transactions, except a
 *    qa-*-probe-* the specs created that is not yet stale, and any
 *    portfolio under an hour old (an overlapping run's).
 * 3. Transactions, each under a UUID derived from portfolio and trade key:
 *    ValuationTest's 4 golden buys (seed-e2e/valuationtest.json), and SOMA
 *    at two H.4.1 weeks from the US-309 recording: 2025-11-05 (the `prior`
 *    search) and 2026-11-04 (ledger-par). The ledger books maturations.
 *
 * No I/O here: every call goes through the SeedDeps it is given, all as
 * tenant `test` but liveSecurities(). The entry point is
 * scripts/seed-e2e-tenant.ts.
 */
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import Decimal from "decimal.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { PortfolioProto } from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { TransactionTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import { PriceTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_type_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
// Explicit .js: the package ships each wrapper's .ts too, and a second
// copy of a wrapper breaks its instanceof checks.
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position.js";
import Transaction from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction.js";
import { TransactionType } from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction_type.js";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security.js";
import Portfolio from "@fintekkers/ledger-models/node/wrappers/models/portfolio/portfolio.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types.js";
import { fromDecimalProto } from "../../src/lib/decimal";
// A harness dependency on a test helper: the seed keeps the same probes
// the specs' own sweep keeps. Moving isProbeName/isStaleProbe out of
// src/tests/probe-cleanup.ts must update this import.
import {
  PROBE_RETENTION_MS,
  isProbeName,
  isStaleProbe,
} from "../../src/tests/probe-cleanup";
import valuationTest from "./seed-e2e/valuationtest.json";
import somaRecording from "../../src/tests/fixtures/soma-2026-11-04.positions.json";
import somaLedgerPar from "../../src/tests/fixtures/soma-2026-11-04.ledger-par.json";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

export const VALUATION_TEST = "ValuationTest";
/** SOMA_PORTFOLIO_NAME in src/lib/server/requests/soma.ts, which imports
 * extensionless wrappers; the seed's unit test checks the two agree. */
export const SOMA_PORTFOLIO = "Federal Reserve SOMA Holdings";
export const SEEDED_PORTFOLIOS = [VALUATION_TEST, SOMA_PORTFOLIO] as const;

/** The fixed namespace of every UUID the seed derives (RFC 4122 v5). */
export const SEED_NS = "5b0e4c9e-3f0a-4d5e-9c1b-2a7f6e436436";

/** Writes in flight at once, per kind. */
const CONCURRENCY = 16;

/** Ports the seed must never dial: it reaches the broker only through
 * e2e.sh's seed proxy. The backend ports market-data-inputs'
 * campaign/book_campaign.py refuses, plus the broker's own (80, 8085). */
export const REFUSED_PORTS = [
  "80",
  "8080",
  "8082",
  "8083",
  "8085",
  "8090",
  "8092",
];

/** The RFC 4122 version-5 UUID of `name` in SEED_NS, as 32 hex digits. */
export function uuid5(name: string): string {
  const ns = Buffer.from(SEED_NS.replace(/-/g, ""), "hex");
  const hash = createHash("sha1")
    .update(ns)
    .update(Buffer.from(name, "utf8"))
    .digest();
  const bytes = hash.subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes.toString("hex");
}

export function uuidHexOf(uuid: UUIDProto | undefined): string {
  return uuid ? Buffer.from(uuid.getRawUuid_asU8()).toString("hex") : "";
}

export function uuidProtoOf(hex: string): UUIDProto {
  return new UUIDProto().setRawUuid(new Uint8Array(Buffer.from(hex, "hex")));
}

function asOfSeconds(s: { getAsOf(): any }): number {
  return s.getAsOf()?.getTimestamp()?.getSeconds() ?? 0;
}

/** One stored version of a security: its UUID and as_of. */
function versionKey(s: SecurityProto): string {
  return `${uuidHexOf(s.getUuid())}@${asOfSeconds(s)}`;
}

/** Drops the object_type / version stamps at every level: envelope, not
 * content. Rows stored before stamping read back unstamped. */
function withoutStamps(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutStamps);
  if (value === null || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (key !== "objectType" && key !== "version") {
      out[key] = withoutStamps(inner);
    }
  }
  return out;
}

/** A security's stored content, comparable across a ledger round trip:
 * its fields, as_of and the stamps left out (versionKey carries as_of). */
export function securityFingerprint(s: SecurityProto): string {
  const { asOf: _asOf, ...fields } = s.toObject();
  return JSON.stringify(withoutStamps(fields));
}

function identifierKeys(s: SecurityProto): string[] {
  return s
    .getIdentifiersList()
    .map((id) => `${id.getIdentifierType()}:${id.getIdentifierValue().trim()}`)
    .filter((key) => !key.endsWith(":"));
}

/** Write order: what others point at first. Cash (settlement currencies),
 * then index and rate series, FX and crypto, then the rest; ETFs and
 * anything with legs last. */
function rank(s: SecurityProto): number {
  const type = s.getProductType();
  if (type === ProductTypeProto.CURRENCY) return 0;
  if (
    (type >= ProductTypeProto.EQUITY_INDEX &&
      type <= ProductTypeProto.FED_FUNDS_SERIES) ||
    type === ProductTypeProto.FX_SPOT ||
    type === ProductTypeProto.CRYPTOCURRENCY ||
    type === ProductTypeProto.STABLECOIN
  ) {
    return 1;
  }
  if (type === ProductTypeProto.ETF || s.getLegsList().length > 0) return 3;
  return 2;
}

export interface SecurityPlan {
  /** Versions whose UUID tenant `test` lacks. */
  create: SecurityProto[];
  /** Versions of a UUID `test` holds, missing or different there. */
  update: SecurityProto[];
  /** Identifiers `test` holds under a UUID the live ledger does not. */
  conflicts: string[];
  /** Those test-only securities, by UUID: deleted first, as the ledger
   * refuses a second security with the same identifier. */
  remove: string[];
}

/** What to write so `test` holds every live security version as stored. */
export function planSecurities(
  live: SecurityProto[],
  test: SecurityProto[]
): SecurityPlan {
  const testVersions = new Map<string, string>();
  const testUuids = new Set<string>();
  for (const s of test) {
    testVersions.set(versionKey(s), securityFingerprint(s));
    testUuids.add(uuidHexOf(s.getUuid()));
  }
  const seen = new Set<string>();
  const ordered = live
    .filter((s) => {
      const key = versionKey(s);
      if (!uuidHexOf(s.getUuid()) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => rank(a) - rank(b) || asOfSeconds(a) - asOfSeconds(b));
  const liveByIdentifier = new Map<string, string>();
  const liveUuids = new Set<string>();
  for (const s of live) {
    const uuid = uuidHexOf(s.getUuid());
    liveUuids.add(uuid);
    for (const key of identifierKeys(s)) liveByIdentifier.set(key, uuid);
  }
  const conflicts = new Set<string>();
  const remove = new Set<string>();
  for (const s of test) {
    const uuid = uuidHexOf(s.getUuid());
    if (liveUuids.has(uuid)) continue;
    for (const key of identifierKeys(s)) {
      if (liveByIdentifier.has(key)) {
        conflicts.add(`${key} test=${uuid}`);
        remove.add(uuid);
      }
    }
  }
  const create: SecurityProto[] = [];
  const update: SecurityProto[] = [];
  for (const s of ordered) {
    if (testVersions.get(versionKey(s)) === securityFingerprint(s)) continue;
    (testUuids.has(uuidHexOf(s.getUuid())) ? update : create).push(s);
  }
  return {
    create,
    update,
    conflicts: [...conflicts].sort(),
    remove: [...remove].sort(),
  };
}

/** The latest version of each live security, by UUID. */
export function latestByUuid(
  securities: SecurityProto[]
): Map<string, SecurityProto> {
  const out = new Map<string, SecurityProto>();
  for (const s of securities) {
    const uuid = uuidHexOf(s.getUuid());
    const held = out.get(uuid);
    if (uuid && (!held || asOfSeconds(s) > asOfSeconds(held))) out.set(uuid, s);
  }
  return out;
}

function cusipOf(s: SecurityProto): string | null {
  const id = s
    .getIdentifiersList()
    .find((i) => i.getIdentifierType() === IdentifierTypeProto.CUSIP);
  return id?.getIdentifierValue().trim() || null;
}

function isoOf(d: LocalDateProto | undefined): string | null {
  if (!d || !d.getYear()) return null;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getYear()}-${pad(d.getMonth())}-${pad(d.getDay())}`;
}

const PRODUCT_TYPE_NAMES = new Map<number, string>(
  Object.entries(ProductTypeProto).map(([name, value]) => [Number(value), name])
);

/** One portfolio as the seed sees it. */
export interface PortfolioRow {
  uuid: string;
  name: string;
  asOfMs: number | null;
}

export function portfolioRowOf(p: PortfolioProto): PortfolioRow {
  const seconds = p.getAsOf()?.getTimestamp()?.getSeconds();
  return {
    uuid: uuidHexOf(p.getUuid()),
    name: p.getPortfolioName(),
    asOfMs: typeof seconds === "number" && seconds > 0 ? seconds * 1000 : null,
  };
}

export interface PortfolioPlan {
  /** Seeded names with no row under their derived UUID. */
  create: string[];
  /** Junk: deleted. */
  remove: PortfolioRow[];
  /** Kept, with why. */
  keep: { row: PortfolioRow; why: string }[];
}

/**
 * Which portfolios to create, keep and delete in `test`. Kept: each seeded
 * name under uuid5(name); a qa-*-probe-* that isStaleProbe says is not
 * stale; any other portfolio stored within PROBE_RETENTION_MS of `nowMs`,
 * which may be an overlapping run's. Deleted: everything else, including
 * a seeded name under any other UUID.
 */
export function planPortfolios(
  found: PortfolioRow[],
  nowMs: number
): PortfolioPlan {
  const byUuid = new Map<string, PortfolioRow>();
  for (const row of found) if (row.uuid) byUuid.set(row.uuid, row);
  const seeded = new Map<string, string>(
    SEEDED_PORTFOLIOS.map((name) => [uuid5(name), name])
  );
  const plan: PortfolioPlan = { create: [], remove: [], keep: [] };
  for (const row of byUuid.values()) {
    if (seeded.get(row.uuid) === row.name) {
      plan.keep.push({ row, why: "seeded" });
    } else if ((SEEDED_PORTFOLIOS as readonly string[]).includes(row.name)) {
      plan.remove.push(row);
    } else if (isProbeName(row.name)) {
      if (isStaleProbe(row, nowMs)) plan.remove.push(row);
      else plan.keep.push({ row, why: "fresh probe" });
    } else if (
      row.asOfMs !== null &&
      nowMs - row.asOfMs <= PROBE_RETENTION_MS &&
      row.asOfMs <= nowMs + PROBE_RETENTION_MS
    ) {
      plan.keep.push({ row, why: "fresh" });
    } else {
      plan.remove.push(row);
    }
  }
  for (const [uuid, name] of seeded) {
    if (byUuid.get(uuid)?.name !== name) plan.create.push(name);
  }
  return plan;
}

/** A seeded portfolio, as written. */
export function portfolioProtoOf(name: string, now: Date): PortfolioProto {
  const portfolio = new PortfolioProto();
  stampOwn(portfolio);
  portfolio.setUuid(uuidProtoOf(uuid5(name)));
  portfolio.setPortfolioName(name);
  portfolio.setAsOf(ZonedDateTime.from(now).toProto());
  return portfolio;
}

/** One trade the seed books. */
export interface TradeSpec {
  portfolio: string;
  /** Unique within the portfolio: with it, names the transaction's UUID. */
  key: string;
  cusip: string;
  type: "BUY" | "SELL";
  /** Face, dollars. */
  quantity: string;
  /** Percent of par. */
  price: string;
  /** YYYY-MM-DD; settles the same day. */
  tradeDate: string;
}

export function tradeUuid(trade: Pick<TradeSpec, "portfolio" | "key">): string {
  return uuid5(`${trade.portfolio}:${trade.key}`);
}

/** ValuationTest's golden buys. */
export function valuationTestTrades(): TradeSpec[] {
  return valuationTest.trades.map((t) => ({
    portfolio: VALUATION_TEST,
    key: t.key,
    cusip: t.cusip,
    type: t.type as TradeSpec["type"],
    quantity: t.quantity,
    price: t.price,
    tradeDate: t.tradeDate,
  }));
}

/** The recording's positions (scripts/record-soma-week.ts): PositionProto
 * bytes, each after its 4-byte big-endian length, gzipped, in base64. */
function decodePositions(search: { count: number; positions: string }) {
  const bytes = gunzipSync(Buffer.from(search.positions, "base64"));
  const out: Position[] = [];
  for (let i = 0; i < bytes.length; ) {
    const n = bytes.readUInt32BE(i);
    out.push(
      new Position(
        PositionProto.deserializeBinary(
          new Uint8Array(bytes.subarray(i + 4, i + 4 + n))
        )
      )
    );
    i += 4 + n;
  }
  if (out.length !== search.count) throw new Error("truncated SOMA recording");
  return out;
}

/** A prior-week SOMA holding: the search groups by product and maturity. */
interface PriorHolding {
  productType: string;
  maturity: string;
  par: Decimal;
}

function priorHoldings(): PriorHolding[] {
  const out: PriorHolding[] = [];
  for (const position of decodePositions(somaRecording.prior)) {
    let productType = "";
    let maturity: string | null = null;
    for (const entry of position.getFields()) {
      if (entry.getField() === FieldProto.PRODUCT_TYPE) {
        const value = Position.unpackField(entry);
        productType = String(value?.getValue?.() ?? value ?? "");
      } else if (
        entry.getField() === FieldProto.MATURITY_DATE &&
        entry.getFieldValuePacked()
      ) {
        maturity = isoOf(Position.unpackField(entry));
      }
    }
    const quantity = position
      .getMeasures()
      .find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY);
    const par = fromDecimalProto(quantity?.getMeasureDecimalValue());
    if (productType && maturity && par) {
      out.push({ productType, maturity, par: new Decimal(par) });
    }
  }
  return out;
}

export const SOMA_PRIOR_WEEK: string = somaRecording.priorAsOf;
export const SOMA_WEEK: string = somaLedgerPar.asOf;
/** The live SOMA history starts in 2004Q2, and Maturity mix over time has
 * a bar for every quarter from there: the seed holds one long bond from
 * this Wednesday until the prior week. */
export const SOMA_FIRST_WEEK = "2004-04-07";
const SOMA_FIRST_PAR = new Decimal("1000000000");

/** `par` split across `cusips` in whole dollars, weighted by each one's
 * par in `weights` (equally when none has any); the first takes the
 * remainder. */
export function splitPar(
  par: Decimal,
  cusips: string[],
  weights: Record<string, string>
): [string, Decimal][] {
  const weight = (c: string) =>
    Object.hasOwn(weights, c) ? new Decimal(weights[c]) : new Decimal(0);
  let total = cusips.reduce((sum, c) => sum.plus(weight(c)), new Decimal(0));
  const share = total.isZero()
    ? () => par.div(cusips.length).floor()
    : (c: string) => par.times(weight(c)).div(total).floor();
  const out: [string, Decimal][] = cusips.map((c) => [c, share(c)]);
  total = out.reduce((sum, [, p]) => sum.plus(p), new Decimal(0));
  out[0][1] = out[0][1].plus(par.minus(total));
  return out.filter(([, p]) => p.gt(0));
}

/**
 * SOMA's trades at three weeks. The first holds one long bond issued by
 * then and outstanding past the prior week: a BUY of SOMA_FIRST_PAR, sold
 * again in the prior week, under keys of their own (so they add trades and
 * change none, and the prior week's holdings are as before). The prior week's holdings are grouped
 * by product and maturity, so each maps to the live CUSIPs with that
 * product and maturity issued by then, split by splitPar when there are
 * several; one that maps to none is left out and counted. The prior week
 * books a BUY per holding. The later week books the BUY or SELL that takes
 * each CUSIP from what is still outstanding (nothing once it has matured:
 * the ledger books the maturation) to its ledger-par figure.
 */
export function somaTrades(latest: Map<string, SecurityProto>): {
  trades: TradeSpec[];
  unmapped: number;
} {
  const target: Record<string, string> = somaLedgerPar.par;
  const byProductMaturity = new Map<string, string[]>();
  const maturityOf = new Map<string, string>();
  for (const s of latest.values()) {
    const cusip = cusipOf(s);
    const maturity = isoOf(s.getBondDetails()?.getMaturityDate());
    if (!cusip || !maturity) continue;
    maturityOf.set(cusip, maturity);
    // Not yet issued in the prior week: it can't be that week's holding.
    const issued = isoOf(s.getBondDetails()?.getIssueDate());
    if (issued && issued > SOMA_PRIOR_WEEK) continue;
    const key = `${PRODUCT_TYPE_NAMES.get(s.getProductType())}|${maturity}`;
    byProductMaturity.set(key, [...(byProductMaturity.get(key) ?? []), cusip]);
  }
  const prior = new Map<string, Decimal>();
  let unmapped = 0;
  for (const h of priorHoldings()) {
    const cusips = [
      ...(byProductMaturity.get(`${h.productType}|${h.maturity}`) ?? []),
    ].sort();
    if (cusips.length === 0) {
      unmapped += 1;
      continue;
    }
    for (const [cusip, par] of splitPar(h.par, cusips, target)) {
      prior.set(cusip, (prior.get(cusip) ?? new Decimal(0)).plus(par));
    }
  }
  const trades: TradeSpec[] = [];
  const trade = (
    week: string,
    cusip: string,
    type: TradeSpec["type"],
    quantity: Decimal,
    suffix = ""
  ) =>
    trades.push({
      portfolio: SOMA_PORTFOLIO,
      key: `${week}:${cusip}${suffix}`,
      cusip,
      type,
      quantity: quantity.toString(),
      price: "100",
      tradeDate: week,
    });
  const longBond = [...latest.values()]
    .map((s) => ({
      cusip: cusipOf(s),
      type: s.getProductType(),
      issued: isoOf(s.getBondDetails()?.getIssueDate()),
      maturity: isoOf(s.getBondDetails()?.getMaturityDate()),
    }))
    .filter(
      (
        b
      ): b is {
        cusip: string;
        type: number;
        issued: string;
        maturity: string;
      } =>
        b.type === ProductTypeProto.TREASURY_BOND &&
        !!b.cusip &&
        !!b.issued &&
        b.issued <= SOMA_FIRST_WEEK &&
        !!b.maturity &&
        b.maturity > SOMA_PRIOR_WEEK
    )
    .sort(
      (a, b) =>
        b.maturity.localeCompare(a.maturity) || a.cusip.localeCompare(b.cusip)
    )[0];
  if (longBond) {
    trade(SOMA_FIRST_WEEK, longBond.cusip, "BUY", SOMA_FIRST_PAR);
    trade(SOMA_PRIOR_WEEK, longBond.cusip, "SELL", SOMA_FIRST_PAR, ":first");
  }
  for (const [cusip, par] of [...prior].sort()) {
    trade(SOMA_PRIOR_WEEK, cusip, "BUY", par);
  }
  const cusips = new Set([...prior.keys(), ...Object.keys(target)]);
  for (const cusip of [...cusips].sort()) {
    const maturity = maturityOf.get(cusip);
    const outstanding =
      maturity && maturity > SOMA_WEEK
        ? prior.get(cusip) ?? new Decimal(0)
        : new Decimal(0);
    const wanted = Object.hasOwn(target, cusip)
      ? new Decimal(target[cusip])
      : new Decimal(0);
    const delta = wanted.minus(outstanding);
    if (delta.gt(0)) trade(SOMA_WEEK, cusip, "BUY", delta);
    else if (delta.lt(0)) trade(SOMA_WEEK, cusip, "SELL", delta.neg());
  }
  return { trades, unmapped };
}

function canonical(value: string | null | undefined): string {
  return value ? new Decimal(value).toString() : "";
}

/** What a trade's stored transaction must say. The price is left out: the
 * ledger may return it as a link. */
function tradeFingerprint(trade: TradeSpec, securityUuid: string): string {
  return JSON.stringify([
    TransactionTypeProto[trade.type],
    securityUuid,
    canonical(trade.quantity),
    trade.tradeDate,
  ]);
}

function transactionFingerprint(t: TransactionProto): string {
  return JSON.stringify([
    t.getTransactionType(),
    uuidHexOf(t.getSecurity()?.getUuid()),
    canonical(fromDecimalProto(t.getQuantity())),
    isoOf(t.getTradeDate()),
  ]);
}

/** The trades `test` lacks under their UUID, or holds differently. */
export function planTransactions(
  want: { trade: TradeSpec; security: SecurityProto }[],
  have: TransactionProto[]
): { trade: TradeSpec; security: SecurityProto }[] {
  const stored = new Map<string, string>();
  for (const t of have) {
    stored.set(uuidHexOf(t.getUuid()), transactionFingerprint(t));
  }
  return want.filter(
    ({ trade, security }) =>
      stored.get(tradeUuid(trade)) !==
      tradeFingerprint(trade, uuidHexOf(security.getUuid()))
  );
}

function localDate(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

/** A trade as the TransactionProto the seed writes: booked at business
 * time the start of its trade date, PERCENTAGE price, settling that day. */
export function transactionProtoOf(
  trade: TradeSpec,
  security: SecurityProto,
  portfolio: PortfolioProto
): TransactionProto {
  const date = localDate(trade.tradeDate);
  const transaction = new Transaction({
    tradeDate: date,
    settlementDate: date,
    asOfDate: date,
    price: new Decimal(trade.price),
    security: new Security(security),
    transactionType: new TransactionType(TransactionTypeProto[trade.type]),
    portfolio: new Portfolio(portfolio),
    quantity: new Decimal(trade.quantity),
    priceType: PriceTypeProto.PERCENTAGE,
  });
  transaction.proto.setUuid(uuidProtoOf(tradeUuid(trade)));
  // ledger-models defect (1.1.138, origin/main 3b277d79): the JS
  // constructor sets an empty StrategyAllocationProto with no uuid, which
  // Java's StrategyAllocation rejects ("StrategyAllocationProto.uuid is
  // required"), so ledger-service fails every create. Unset, as the Python
  // wrapper (and the SOMA loader) sends it. Drop this once ledger-models
  // fixes the constructor.
  transaction.proto.clearStrategyAllocation();
  return transaction.proto;
}

/** Every broker call the seed makes; all but liveSecurities as `test`. */
export interface SeedDeps {
  /** Security/Search as tenant `production`: read only. */
  liveSecurities(): Promise<SecurityProto[]>;
  testSecurities(): Promise<SecurityProto[]>;
  writeSecurity(security: SecurityProto): Promise<void>;
  /** Security/Delete, no cascade, no force: refused if anything links it. */
  deleteSecurity(uuidHex: string): Promise<void>;
  portfolios(): Promise<PortfolioProto[]>;
  writePortfolio(portfolio: PortfolioProto): Promise<void>;
  /** Portfolio/Delete with cascade: its own transactions go too. */
  deletePortfolio(uuidHex: string): Promise<void>;
  /** The portfolio's transactions, by name. */
  transactions(portfolioName: string): Promise<TransactionProto[]>;
  writeTransaction(transaction: TransactionProto): Promise<void>;
  log(line: string): void;
  error(line: string): void;
}

export interface SeedConfig {
  brokerUrl: string;
  apiKey: string;
}

/** Runs `work` over `items`, `CONCURRENCY` at a time; resolves to the
 * items that failed, with the first error's message. */
async function pool<T>(
  items: T[],
  work: (item: T) => Promise<void>
): Promise<{ failed: T[]; firstError: string | null }> {
  const failed: T[] = [];
  let firstError: string | null = null;
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const item = items[next++];
      try {
        await work(item);
      } catch (error) {
        failed.push(item);
        // The message only: the error object can carry request metadata.
        firstError ??= (error as Error)?.message ?? String(error);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, run));
  return { failed, firstError };
}

/** The seed's refusal to run, or null when it may. */
export function guard(env: Record<string, string | undefined>): string | null {
  if (env.FINTEKKERS_TENANT !== "test") {
    return "FINTEKKERS_TENANT must be test";
  }
  const url = env.FT_SEED_BROKER_URL?.trim();
  if (!url) return "set FT_SEED_BROKER_URL to e2e.sh's seed proxy";
  const port =
    url
      .replace(/^[a-z]+:\/\//, "")
      .split(":")
      .pop() ?? "";
  if (!/^\d+$/.test(port) || REFUSED_PORTS.includes(port)) {
    return `FT_SEED_BROKER_URL must be the seed proxy, never a broker or backend port (got port ${
      port || "none"
    })`;
  }
  if (!env.FT_SEED_API_KEY?.trim()) return "set FT_SEED_API_KEY";
  return null;
}

/**
 * One seed run. Returns the exit code: 0 done, 1 failed (or, with
 * `verify`, `test` was not already seeded: any write due, or not exactly
 * one of each seeded portfolio), 2 refused by guard(). With `verify` it
 * writes nothing. `makeDeps` is called only after the guard passes.
 */
export async function main(
  env: Record<string, string | undefined>,
  makeDeps: (config: SeedConfig) => SeedDeps | Promise<SeedDeps>,
  options: {
    verify?: boolean;
    now?: () => Date;
    report?: Pick<SeedDeps, "log" | "error">;
  } = {}
): Promise<number> {
  const report = options.report ?? console;
  const refusal = guard(env);
  if (refusal) {
    report.error(`seed-e2e-tenant: refused, nothing written: ${refusal}`);
    return 2;
  }
  const verify = options.verify ?? false;
  const now = options.now ?? (() => new Date());
  const deps = await makeDeps({
    brokerUrl: (env.FT_SEED_BROKER_URL as string).trim(),
    apiKey: (env.FT_SEED_API_KEY as string).trim(),
  });
  const tag = verify ? "seed-e2e-tenant --verify" : "seed-e2e-tenant";
  const due: string[] = [];
  try {
    // 1. Securities.
    const [live, test] = await Promise.all([
      deps.liveSecurities(),
      deps.testSecurities(),
    ]);
    if (live.length === 0) {
      throw new Error("the live Security/Search returned no securities");
    }
    const securities = planSecurities(live, test);
    deps.log(
      `${tag}: securities: ${live.length} live versions, ${test.length} in test; ` +
        `${securities.create.length} to create, ${securities.update.length} to update, ` +
        `${securities.remove.length} test-only holding a live identifier to delete`
    );
    if (securities.conflicts.length > 0) {
      deps.log(
        `${tag}: identifiers test holds under a UUID the live ledger does not, e.g. ` +
          securities.conflicts.slice(0, 3).join(", ")
      );
    }
    const securityWrites = [...securities.create, ...securities.update];
    if (verify) {
      if (securityWrites.length)
        due.push(`${securityWrites.length} securities`);
      if (securities.remove.length)
        due.push(`${securities.remove.length} securities to delete`);
    } else {
      const removed = await pool(securities.remove, deps.deleteSecurity);
      if (removed.failed.length) {
        throw new Error(
          `${removed.failed.length} securities not deleted: ${removed.firstError}`
        );
      }
      // In rank order, a rank at a time: a bond's settlement currency
      // exists before the bond. A failure gets one more try at the end.
      const retry: SecurityProto[] = [];
      for (const r of [0, 1, 2, 3]) {
        const batch = securityWrites.filter((s) => rank(s) === r);
        retry.push(...(await pool(batch, deps.writeSecurity)).failed);
      }
      const last = await pool(retry, deps.writeSecurity);
      if (last.failed.length) {
        throw new Error(
          `${last.failed.length} securities not written: ${last.firstError}`
        );
      }
    }

    // 2. Portfolios.
    const found = (await deps.portfolios()).map(portfolioRowOf);
    const portfolios = planPortfolios(found, now().getTime());
    deps.log(
      `${tag}: portfolios: ${found.length} in test; ${portfolios.create.length} to create, ` +
        `${portfolios.remove.length} junk to delete, ${portfolios.keep.length} kept`
    );
    if (verify) {
      for (const name of SEEDED_PORTFOLIOS) {
        const count = new Set(
          found.filter((p) => p.name === name).map((p) => p.uuid)
        ).size;
        if (count !== 1) due.push(`${count} "${name}" portfolios, not 1`);
      }
      if (portfolios.create.length)
        due.push(`${portfolios.create.length} portfolios to create`);
      if (portfolios.remove.length)
        due.push(`${portfolios.remove.length} portfolios to delete`);
    } else {
      for (const name of portfolios.create) {
        await deps.writePortfolio(portfolioProtoOf(name, now()));
      }
      const removed = await pool(portfolios.remove, (row) =>
        deps.deletePortfolio(row.uuid)
      );
      if (removed.failed.length) {
        throw new Error(
          `${removed.failed.length} junk portfolios not deleted: ${removed.firstError}`
        );
      }
    }

    // 3. Transactions.
    const latest = latestByUuid(live);
    const byCusip = new Map<string, SecurityProto>();
    for (const s of latest.values()) {
      const cusip = cusipOf(s);
      if (cusip) byCusip.set(cusip, s);
    }
    const soma = somaTrades(latest);
    const want: { trade: TradeSpec; security: SecurityProto }[] = [];
    const missing: string[] = [];
    let somaMissing = 0;
    for (const trade of [...valuationTestTrades(), ...soma.trades]) {
      const security = byCusip.get(trade.cusip);
      if (security) want.push({ trade, security });
      else if (trade.portfolio === VALUATION_TEST) missing.push(trade.cusip);
      else somaMissing += 1;
    }
    if (missing.length) {
      throw new Error(
        `the live ledger has no security for ValuationTest's ${missing.join(
          ", "
        )}`
      );
    }
    const have: TransactionProto[] = [];
    for (const name of SEEDED_PORTFOLIOS) {
      have.push(...(await deps.transactions(name)));
    }
    const writes = planTransactions(want, have);
    deps.log(
      `${tag}: transactions: ${want.length} seeded trades (SOMA: ${soma.unmapped} prior-week holdings unmapped, ` +
        `${somaMissing} with no live security); ${writes.length} to write`
    );
    if (verify) {
      if (writes.length) due.push(`${writes.length} transactions`);
    } else if (writes.length) {
      const portfolioProtos = new Map<string, PortfolioProto>();
      for (const p of await deps.portfolios()) {
        const name = p.getPortfolioName();
        if (uuidHexOf(p.getUuid()) === uuid5(name))
          portfolioProtos.set(name, p);
      }
      for (const name of SEEDED_PORTFOLIOS) {
        if (!portfolioProtos.has(name)) {
          throw new Error(
            `the "${name}" portfolio is missing after it was written`
          );
        }
      }
      // Oldest first, so a SELL never precedes the BUY it reduces.
      const ordered = [...writes].sort((a, b) =>
        a.trade.tradeDate.localeCompare(b.trade.tradeDate)
      );
      const dates = [...new Set(ordered.map((w) => w.trade.tradeDate))];
      for (const date of dates) {
        const written = await pool(
          ordered.filter((w) => w.trade.tradeDate === date),
          ({ trade, security }) =>
            deps.writeTransaction(
              transactionProtoOf(
                trade,
                security,
                portfolioProtos.get(trade.portfolio) as PortfolioProto
              )
            )
        );
        if (written.failed.length) {
          throw new Error(
            `${written.failed.length} transactions not written: ${written.firstError}`
          );
        }
      }
    }

    if (due.length) {
      deps.error(`${tag}: FAIL tenant test is not seeded: ${due.join("; ")}`);
      return 1;
    }
    deps.log(`${tag}: done`);
    return 0;
  } catch (error) {
    // The message only: the error object can carry request metadata.
    deps.error(
      `${tag}: failed, nothing more written: ${(error as Error)?.message}`
    );
    return 1;
  }
}
