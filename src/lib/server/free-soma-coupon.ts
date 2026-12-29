/**
 * US-507: /free/treasury-book-yield's data: the SOMA book yield from the
 * FinTekkers ledger, for one H.4.1 week. US-505's position search is
 * replaced by two Transaction searches (US-507 never uses the Position
 * cost-basis search: it runs past 100 s).
 *
 * ("coupon" in the names below is the old route name, /free/soma-coupon,
 * not the measure: the page shows the Fed's book yield since US-507.)
 *
 * The caller passes the server-held homepage key (FT_HOMEPAGE_API_KEY),
 * never a visitor's. Lives under src/lib/server/ so SvelteKit refuses any
 * client import of it. Two Transaction searches for every week at once,
 * through the broker: SOMA's BUY and SELL trades by TRADE_DATE, other
 * than mortgage securities (soma-book-yield.ts does the maths; the price
 * is on each trade, and the coupon, maturity and CUSIP come from its
 * security, resolved through the broker when the reply carries only
 * security links). Each trade is mapped to a small plain record as it
 * streams in; the reply objects are never kept (an unfiltered search
 * holds 92,025 rows and crashes the site). Its two public series
 * (rates-public.ts) feed only this card.
 *
 * The whole-history result is cached in this process, keyed by the latest
 * SOMA trade date (soma-cache.ts), so a page view normally makes no
 * search. The page renders without waiting for it: it is streamed, capped
 * at SOMA_COUPON_TIMEOUT_MS, and a failure makes the card alone
 * unavailable. Nothing here throws, and nothing falls back to a mock.
 * Read only: this module makes searches and GetByIds lookups, and no
 * other ledger call.
 */
import type { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb";
import type { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb";
import type { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { TransactionTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import Decimal from "decimal.js";
import { getServiceConnection } from "$lib/grpc-auth";
import { fromDecimalProto } from "$lib/decimal";
import { streamTransactions, type StreamTransactions } from "./income";
import { somaTransactionRequests } from "$lib/server/requests/soma";
import { fetchSomaLatestTrade } from "./free-soma";
import { createWeekCache, type Computed } from "./soma-cache";
import {
  loadFedFundsTarget,
  loadGdpc1,
  loadM2sl,
  loadMarketableAvg,
  loadMspdFace,
  loadMspdMarketable,
  loadParCurve,
  loadT10yie,
  type FetchImpl,
} from "./rates-public";
import {
  somaBookYieldView,
  somaBookYieldWeeks,
  type SomaBookYieldWeeks,
  type SomaTradeRow,
} from "./soma-book-yield";
import {
  gdpFourQuarterGrowth,
  gdpGrowthNeeded,
  interestHistory,
  interestProjection,
  m2Snapshot,
  mspdSecurities,
  newMoneyNeeded,
  projectYield,
  type CurveYields,
  type InterestPoint,
  type ProjectionHolding,
  type YieldLine,
} from "./bookYieldProjection";
import { DEBT_PATHS, DEBT_TABLE_MONTH, monthlyGrowthPath } from "./debtPaths";
import {
  NEW_MONEY_TABLE_MONTHS,
  somaBookYieldUnavailable,
  somaProjectionUnavailable,
  somaWeek,
  treasuryInterestUnavailable,
  TREASURY_INTEREST_NO_GDP,
  TREASURY_INTEREST_NO_INFLATION,
  TREASURY_INTEREST_NO_M2,
  weekLabel,
  type BookYieldProjectionView,
  type DebtPathKey,
  type DebtPathView,
  type InterestCostView,
  type InterestPointView,
  type NewMoneyPointView,
  type Section,
  type SomaBookYieldView,
  type SomaCouponPageData,
} from "$lib/free/soma";

/** How long the page's book yield waits for its searches and any
 * security lookup, under one limit; the card is streamed, so a slow week
 * still renders the page. A timed-out search is cancelled, and when one
 * search fails the other is cancelled too. */
export const SOMA_COUPON_TIMEOUT_MS = 30_000;

/** Securities resolved per Security/GetByIds call: one call may refuse
 * thousands of UUIDs at once. */
export const SOMA_GETBYIDS_CHUNK = 500;

function isoDate(proto: LocalDateProto): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${proto.getYear()}-${pad(proto.getMonth())}-${pad(proto.getDay())}`;
}

/** An enum value's name in `names`, else its number. */
function enumNameOf(value: number, names: object): string {
  // The generated JS enums have no reverse mapping.
  const name = Object.entries(names).find(([, v]) => v === value);
  return name ? name[0] : String(value);
}

/** A UUID proto as hyphenated text, or null when it carries no bytes. */
function uuidOf(proto: UUIDProto | undefined): string | null {
  const raw = proto?.getRawUuid_asU8();
  return raw?.length ? UUID.fromU8Array(raw).toString() : null;
}

/** A security's book-yield fields, as small plain strings. */
type SomaSecurityFields = Pick<
  SomaTradeRow,
  "productType" | "couponPct" | "maturityDate" | "cusip" | "issueDate"
>;

function securityFieldsOf(security: SecurityProto): SomaSecurityFields {
  const out: SomaSecurityFields = {
    productType: null,
    couponPct: null,
    maturityDate: null,
    cusip: null,
    issueDate: null,
  };
  try {
    out.productType = enumNameOf(security.getProductType(), ProductTypeProto);
    const bond = security.getBondDetails?.();
    out.couponPct = fromDecimalProto(bond?.getCouponRate?.()) || null;
    const maturity = bond?.getMaturityDate?.();
    out.maturityDate = maturity?.getYear() ? isoDate(maturity) : null;
    // US-509: the original issue date, right for reopened securities too.
    const issue = bond?.getIssueDate?.();
    out.issueDate = issue?.getYear() ? isoDate(issue) : null;
    out.cusip =
      security
        .getIdentifiersList?.()
        ?.find(
          (id: IdentifierProto) =>
            id.getIdentifierType() === IdentifierTypeProto.CUSIP
        )
        ?.getIdentifierValue() || null;
  } catch {
    // An unreadable security leaves its fields null; the row then marks
    // badFrom.
    out.productType = null;
    out.couponPct = null;
    out.maturityDate = null;
    out.cusip = null;
    out.issueDate = null;
  }
  return out;
}

/** A trade's own fields, as small plain strings: the price is the trade's
 * own raw price per 100, never a bid, ask or midpoint, and the quantity
 * is the absolute face. */
function tradeFieldsOf(
  tx: TransactionProto
): Omit<SomaTradeRow, keyof SomaSecurityFields> {
  const out = {
    tradeDate: null as string | null,
    transactionType: null as string | null,
    price: null as string | null,
    quantity: null as string | null,
  };
  try {
    const tradeDate = tx.getTradeDate();
    out.tradeDate = tradeDate?.getYear() ? isoDate(tradeDate) : null;
  } catch {
    // An unreadable trade date stays null; the row then marks badFrom.
  }
  try {
    out.transactionType = enumNameOf(
      tx.getTransactionType(),
      TransactionTypeProto
    );
  } catch {
    // An unreadable type stays null; the row then marks badFrom.
  }
  try {
    const raw = fromDecimalProto(tx.getQuantity());
    out.quantity = raw ? new Decimal(raw).abs().toFixed() : null;
  } catch {
    // An unreadable or missing quantity stays null, so the row marks
    // badFrom; it is never guessed.
  }
  try {
    // The trade's own price only: a missing price stays null, so a
    // purchase without one marks badFrom instead of reading a quote.
    out.price = fromDecimalProto(tx.getPrice()?.getPrice()) || null;
  } catch {
    // An unreadable price stays null.
  }
  return out;
}

/** One streamed trade, mapped at once to a small plain record: the
 * reply object is never kept. `linkUuid` is the security link to resolve
 * later, or null when the row already carries its security fields. */
type SomaPartialRow = SomaTradeRow & { linkUuid: string | null };

function partialRowOf(tx: TransactionProto): SomaPartialRow {
  const out: SomaPartialRow = {
    ...tradeFieldsOf(tx),
    productType: null,
    cusip: null,
    maturityDate: null,
    couponPct: null,
    issueDate: null,
    linkUuid: null,
  };
  try {
    const security = tx.getSecurity();
    if (security?.getIsLink()) {
      out.linkUuid = uuidOf(security.getUuid());
      return out;
    }
    if (!security) return out;
    return { ...out, ...securityFieldsOf(security) };
  } catch {
    return out;
  }
}

/** One batched Security/GetByIds through the broker: the full securities
 * for `uuids` (hyphenated), in no particular order. Read only. */
export async function getSecuritiesByIds(
  uuids: string[],
  apiKey: string
): Promise<SecurityProto[]> {
  const request = new QuerySecurityRequestProto();
  stampOwn(request);
  request.setAsOf(ZonedDateTime.now().toProto());
  for (const uuid of uuids) {
    request.addUuids(new UUID(UUID.fromString(uuid)).toUUIDProto());
  }
  const conn = getServiceConnection(apiKey);
  const client = new SecurityClient(conn.url, conn.credentials, {
    interceptors: conn.interceptors,
    ...conn.clientOptions,
  });
  return new Promise((resolve, reject) =>
    client.getByIds(request, (err: Error | null, response: any) =>
      err ? reject(err) : resolve(response.getSecurityResponseList())
    )
  );
}

export type SomaBookYieldDeps = {
  streamTransactions: StreamTransactions;
  getSecuritiesByIds: (
    uuids: string[],
    apiKey: string
  ) => Promise<SecurityProto[]>;
};

const DEFAULT_DEPS: SomaBookYieldDeps = {
  streamTransactions,
  getSecuritiesByIds,
};

/** The latest of the rows' trade dates, or null when none has one. */
function latestDate(rows: { tradeDate: string | null }[]): string | null {
  let latest: string | null = null;
  for (const { tradeDate } of rows) {
    if (tradeDate && (latest === null || tradeDate > latest)) {
      latest = tradeDate;
    }
  }
  return latest;
}

/**
 * The book yield's two searches for every trade up to `upTo`, as every
 * week's book yield: what the cache holds, with the latest trade date it
 * read. Each trade is mapped to a small plain record as it streams in;
 * the reply objects are never kept. Securities the replies carry only as
 * links are resolved in batched GetByIds calls through the broker, each
 * mapped to its small fields at once. Searches and lookups share one
 * 30 s limit; both searches are cancelled on timeout, and when one
 * search fails the other is cancelled. Null, logged, when a search or
 * a lookup fails, times out or gives no week. Only the computed weeks
 * are kept; the rows are not.
 */
export async function fetchSomaBookYieldWeeks(
  apiKey: string,
  upTo: string,
  deps: SomaBookYieldDeps = DEFAULT_DEPS
): Promise<Computed<SomaBookYieldWeeks> | null> {
  const started = Date.now();
  const partials: SomaPartialRow[] = [];
  const linkUuids = new Set<string>();
  const onTx = (tx: TransactionProto) => {
    const row = partialRowOf(tx);
    if (row.linkUuid) linkUuids.add(row.linkUuid);
    partials.push(row);
  };
  let streams: { done: Promise<void>; cancel: () => void }[] = [];
  // One limit for the searches and the lookups together: a stalled
  // lookup must not leave the card loading for ever, holding every
  // later visitor on the shared cache's in-flight computation.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      for (const s of streams) s.cancel();
      reject(new Error(`no answer in ${SOMA_COUPON_TIMEOUT_MS} ms`));
    }, SOMA_COUPON_TIMEOUT_MS);
  });
  timeout.catch(() => undefined);
  try {
    const requests = somaTransactionRequests(upTo);
    streams = requests.map((request) =>
      deps.streamTransactions(request, apiKey, onTx)
    );
    // When one search fails, the other is cancelled too.
    for (const s of streams) {
      s.done.catch(() => {
        for (const o of streams) if (o !== s) o.cancel();
      });
    }
    const searches = Promise.all(streams.map((s) => s.done));
    searches.catch(() => undefined);
    await Promise.race([searches, timeout]);
    const resolved = new Map<string, SomaSecurityFields>();
    const ids = [...linkUuids];
    for (let at = 0; at < ids.length; at += SOMA_GETBYIDS_CHUNK) {
      const chunk = ids.slice(at, at + SOMA_GETBYIDS_CHUNK);
      const protos = await Promise.race([
        deps.getSecuritiesByIds(chunk, apiKey),
        timeout,
      ]);
      for (const proto of protos) {
        try {
          const uuid = uuidOf(proto.getUuid());
          if (uuid) resolved.set(uuid, securityFieldsOf(proto));
        } catch {
          // An unreadable security is left out of the map; its rows
          // then mark badFrom.
        }
      }
    }
    const rows: SomaTradeRow[] = partials.map((partial) => {
      const { linkUuid, ...row } = partial;
      if (linkUuid) {
        const fields = resolved.get(linkUuid);
        if (fields) return { ...row, ...fields };
      }
      return row;
    });
    const latestWeek = latestDate(rows);
    const bookYield = somaBookYieldWeeks(rows, upTo);
    console.log(
      `SOMA book yield for ${upTo}: ${rows.length} trades, ` +
        `${resolved.size} securities resolved, ` +
        `${bookYield?.weeks.length ?? 0} weeks, in ${Date.now() - started} ms`
    );
    return latestWeek && bookYield ? { latestWeek, value: bookYield } : null;
  } catch (error) {
    // The message only: the error object can carry request metadata.
    console.log(
      `Could not fetch SOMA book yield for ${upTo} after ${
        Date.now() - started
      } ms`,
      (error as Error)?.message
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The whole-history result, per process (see soma-cache.ts). */
export const somaBookYieldCache =
  createWeekCache<SomaBookYieldWeeks>("SOMA book yield");

/** Empties the cache: for tests. */
export function resetSomaBookYieldCache(): void {
  somaBookYieldCache.reset();
}

/**
 * The route's load: the H.4.1 week of `requestedAsOf` (?asOf=, snapped to
 * its Wednesday; the latest week when missing, invalid or after `now`),
 * and the book yield under `streamed`, started at once but not awaited,
 * so a slow or failed search never holds up the page. It reads through
 * the cache for the latest week, then cuts to the page's week. US-509:
 * the yield projection and the interest cost stream beside it, from the
 * latest data whatever week is picked; each has its own catch, so one
 * missing source blanks only its own card. No key: the Fed cards are
 * unavailable and no search is made, but the interest card still draws
 * from the public sources. Never rejects. `deps` is for tests;
 * production uses the broker.
 */
export function loadSomaCouponPage(
  apiKey: string | undefined,
  requestedAsOf: string | null,
  now: Date,
  fetchImpl: FetchImpl = fetch,
  deps: SomaBookYieldDeps = DEFAULT_DEPS
): SomaCouponPageData {
  const today = now.toISOString().slice(0, 10);
  const asOf = somaWeek(requestedAsOf, today);
  const base = { asOf, asOfLabel: weekLabel(asOf), today };
  const unavailable = {
    ok: false as const,
    message: somaBookYieldUnavailable(weekLabel(asOf)),
  };
  const projectionUnavailable = {
    ok: false as const,
    message: somaProjectionUnavailable(),
  };
  const interestUnavailable = {
    ok: false as const,
    message: treasuryInterestUnavailable(),
  };
  // The public series feed the cards below, started together: they are
  // never awaited on the page path, so a slow source can't hold up the
  // rest of the page.
  const effr = loadFedFundsTarget(fetchImpl);
  const marketable = loadMarketableAvg(fetchImpl);
  const mspdMarketable = loadMspdMarketable(fetchImpl);
  const mspdFace = loadMspdFace(fetchImpl);
  const parCurve = loadParCurve(fetchImpl);
  const t10yie = loadT10yie(fetchImpl);
  const gdpc1 = loadGdpc1(fetchImpl);
  const m2sl = loadM2sl(fetchImpl);
  // The Treasury line on its own promise: both new cards consume it, so
  // a Fed failure blanks only the yield card, never the interest card.
  const treasuryLine: Promise<{
    line: YieldLine;
    recordDate: string;
    curveDate: string;
    holdings: ProjectionHolding[];
    yields: CurveYields;
  } | null> = Promise.all([mspdMarketable, parCurve])
    .then(([mspd, curve]) => {
      if (!mspd || !curve) return null;
      const holdings = mspdSecurities(mspd.rows);
      if (!holdings) return null;
      const line = projectYield(holdings, mspd.recordDate, curve.yields);
      if (!line) return null;
      return {
        line,
        recordDate: mspd.recordDate,
        curveDate: curve.date,
        holdings,
        yields: curve.yields,
      };
    })
    .catch(() => null);
  const interest: Promise<Section<InterestCostView>> = Promise.all([
    treasuryLine,
    mspdFace,
    marketable,
    t10yie,
    gdpc1,
    m2sl,
  ])
    .then(([treasury, face, marketableSeries, inflation, gdp, m2]) => {
      const view =
        treasury &&
        face &&
        marketableSeries &&
        interestCostView(treasury, face, marketableSeries, inflation, gdp, m2);
      return view ? { ok: true as const, data: view } : interestUnavailable;
    })
    .catch(() => interestUnavailable);
  if (!apiKey) {
    return {
      ...base,
      streamed: {
        bookYield: Promise.resolve(unavailable),
        projection: Promise.resolve(projectionUnavailable),
        interest,
      },
    };
  }
  // The cache holds every trade up to the latest week; a picked week is
  // cut from that.
  const upTo = somaWeek(null, today);
  const weeks = somaBookYieldCache.get(
    upTo,
    (week) => fetchSomaBookYieldWeeks(apiKey, week, deps),
    () => fetchSomaLatestTrade(apiKey, upTo)
  );
  const bookYield: Promise<Section<SomaBookYieldView>> = Promise.all([
    weeks,
    effr,
    marketable,
  ])
    .then(([held, effrSeries, marketableSeries]) => {
      const view =
        held && somaBookYieldView(held, asOf, effrSeries, marketableSeries);
      return view ? { ok: true as const, data: view } : unavailable;
    })
    .catch(() => unavailable);
  const projection: Promise<Section<BookYieldProjectionView>> = Promise.all([
    weeks,
    treasuryLine,
    parCurve,
  ])
    .then(([held, treasury, curve]) => {
      const fed =
        held?.latestHoldings &&
        curve &&
        projectYield(held.latestHoldings, upTo, curve.yields);
      if (!held || !treasury || !curve || !fed) return projectionUnavailable;
      return {
        ok: true as const,
        data: {
          fed: { start: upTo, ...fed },
          treasury: { start: treasury.recordDate, ...treasury.line },
          dates: {
            fedWeek: upTo,
            mspd: treasury.recordDate,
            curve: treasury.curveDate,
          },
        },
      };
    })
    .catch(() => projectionUnavailable);
  return { ...base, streamed: { bookYield, projection, interest } };
}

/**
 * US-513: one path's September 2036 comparison row: the debt growth a
 * year annualised from the face at `month` over `faceNow`, the interest
 * that month, and the real GDP growth needed a year over the same span.
 * T is whole months from the projection's first point. Null when the
 * line does not reach `month` or carries no face there: nothing is
 * filled in.
 */
export function growthTo(
  projection: InterestPoint[],
  faceNow: number,
  month: string,
  inflationPct: number | null
): Omit<NonNullable<DebtPathView["at"]>, "m2Pct"> | null {
  const t = projection.findIndex((p) => p.month === month);
  if (t <= 0) return null;
  const face = projection[t].face;
  if (face === undefined || !(face > 0) || !(faceNow > 0)) return null;
  const dollars = projection[t].dollars;
  if (!(dollars > 0) || !(projection[0].dollars > 0)) return null;
  return {
    month,
    debtGrowthPct: (Math.pow(face / faceNow, 12 / t) - 1) * 100,
    dollars,
    neededPct:
      inflationPct === null
        ? null
        : (Math.pow(dollars / projection[0].dollars, 12 / t) /
            (1 + inflationPct / 100) -
            1) *
          100,
  };
}

/** US-513: the published paths' short names, for the key and the table. */
const DEBT_PATH_SHORT_NAMES: Record<DebtPathKey, string> = {
  cbo: "CBO",
  pwbm: "Penn Wharton",
  house: "House plan",
};

/**
 * US-509: the interest card from the Treasury line, the monthly face,
 * the Total Marketable average rate and the two FRED series. "Now" is
 * the latest month face and rate share at or before the MSPD table_3
 * month, so the solid and dashed lines meet there. A missing FRED
 * series leaves out only what needed it, with a sentence; anything
 * else missing gives null. US-513: `paths` carries the 3% row first,
 * then each published path the debt table covers; a path whose growth
 * or line is missing is left out, never filled in. US-515: `m2Series`
 * feeds only the new-money shares of M2; a missing M2 leaves the
 * dollars standing, with a sentence.
 */
export function interestCostView(
  treasury: {
    line: YieldLine;
    recordDate: string;
    curveDate: string;
    holdings: ProjectionHolding[];
    yields: CurveYields;
  },
  face: { month: string; face: number }[],
  marketableSeries: { date: string; pct: number }[],
  inflationSeries: { date: string; pct: number }[] | null,
  gdpSeries: { date: string; pct: number }[] | null,
  m2Series: { date: string; pct: number }[] | null = null
): InterestCostView | null {
  const history = interestHistory(face, marketableSeries).filter(
    (p) => p.month <= treasury.recordDate.slice(0, 7)
  );
  const now = history[history.length - 1];
  const faceNow = face.find((f) => f.month === now?.month)?.face;
  if (!now || faceNow === undefined) return null;
  const projection = interestProjection(now, treasury.line, faceNow);
  const rateDate = [...marketableSeries]
    .reverse()
    .find((p) => p.date.slice(0, 7) === now.month)?.date;
  if (!rateDate) return null;
  const missing: string[] = [];
  const inflationPoint = inflationSeries?.[inflationSeries.length - 1] ?? null;
  const inflation =
    inflationPoint === null
      ? null
      : { date: inflationPoint.date, pct: inflationPoint.pct };
  const needed =
    inflation === null ? null : gdpGrowthNeeded(projection, inflation.pct);
  if (inflation === null) missing.push(TREASURY_INTEREST_NO_INFLATION);
  const gdp = gdpSeries === null ? null : gdpFourQuarterGrowth(gdpSeries);
  if (gdp === null) missing.push(TREASURY_INTEREST_NO_GDP);
  const m2read = m2Series === null ? null : m2Snapshot(m2Series);
  const m2 =
    m2read === null
      ? null
      : { dollars: m2read.dollars, growth12mPct: m2read.growth12mPct };
  if (m2read === null) missing.push(TREASURY_INTEREST_NO_M2);
  const toView = (p: InterestPoint): InterestPointView => ({
    month: p.month,
    dollars: p.dollars,
  });
  const inflationPct = inflation?.pct ?? null;
  const newMoneyOf = (
    pathProjection: InterestPoint[]
  ): NewMoneyPointView[] | null => {
    if (inflation === null || gdp === null) return null;
    return newMoneyNeeded(pathProjection, gdp.pct, inflation.pct).map((p) => ({
      ...p,
      m2Pct: m2 === null ? null : (p.dollars / m2.dollars) * 100,
    }));
  };
  const newMoneyAtOf = (
    newMoney: NewMoneyPointView[] | null
  ): (NewMoneyPointView | null)[] | null => {
    if (newMoney === null) return null;
    const byMonth = new Map(newMoney.map((p) => [p.month, p]));
    return NEW_MONEY_TABLE_MONTHS.map((month) => byMonth.get(month) ?? null);
  };
  const atOf = (pathProjection: InterestPoint[]): DebtPathView["at"] => {
    const row = growthTo(
      pathProjection,
      faceNow,
      DEBT_TABLE_MONTH,
      inflationPct
    );
    if (row === null) return null;
    return {
      ...row,
      m2Pct: m2 === null ? null : (row.dollars / m2.dollars) * 100,
    };
  };
  const newMoney3 = newMoneyOf(projection);
  const paths: DebtPathView[] = [
    {
      key: "3pct",
      name: "3% a year",
      published: null,
      url: null,
      projection: projection.map(toView),
      needed,
      at: atOf(projection),
      newMoney: newMoney3,
      newMoneyAt: newMoneyAtOf(newMoney3),
    },
  ];
  for (const path of DEBT_PATHS) {
    try {
      const growth = monthlyGrowthPath(path, treasury.recordDate.slice(0, 7));
      if (!growth) continue;
      const pathLine = projectYield(
        treasury.holdings,
        treasury.recordDate,
        treasury.yields,
        growth
      );
      if (!pathLine) continue;
      const pathProjection = interestProjection(now, pathLine, faceNow, growth);
      const newMoney = newMoneyOf(pathProjection);
      paths.push({
        key: path.key,
        name: DEBT_PATH_SHORT_NAMES[path.key],
        published: path.published,
        url: path.url,
        projection: pathProjection.map(toView),
        needed:
          inflation === null
            ? null
            : gdpGrowthNeeded(pathProjection, inflation.pct),
        at: atOf(pathProjection),
        newMoney,
        newMoneyAt: newMoneyAtOf(newMoney),
      });
    } catch {
      // One failing path leaves the card and the other paths standing.
      continue;
    }
  }
  return {
    history,
    projection: projection.map(toView),
    nowDollars: now.dollars,
    in10YearsDollars: projection[120].dollars,
    needed,
    inflation,
    gdp,
    m2,
    dates: {
      face: now.month,
      avgRate: rateDate,
      curve: treasury.curveDate,
      mspd: treasury.recordDate,
      inflation: inflation?.date ?? null,
      gdp: gdp?.date ?? null,
      m2: m2read?.date ?? null,
    },
    missing,
    paths,
  };
}
