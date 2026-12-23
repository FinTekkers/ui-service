// @vitest-environment node
/**
 * US-447: scripts/seed-tenant-securities.ts against an in-process gRPC
 * mock of the broker's Security service (a store per tenant), behind the
 * real seed proxy (scripts/checks/tenant-proxy.mjs --tenant giftgrove),
 * with the real broker deps (scripts/lib/seed-broker.ts). No service is
 * dialled.
 * - Metric 1: `production` and `test`, in any case or spacing, exit 2
 *   before any call, from main() and from scripts/seed-tenant.sh.
 * - Metric 2: `production` gets only Security/Search, one per listed
 *   name, each filtered on it; every other call goes to giftgrove.
 * - Metric 3: a second run creates nothing.
 * - Metric 5: --securities and --file send the same Search requests.
 * - Guardrails: no `production` write, shared code, the key never printed
 *   or logged, create only (conflicts and missing links stop the run).
 */
import { spawn } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import grpc from "@grpc/grpc-js";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SecurityService } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import type { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { QuerySecurityResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_response_pb.js";
import type { CreateSecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/create_security_request_pb.js";
import { CreateSecurityResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/create_security_response_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types.js";
import { checkLog, startProxy } from "../../scripts/checks/tenant-proxy.mjs";
import { tenantSecurityDeps } from "../../scripts/lib/seed-broker";
import {
  linkedSecurityUuids,
  uuidHexOf,
  uuidProtoOf,
} from "../../scripts/lib/seed-securities";
import { main } from "../../scripts/lib/seed-tenant-securities";

const { FieldProto } = field_pkg;

const ROOT = path.resolve(".");
const TENANT = "giftgrove";
const SENTINEL_KEY = "sentinel-key-447";
const NOW = new Date("2026-12-23T12:00:00Z");
const SEARCH = "/fintekkers.services.security_service.Security/Search";
const GET_BY_IDS = "/fintekkers.services.security_service.Security/GetByIds";
const CREATE = "/fintekkers.services.security_service.Security/CreateOrUpdate";
const USD_UUID = "00000000000000010000000000000001";
const TBIL_UUID = "058f279c95b05ea589a8e46b776b48e1";
const SPARSE_UUID = "5ba45e00000000000000000000000447";
const OTHER_UUID = "0bad0000000000000000000000000447";

function identifier(type: IdentifierTypeProto, value: string) {
  return new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value);
}

function security(
  uuidHex: string,
  productType: ProductTypeProto,
  id: IdentifierProto,
  asOf = "2025-01-01T00:00:00Z"
): SecurityProto {
  const s = new SecurityProto()
    .setProductType(productType)
    .setIssuerName(id.getIdentifierValue())
    .setIdentifiersList([id]);
  stampOwn(s);
  s.setUuid(uuidProtoOf(uuidHex));
  s.setAsOf(ZonedDateTime.from(new Date(asOf)).toProto());
  return s;
}

const usd = () =>
  security(
    USD_UUID,
    ProductTypeProto.CURRENCY,
    identifier(IdentifierTypeProto.CASH, "USD")
  ).setAssetClass("CASH");

/** TBIL as the ledger holds it: an ETF settling in USD. */
function tbil(settlement: SecurityProto = usd(), asOf?: string) {
  return security(
    TBIL_UUID,
    ProductTypeProto.ETF,
    identifier(IdentifierTypeProto.EXCH_TICKER, "TBIL"),
    asOf
  )
    .setAssetClass("EQUITY")
    .setSettlementCurrency(settlement);
}

interface Call {
  method: string;
  tenant: string;
  bytes: string;
  /** A Search's IDENTIFIER filter values, `TYPE:VALUE`. */
  filters: string[];
}

/** The broker's Security service, a store per tenant. */
class MockBroker {
  stores = new Map<string, SecurityProto[]>();
  calls: Call[] = [];
  denyProduction = false;
  failCreate = false;
  private server = new grpc.Server();
  port = 0;

  constructor() {
    this.stores.set("production", [
      usd(),
      tbil(),
      security(
        "aa000000000000000000000000000447",
        ProductTypeProto.ETF,
        identifier(IdentifierTypeProto.EXCH_TICKER, "SPY")
      ),
    ]);
  }

  store(tenant: string): SecurityProto[] {
    if (!this.stores.has(tenant)) this.stores.set(tenant, []);
    return this.stores.get(tenant) as SecurityProto[];
  }

  private record(
    method: string,
    call: { metadata: grpc.Metadata },
    request: { serializeBinary(): Uint8Array },
    filters: string[] = []
  ): string {
    const tenant = String(call.metadata.get("x-fintekkers-tenant")[0] ?? "");
    this.calls.push({
      method,
      tenant,
      bytes: Buffer.from(request.serializeBinary()).toString("base64"),
      filters,
    });
    return tenant;
  }

  async start(): Promise<void> {
    this.server.addService(SecurityService, {
      search: (
        call: grpc.ServerWritableStream<
          QuerySecurityRequestProto,
          QuerySecurityResponseProto
        >
      ) => {
        const request = call.request;
        const wanted = (
          request.getSearchSecurityInput()?.getFiltersList() ?? []
        )
          .filter((f) => f.getField() === FieldProto.IDENTIFIER)
          .map((f) =>
            IdentifierProto.deserializeBinary(
              f.getFieldValuePacked()?.getValue_asU8() ?? new Uint8Array()
            )
          )
          .map((i) => `${i.getIdentifierType()}:${i.getIdentifierValue()}`);
        const tenant = this.record(SEARCH, call, request, wanted);
        if (this.denyProduction && tenant === "production") {
          call.emit("error", {
            code: grpc.status.PERMISSION_DENIED,
            details: "customer keys cannot read production",
          });
          return;
        }
        for (const s of this.store(tenant)) {
          const keys = s
            .getIdentifiersList()
            .map((i) => `${i.getIdentifierType()}:${i.getIdentifierValue()}`);
          if (wanted.length && wanted.every((w) => keys.includes(w))) {
            call.write(
              new QuerySecurityResponseProto().setSecurityResponseList([
                s.clone(),
              ])
            );
          }
        }
        call.end();
      },
      getByIds: (
        call: grpc.ServerUnaryCall<
          QuerySecurityRequestProto,
          QuerySecurityResponseProto
        >,
        done: grpc.sendUnaryData<QuerySecurityResponseProto>
      ) => {
        const request = call.request;
        const tenant = this.record(GET_BY_IDS, call, request);
        const ids = new Set(request.getUuidsList().map((u) => uuidHexOf(u)));
        done(
          null,
          new QuerySecurityResponseProto().setSecurityResponseList(
            this.store(tenant)
              .filter((s) => ids.has(uuidHexOf(s.getUuid())))
              .map((s) => s.clone())
          )
        );
      },
      createOrUpdate: (
        call: grpc.ServerUnaryCall<
          CreateSecurityRequestProto,
          CreateSecurityResponseProto
        >,
        done: grpc.sendUnaryData<CreateSecurityResponseProto>
      ) => {
        const request = call.request;
        const tenant = this.record(CREATE, call, request);
        if (this.failCreate) {
          done({ code: grpc.status.INTERNAL, details: "create failed" });
          return;
        }
        const s = request.getSecurityInput() as SecurityProto;
        this.store(tenant).push(s.clone());
        done(null, new CreateSecurityResponseProto().setSecurityResponse(s));
      },
    });
    this.port = await new Promise<number>((resolve, reject) =>
      this.server.bindAsync(
        "127.0.0.1:0",
        grpc.ServerCredentials.createInsecure(),
        (error, port) => (error ? reject(error) : resolve(port))
      )
    );
  }

  stop(): Promise<void> {
    return new Promise((resolve) => this.server.tryShutdown(() => resolve()));
  }

  creates(): Call[] {
    return this.calls.filter((c) => c.method === CREATE);
  }

  uuids(tenant: string): string[] {
    return this.store(tenant)
      .map((s) => uuidHexOf(s.getUuid()))
      .sort();
  }
}

let dir: string;
let log: string;
let broker: MockBroker;
let proxy: { port: number; close(): Promise<void> };

beforeEach(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "seed-tenant-securities-"));
  log = path.join(dir, "seed-proxy.jsonl");
  broker = new MockBroker();
  await broker.start();
  proxy = await startProxy({
    upstream: `127.0.0.1:${broker.port}`,
    log,
    role: "seed",
    target: TENANT,
  });
});

afterEach(async () => {
  await proxy.close();
  await broker.stop();
  rmSync(dir, { recursive: true, force: true });
});

/** main() through the seed proxy; resolves to its code and every line. */
async function run(argv: string[], env: Record<string, string> = {}) {
  const lines: string[] = [];
  const report = {
    log: (l: string) => lines.push(l),
    error: (l: string) => lines.push(l),
  };
  const code = await main(
    argv,
    {
      FT_SEED_BROKER_URL: `127.0.0.1:${proxy.port}`,
      FT_SEED_API_KEY: SENTINEL_KEY,
      ...env,
    },
    (config) => ({ ...tenantSecurityDeps(config), ...report }),
    { now: () => NOW, report }
  );
  return { code, out: lines.join("\n") };
}

const seedList = (list = "TBIL,USD") =>
  run(["--tenant", TENANT, "--securities", list]);

/** scripts/seed-tenant.sh, spawned (the mock broker runs in this process,
 * so never spawnSync). */
function wrapper(
  args: string[],
  env: Record<string, string> = {}
): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    const child = spawn("bash", ["scripts/seed-tenant.sh", ...args], {
      cwd: ROOT,
      env: {
        ...process.env,
        FT_SEED_API_KEY: SENTINEL_KEY,
        SEED_TENANT_UPSTREAM: `127.0.0.1:${broker.port}`,
        SEED_TENANT_LOG_DIR: dir,
        ...env,
      },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => resolve({ code, out }));
  });
}

function refuses(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect(port, "127.0.0.1");
    socket.on("connect", () => {
      socket.destroy();
      resolve(false);
    });
    socket.on("error", () => resolve(true));
  });
}

describe("metric 1: production and test are refused before any call", () => {
  test.each(["production", "test", "Test", " production ", "PRODUCTION"])(
    "main() refuses --tenant %j: exit 2, no deps, no call",
    async (tenant) => {
      const makeDeps = vi.fn();
      const lines: string[] = [];
      const code = await main(
        ["--tenant", tenant, "--securities", "TBIL,USD"],
        {
          FT_SEED_BROKER_URL: `127.0.0.1:${proxy.port}`,
          FT_SEED_API_KEY: SENTINEL_KEY,
        },
        makeDeps,
        { report: { log: (l) => lines.push(l), error: (l) => lines.push(l) } }
      );
      expect(code).toBe(2);
      expect(makeDeps).not.toHaveBeenCalled();
      expect(broker.calls).toEqual([]);
      expect(lines.join("\n")).toContain("refused, nothing written");
      expect(lines.join("\n")).not.toContain(SENTINEL_KEY);
    }
  );

  test.each([["production"], ["test"], [""]])(
    "seed-tenant.sh refuses --tenant %j with a key set: exit 2, no proxy log, no call",
    async (tenant) => {
      const { code, out } = await wrapper([
        "--tenant",
        tenant,
        "--securities",
        "TBIL,USD",
      ]);
      expect(code, out).toBe(2);
      expect(out).toContain("refused, nothing written");
      expect(out).not.toContain(SENTINEL_KEY);
      expect(
        readdirSync(dir).filter((f) => f.startsWith("seed-tenant"))
      ).toEqual([]);
      expect(broker.calls).toEqual([]);
    },
    60_000
  );

  test("both or neither of --securities and --file: exit 2", async () => {
    expect((await run(["--tenant", TENANT])).code).toBe(2);
    const file = path.join(dir, "list.txt");
    writeFileSync(file, "USD\n");
    expect(
      (await run(["--tenant", TENANT, "--securities", "USD", "--file", file]))
        .code
    ).toBe(2);
    expect(broker.calls).toEqual([]);
  });
});

describe("metric 2: production gets one Security/Search per listed name", () => {
  test("TBIL,USD: 2 production Searches, every other call as giftgrove", async () => {
    const { code, out } = await seedList();
    expect(code, out).toBe(0);
    const production = broker.calls.filter((c) => c.tenant === "production");
    expect(production.map((c) => c.method)).toEqual([SEARCH, SEARCH]);
    // Sorted by entry: CASH:USD, then EXCH_TICKER:TBIL.
    expect(production.map((c) => c.filters)).toEqual([
      [`${IdentifierTypeProto.CASH}:USD`],
      [`${IdentifierTypeProto.EXCH_TICKER}:TBIL`],
    ]);
    const rest = broker.calls.filter((c) => c.tenant !== "production");
    expect(new Set(rest.map((c) => c.tenant))).toEqual(new Set([TENANT]));
    expect(broker.creates().map((c) => c.tenant)).toEqual([TENANT, TENANT]);
    expect(broker.uuids(TENANT)).toEqual([TBIL_UUID, USD_UUID].sort());
    expect(broker.uuids("production")).toHaveLength(3);
    expect(out).toContain("giftgrove: 2 listed, 2 to create, 0 present");
    const check = checkLog(log);
    expect(check.problems).toEqual([]);
    expect(check.ok).toBe(true);
  });

  test("USD is created before TBIL, the ETF that settles in it", async () => {
    expect((await seedList()).code).toBe(0);
    expect(broker.store(TENANT).map((s) => uuidHexOf(s.getUuid()))).toEqual([
      USD_UUID,
      TBIL_UUID,
    ]);
  });

  test("seed-tenant.sh: exit 0, both in giftgrove, a checked log, the proxy gone", async () => {
    const { code, out } = await wrapper([
      "--tenant",
      TENANT,
      "--securities",
      "TBIL,USD",
    ]);
    expect(code, out).toBe(0);
    expect(broker.uuids(TENANT)).toEqual([TBIL_UUID, USD_UUID].sort());
    expect(
      broker.calls.filter((c) => c.tenant === "production").map((c) => c.method)
    ).toEqual([SEARCH, SEARCH]);
    const logPath = out.match(/seed-tenant: proxy log (\S+)/)?.[1] as string;
    expect(logPath.startsWith(dir)).toBe(true);
    expect(existsSync(logPath)).toBe(true);
    expect(checkLog(logPath).ok).toBe(true);
    expect(out).toContain("tenant-proxy: OK");
    const port = Number(out.match(/seed proxy on 127\.0\.0\.1:(\d+)/)?.[1]);
    expect(port).toBeGreaterThan(0);
    expect(await refuses(port)).toBe(true);
    // Guardrail 3: not in the output, nor in the audit log.
    expect(out).not.toContain(SENTINEL_KEY);
    expect(readFileSync(logPath, "utf8")).not.toContain(SENTINEL_KEY);

    // Metric 3: a second run on the same broker creates nothing.
    const creates = broker.creates().length;
    const again = await wrapper([
      "--tenant",
      TENANT,
      "--securities",
      "TBIL,USD",
    ]);
    expect(again.code, again.out).toBe(0);
    expect(broker.creates()).toHaveLength(creates);
    expect(broker.uuids(TENANT)).toHaveLength(2);
  }, 120_000);
});

describe("metric 3: a second run on a seeded tenant creates nothing", () => {
  test("not even for a security changed in production since", async () => {
    expect((await seedList()).code).toBe(0);
    const count = broker.store(TENANT).length;
    const creates = broker.creates().length;
    expect((await seedList()).code).toBe(0);
    broker
      .store("production")
      .push(tbil(usd(), "2026-12-01T00:00:00Z").setIssuerName("TBIL v2"));
    const { code, out } = await seedList();
    expect(code, out).toBe(0);
    expect(out).toContain("2 listed, 0 to create, 2 present");
    expect(broker.creates()).toHaveLength(creates);
    expect(broker.store(TENANT)).toHaveLength(count);
  });
});

describe("metric 5: --securities and --file send the same Search requests", () => {
  test("USD,TBIL by flag and a commented file of TBIL then USD", async () => {
    expect((await seedList("USD,TBIL")).code).toBe(0);
    const byFlag = broker.calls.filter((c) => c.method === SEARCH);
    broker.calls = [];
    broker.stores.delete(TENANT);
    const file = path.join(dir, "giftgrove.txt");
    writeFileSync(file, "# giftgrove, GGS-7\nTBIL\n\nUSD  # cash\n");
    expect((await run(["--tenant", TENANT, "--file", file])).code).toBe(0);
    const byFile = broker.calls.filter((c) => c.method === SEARCH);
    expect(byFile).toHaveLength(4);
    expect(byFile).toEqual(byFlag);
  });
});

describe("guardrail 1: the seed proxy for giftgrove", () => {
  test("refuses a test call and a production write before the broker", async () => {
    const client = new grpc.Client(
      `127.0.0.1:${proxy.port}`,
      grpc.credentials.createInsecure()
    );
    const call = (method: string, tenant: string) =>
      new Promise<grpc.ServiceError | null>((resolve) => {
        const md = new grpc.Metadata();
        md.add("x-fintekkers-tenant", tenant);
        client.makeUnaryRequest(
          method,
          (b: Buffer) => b,
          (b: Buffer) => b,
          Buffer.from(""),
          md,
          (error) => resolve(error ?? null)
        );
      });
    expect((await call(CREATE, "test"))?.details).toBe(
      "tenant must be giftgrove"
    );
    expect((await call(CREATE, "production"))?.code).toBe(
      grpc.status.FAILED_PRECONDITION
    );
    client.close();
    expect(broker.calls).toEqual([]);
    expect(checkLog(log).ok).toBe(false);
  });
});

describe("guardrail 2: one copy of the shared securities code", () => {
  test("rank and pool are defined only in scripts/lib/seed-securities.ts", () => {
    const walk = (rel: string): string[] =>
      statSync(path.join(ROOT, rel)).isFile()
        ? [rel]
        : readdirSync(path.join(ROOT, rel)).flatMap((f) =>
            walk(path.join(rel, f))
          );
    const sources = walk("scripts").filter((f) => /\.(ts|mjs|js)$/.test(f));
    const defining = (re: RegExp) =>
      sources.filter((f) => re.test(readFileSync(path.join(ROOT, f), "utf8")));
    expect(defining(/function rank\b/)).toEqual([
      "scripts/lib/seed-securities.ts",
    ]);
    expect(defining(/async function pool\b/)).toEqual([
      "scripts/lib/seed-securities.ts",
    ]);
  });

  test("the shared securities module opens no client of its own", () => {
    const src = readFileSync(
      path.join(ROOT, "scripts/lib/seed-securities.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/@grpc\/grpc-js|_grpc_pb/);
  });
});

describe("guardrail 3: the key is never printed", () => {
  test("not by a failing create", async () => {
    broker.failCreate = true;
    const { code, out } = await seedList();
    expect(code).toBe(1);
    expect(out).toContain("not created");
    expect(out).not.toContain(SENTINEL_KEY);
    expect(readFileSync(log, "utf8")).not.toContain(SENTINEL_KEY);
  });
});

describe("guardrail 4: create only; a conflict or a missing link stops the run", () => {
  test("giftgrove holds TBIL under another UUID: exit 1, nothing written or deleted", async () => {
    broker
      .store(TENANT)
      .push(
        security(
          OTHER_UUID,
          ProductTypeProto.ETF,
          identifier(IdentifierTypeProto.EXCH_TICKER, "TBIL")
        )
      );
    const { code, out } = await seedList();
    expect(code).toBe(1);
    expect(out).toContain(`target=${OTHER_UUID}`);
    expect(broker.creates()).toEqual([]);
    expect(broker.calls.filter((c) => /Delete/.test(c.method))).toEqual([]);
    expect(broker.uuids(TENANT)).toEqual([OTHER_UUID]);
  });

  test("TBIL links a sparse { uuid } giftgrove lacks: exit 1, no create, the UUID named", async () => {
    const sparse = new SecurityProto().setUuid(uuidProtoOf(SPARSE_UUID));
    broker.stores.set("production", [tbil(sparse)]);
    expect(linkedSecurityUuids(tbil(sparse))).toEqual([SPARSE_UUID]);
    const { code, out } = await seedList("TBIL");
    expect(code).toBe(1);
    expect(out).toContain(SPARSE_UUID);
    expect(broker.creates()).toEqual([]);
    const lookups = broker.calls.filter((c) => c.method === GET_BY_IDS);
    expect(lookups.map((c) => c.tenant)).toEqual([TENANT]);
  });

  test("TBIL's link is already in giftgrove: TBIL is created", async () => {
    broker.store(TENANT).push(usd());
    const { code, out } = await seedList("TBIL");
    expect(code, out).toBe(0);
    expect(
      broker.calls.filter((c) => c.method === GET_BY_IDS).map((c) => c.tenant)
    ).toEqual([TENANT]);
    expect(broker.creates()).toHaveLength(1);
    expect(broker.uuids(TENANT)).toEqual([TBIL_UUID, USD_UUID].sort());
  });

  test("a name not in production: exit 1, nothing written", async () => {
    const { code, out } = await seedList("TBIL,NOPE");
    expect(code).toBe(1);
    expect(out, out).toContain("not in production: EXCH_TICKER:NOPE");
    expect(broker.creates()).toEqual([]);
  });
});

describe("must cover: an internal key", () => {
  test("production refuses the key: exit 1, the message names FT_SEED_API_KEY and internal", async () => {
    broker.denyProduction = true;
    const { code, out } = await seedList();
    expect(code).toBe(1);
    expect(out).toContain("FT_SEED_API_KEY must be an internal key");
    expect(out).not.toContain(SENTINEL_KEY);
    expect(broker.creates()).toEqual([]);
  });
});

describe("must cover: the README documents the script", () => {
  test("flags, file, key and its env file", () => {
    const readme = readFileSync(path.join(ROOT, "README.md"), "utf8");
    for (const needle of [
      "seed-tenant-securities",
      "--securities",
      "--file",
      "FT_SEED_API_KEY",
      "/etc/fintekkers/",
    ]) {
      expect(readme).toContain(needle);
    }
  });
});
