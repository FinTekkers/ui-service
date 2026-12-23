/**
 * US-447: the securities half both seeds share: the e2e seed of tenant
 * `test` (scripts/lib/seed-e2e-tenant.ts) and the customer tenant seed
 * (scripts/lib/seed-tenant-securities.ts). Write order, the write pool,
 * the seed-proxy port rule and the create-only planner.
 *
 * No I/O here: writes go through the function each caller passes in.
 */
import { UUIDProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";

/** Writes in flight at once, per kind. */
export const CONCURRENCY = 16;

/** Ports a seed must never dial: it reaches the broker only through its
 * seed proxy. The backend ports market-data-inputs'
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

export function uuidHexOf(uuid: UUIDProto | undefined): string {
  return uuid ? Buffer.from(uuid.getRawUuid_asU8()).toString("hex") : "";
}

export function uuidProtoOf(hex: string): UUIDProto {
  return new UUIDProto().setRawUuid(new Uint8Array(Buffer.from(hex, "hex")));
}

export function asOfSeconds(s: { getAsOf(): any }): number {
  return s.getAsOf()?.getTimestamp()?.getSeconds() ?? 0;
}

export function identifierKeys(s: SecurityProto): string[] {
  return s
    .getIdentifiersList()
    .map((id) => `${id.getIdentifierType()}:${id.getIdentifierValue().trim()}`)
    .filter((key) => !key.endsWith(":"));
}

/** Write order: what others point at first. Cash (settlement currencies),
 * then index and rate series, FX and crypto, then the rest; ETFs and
 * anything with legs last. */
export function rank(s: SecurityProto): number {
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

/** The latest version of each security, by UUID. */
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

/** Runs `work` over `items`, `CONCURRENCY` at a time; resolves to the
 * items that failed, with the first error's message. */
export async function pool<T>(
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

/** Writes `items` in rank order, a rank at a time, so a bond's settlement
 * currency exists before the bond. A failure gets one more try at the end;
 * resolves to what still failed then. */
export async function createInRankOrder(
  items: SecurityProto[],
  write: (s: SecurityProto) => Promise<void>
): Promise<{ failed: number; firstError: string | null }> {
  const retry: SecurityProto[] = [];
  for (const r of [0, 1, 2, 3]) {
    const batch = items.filter((s) => rank(s) === r);
    retry.push(...(await pool(batch, write)).failed);
  }
  const last = await pool(retry, write);
  return { failed: last.failed.length, firstError: last.firstError };
}

/** Why `url` is not a seed proxy's address, or null when it may be one:
 * it must name a port, and never a broker or backend port. */
export function brokerUrlRefusal(url: string | undefined): string | null {
  const port =
    (url ?? "")
      .trim()
      .replace(/^[a-z]+:\/\//, "")
      .split(":")
      .pop() ?? "";
  if (!/^\d+$/.test(port) || REFUSED_PORTS.includes(port)) {
    return `FT_SEED_BROKER_URL must be the seed proxy, never a broker or backend port (got port ${
      port || "none"
    })`;
  }
  return null;
}

export interface MissingPlan {
  /** The latest version of each live UUID the target lacks. */
  create: SecurityProto[];
  /** Live UUIDs the target already holds: never written. */
  present: string[];
  /** Identifiers the target holds under another UUID: the run stops. */
  conflicts: string[];
}

/** What to create so the target holds each live security. Create only:
 * a security the target holds, changed or not, is left as it is, and
 * nothing is ever updated or deleted. */
export function planMissing(
  live: SecurityProto[],
  target: SecurityProto[]
): MissingPlan {
  const targetUuids = new Set(target.map((s) => uuidHexOf(s.getUuid())));
  const latest = latestByUuid(live);
  const create: SecurityProto[] = [];
  const present: string[] = [];
  for (const [uuid, s] of latest) {
    if (targetUuids.has(uuid)) present.push(uuid);
    else create.push(s);
  }
  const liveByIdentifier = new Map<string, string>();
  for (const [uuid, s] of latest) {
    for (const key of identifierKeys(s)) liveByIdentifier.set(key, uuid);
  }
  const conflicts = new Set<string>();
  for (const s of target) {
    const uuid = uuidHexOf(s.getUuid());
    for (const key of identifierKeys(s)) {
      const liveUuid = liveByIdentifier.get(key);
      if (liveUuid !== undefined && liveUuid !== uuid) {
        conflicts.add(`${key} target=${uuid}`);
      }
    }
  }
  return {
    create: create.sort(
      (a, b) =>
        rank(a) - rank(b) ||
        uuidHexOf(a.getUuid()).localeCompare(uuidHexOf(b.getUuid()))
    ),
    present: present.sort(),
    conflicts: [...conflicts].sort(),
  };
}

/** A UUID as toObject() gives it: raw bytes, as base64 or bytes. */
function hexOfRaw(raw: unknown): string {
  if (typeof raw === "string")
    return Buffer.from(raw, "base64").toString("hex");
  if (raw instanceof Uint8Array) return Buffer.from(raw).toString("hex");
  return "";
}

/**
 * Every UUID `s` points at, as hex: any `uuid` below the top level (its
 * settlement currency, legs, issuer, look-through holdings, and any link
 * with no identifiers). When unsure it counts: a false stop is safe, a
 * missed link is not.
 */
export function linkedSecurityUuids(s: SecurityProto): string[] {
  const own = uuidHexOf(s.getUuid());
  const out = new Set<string>();
  const walk = (value: unknown, top: boolean) => {
    if (Array.isArray(value)) {
      for (const inner of value) walk(inner, false);
      return;
    }
    if (value === null || typeof value !== "object") return;
    for (const [key, inner] of Object.entries(value)) {
      if (!top && key === "uuid" && inner && typeof inner === "object") {
        const hex = hexOfRaw((inner as { rawUuid?: unknown }).rawUuid);
        if (hex && hex !== own) out.add(hex);
      }
      walk(inner, false);
    }
  };
  walk(s.toObject(), true);
  return [...out].sort();
}
