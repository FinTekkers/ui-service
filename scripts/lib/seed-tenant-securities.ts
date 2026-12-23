/**
 * US-447: copies named securities from `production` into a customer
 * tenant, create-only.
 *
 *   seed-tenant-securities --tenant <name> (--securities TBIL,USD | --file <path>)
 *
 * 1. Refuses `production`, `test` (it has its own seed, scripts/
 *    seed-e2e-tenant.ts) and a malformed name with exit 2, before any client
 *    is built.
 * 2. One Security/Search as `production` per listed identifier, read only.
 *    Each must match exactly one security.
 * 3. One Security/Search as the target per listed identifier. A listed
 *    identifier the target holds under another UUID stops the run.
 * 4. A security to create that links one neither in the run nor in the
 *    target (checked with one Security/GetByIds) stops the run: no extra
 *    security is ever copied (owner ruling).
 * 5. Creates what the target lacks, by UUID, in rank order. A security the
 *    target holds is never updated, and nothing is deleted.
 *
 * Entries are `[TYPE:]VALUE`, TYPE an IdentifierTypeProto name. A bare
 * ISO 4217 code is CASH, any other bare value EXCH_TICKER (the ledger
 * matches type and value). It prints counts and identifiers only, never
 * the key nor an error object.
 *
 * No I/O here but reading --file: every call goes through the
 * TenantSecurityDeps it is given (scripts/lib/seed-broker.ts).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import {
  brokerUrlRefusal,
  createInRankOrder,
  linkedSecurityUuids,
  planMissing,
  uuidHexOf,
} from "./seed-securities";

export const PRODUCTION = "production";
/** Tenants this script never writes: the live site and the e2e tenant. */
export const REFUSED_TENANTS = [PRODUCTION, "test"];
export const TENANT_NAME = /^[a-z0-9][a-z0-9_-]*$/;
const TAG = "seed-tenant-securities";

/** gRPC codes for a key `production` will not serve. */
const PERMISSION_DENIED = 7;
const UNAUTHENTICATED = 16;

const CURRENCIES = new Set(Intl.supportedValuesOf("currency"));

/** One listed security: the identifier it is searched by. */
export interface ListedIdentifier {
  type: IdentifierTypeProto;
  value: string;
}

export interface TenantSecurityConfig {
  brokerUrl: string;
  apiKey: string;
  tenant: string;
  now: () => Date;
}

/** Every broker call the seed makes. No delete, no update. */
export interface TenantSecurityDeps {
  /** Security/Search as `production`: read only. */
  liveSearch(identifier: ListedIdentifier): Promise<SecurityProto[]>;
  /** Security/Search as the target tenant. */
  targetSearch(identifier: ListedIdentifier): Promise<SecurityProto[]>;
  /** Security/GetByIds as the target tenant: which of `uuids` it holds. */
  targetHas(uuids: string[]): Promise<string[]>;
  /** Security/CreateOrUpdate as the target tenant, of a security it lacks. */
  create(security: SecurityProto): Promise<void>;
  close?(): void;
  log(line: string): void;
  error(line: string): void;
}

export interface SeedArgs {
  tenant: string;
  identifiers: ListedIdentifier[];
}

const IDENTIFIER_TYPE_NAMES = new Map<number, string>(
  Object.entries(IdentifierTypeProto).map(([name, value]) => [
    Number(value),
    name,
  ])
);

export function labelOf(id: ListedIdentifier): string {
  return `${IDENTIFIER_TYPE_NAMES.get(id.type)}:${id.value}`;
}

/** Why `name` may not be seeded, or null. Case and spaces never get a
 * refused tenant past this: `Test` and ` production ` are refused. */
export function tenantRefusal(name: string | undefined): string | null {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "pass --tenant <name>";
  if (REFUSED_TENANTS.includes(trimmed.toLowerCase())) {
    return `tenant ${trimmed.toLowerCase()} is never seeded by this script`;
  }
  if (!TENANT_NAME.test(trimmed)) {
    return `tenant must match ${TENANT_NAME.source}`;
  }
  return null;
}

/** One entry, `[TYPE:]VALUE`, or why it is not one. */
function identifierOf(entry: string): ListedIdentifier | string {
  const colon = entry.indexOf(":");
  if (colon < 0) {
    return {
      type: CURRENCIES.has(entry)
        ? IdentifierTypeProto.CASH
        : IdentifierTypeProto.EXCH_TICKER,
      value: entry,
    };
  }
  const typeName = entry.slice(0, colon).trim().toUpperCase();
  const value = entry.slice(colon + 1).trim();
  const type = Object.hasOwn(IdentifierTypeProto, typeName)
    ? IdentifierTypeProto[typeName as keyof typeof IdentifierTypeProto]
    : undefined;
  if (
    type === undefined ||
    type === IdentifierTypeProto.UNKNOWN_IDENTIFIER_TYPE
  ) {
    return `unknown identifier type in "${entry}"`;
  }
  if (!value) return `no value in "${entry}"`;
  return { type, value };
}

/** The listed identifiers, however they came: trimmed, de-duplicated and
 * sorted, so the same list always sends the same requests. */
export function normalise(
  entries: string[]
): ListedIdentifier[] | { refusal: string } {
  const out = new Map<string, ListedIdentifier>();
  for (const raw of entries) {
    const entry = raw.trim();
    if (!entry) continue;
    const id = identifierOf(entry);
    if (typeof id === "string") return { refusal: id };
    out.set(labelOf(id), id);
  }
  if (out.size === 0) return { refusal: "the securities list is empty" };
  return [...out.keys()].sort().map((key) => out.get(key) as ListedIdentifier);
}

/** A --file's entries: one per line; blank lines and `#` comments skipped. */
export function fileEntries(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.replace(/#.*/, "").trim());
}

export function parseArgs(
  argv: string[],
  readFile: (p: string) => string
): SeedArgs | { refusal: string } {
  const values = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!["--tenant", "--securities", "--file"].includes(flag)) {
      return { refusal: `unknown argument ${flag}` };
    }
    if (values.has(flag)) return { refusal: `${flag} given twice` };
    if (i + 1 >= argv.length) return { refusal: `${flag} needs a value` };
    values.set(flag, argv[i + 1]);
  }
  // The tenant first: a refused tenant is refused whatever else is wrong.
  const refusal = tenantRefusal(values.get("--tenant"));
  if (refusal) return { refusal };
  const tenant = (values.get("--tenant") as string).trim();
  const list = values.get("--securities");
  const file = values.get("--file");
  if ((list === undefined) === (file === undefined)) {
    return { refusal: "pass exactly one of --securities or --file" };
  }
  let entries: string[];
  if (list !== undefined) {
    entries = list.split(",");
  } else {
    try {
      entries = fileEntries(readFile(file as string));
    } catch (error) {
      return {
        refusal: `cannot read --file ${file}: ${(error as Error)?.message}`,
      };
    }
  }
  const identifiers = normalise(entries);
  if ("refusal" in identifiers) return identifiers;
  return { tenant, identifiers };
}

/** The run's refusal, or null when it may start. */
export function guard(
  args: SeedArgs,
  env: Record<string, string | undefined>
): string | null {
  const refusal = tenantRefusal(args.tenant);
  if (refusal) return refusal;
  const url = env.FT_SEED_BROKER_URL?.trim();
  if (!url) return "set FT_SEED_BROKER_URL to the seed proxy";
  const portRefusal = brokerUrlRefusal(url);
  if (portRefusal) return portRefusal;
  if (!env.FT_SEED_API_KEY?.trim()) return "set FT_SEED_API_KEY";
  return null;
}

/** The message only: the error object can carry request metadata. */
function messageOf(error: unknown): string {
  return (error as Error)?.message ?? String(error);
}

/**
 * One run. Returns the exit code: 0 done, 1 failed or stopped before
 * writing, 2 refused before any client was built.
 */
export async function main(
  argv: string[],
  env: Record<string, string | undefined>,
  makeDeps: (
    config: TenantSecurityConfig
  ) => TenantSecurityDeps | Promise<TenantSecurityDeps>,
  options: {
    now?: () => Date;
    readFile?: (p: string) => string;
    report?: Pick<TenantSecurityDeps, "log" | "error">;
  } = {}
): Promise<number> {
  const report = options.report ?? console;
  // npm runs scripts from the package root; a --file is the caller's.
  const readFile =
    options.readFile ??
    ((p: string) =>
      readFileSync(path.resolve(env.INIT_CWD ?? process.cwd(), p), "utf8"));
  const refused = (why: string) => {
    report.error(`${TAG}: refused, nothing written: ${why}`);
    return 2;
  };
  const args = parseArgs(argv, readFile);
  if ("refusal" in args) return refused(args.refusal);
  const refusal = guard(args, env);
  if (refusal) return refused(refusal);
  const { tenant, identifiers } = args;
  const deps = await makeDeps({
    brokerUrl: (env.FT_SEED_BROKER_URL as string).trim(),
    apiKey: (env.FT_SEED_API_KEY as string).trim(),
    tenant,
    now: options.now ?? (() => new Date()),
  });
  const tag = `${TAG}: ${tenant}`;
  const stop = (line: string) => {
    deps.error(`${tag}: stopped, nothing written: ${line}`);
    return 1;
  };
  try {
    // 1. Production, read only: one search per listed identifier.
    const live: SecurityProto[] = [];
    const notFound: string[] = [];
    const ambiguous: string[] = [];
    for (const id of identifiers) {
      let found: SecurityProto[];
      try {
        found = await deps.liveSearch(id);
      } catch (error) {
        const code = (error as { code?: number })?.code;
        if (code === PERMISSION_DENIED || code === UNAUTHENTICATED) {
          return stop(
            `production refused the read: FT_SEED_API_KEY must be an internal key (${messageOf(
              error
            )})`
          );
        }
        throw error;
      }
      const uuids = new Set(found.map((s) => uuidHexOf(s.getUuid())));
      uuids.delete("");
      if (uuids.size === 0) notFound.push(labelOf(id));
      else if (uuids.size > 1) ambiguous.push(`${labelOf(id)} (${uuids.size})`);
      live.push(...found);
    }
    if (notFound.length) {
      return stop(
        `not in production: ${notFound.join(
          ", "
        )} (prefix the identifier type, e.g. CUSIP:912797SU2, if it is not a ticker or currency)`
      );
    }
    if (ambiguous.length) {
      return stop(
        `more than one production security matches: ${ambiguous.join(", ")}`
      );
    }

    // 2. The target: what it already holds under the listed identifiers.
    const target: SecurityProto[] = [];
    for (const id of identifiers) target.push(...(await deps.targetSearch(id)));
    const plan = planMissing(live, target);
    deps.log(
      `${tag}: ${identifiers.length} listed, ${plan.create.length} to create, ${plan.present.length} present`
    );
    if (plan.conflicts.length) {
      return stop(
        `${tenant} holds a listed identifier under another UUID: ${plan.conflicts.join(
          ", "
        )}`
      );
    }

    // 3. Links: each security to create may point only at the run's own
    // securities or ones the target holds.
    const known = new Set([
      ...live.map((s) => uuidHexOf(s.getUuid())),
      ...target.map((s) => uuidHexOf(s.getUuid())),
    ]);
    const links = new Map<string, string[]>();
    for (const s of plan.create) {
      for (const uuid of linkedSecurityUuids(s)) {
        if (known.has(uuid)) continue;
        links.set(uuid, [...(links.get(uuid) ?? []), uuidHexOf(s.getUuid())]);
      }
    }
    if (links.size) {
      const held = new Set(await deps.targetHas([...links.keys()].sort()));
      const missing = [...links].filter(([uuid]) => !held.has(uuid));
      if (missing.length) {
        return stop(
          `${missing.length} linked securities ${tenant} lacks (not copied): ` +
            missing
              .map(([uuid, from]) => `${uuid} (linked from ${from.join(", ")})`)
              .join("; ")
        );
      }
    }

    // 4. Create what the target lacks.
    const written = await createInRankOrder(plan.create, deps.create);
    if (written.failed) {
      deps.error(
        `${tag}: failed: ${written.failed} of ${plan.create.length} securities not created: ${written.firstError}`
      );
      return 1;
    }
    deps.log(`${tag}: done, ${plan.create.length} created`);
    return 0;
  } catch (error) {
    deps.error(`${tag}: failed: ${messageOf(error)}`);
    return 1;
  } finally {
    deps.close?.();
  }
}
