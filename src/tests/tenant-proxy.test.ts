// @vitest-environment node
/**
 * US-436: scripts/checks/tenant-proxy.mjs, the e2e run's only path to the
 * broker, against a stub HTTP/2 upstream and a real grpc-js client.
 * - `main` role: `test` is forwarded; no tenant is stamped `test` and
 *   forwarded; any other tenant (`production`, `Test`, `production,
 *   test`; `test ` on the rule, as HTTP/2 trims it) gets
 *   FAILED_PRECONDITION and never reaches the upstream.
 * - `seed` role: also forwards `production`, but only for Security/Search;
 *   every other production call (writes, GetByIds, Security/SearchFoo) is
 *   refused before the upstream.
 * - Server streams, trailers-only errors and upstream errors pass through
 *   unchanged and are not retried.
 * - The log holds role, method, tenant, stamped and refused: never the key.
 * - checkLog judges each line by its own role, never by its section, and
 *   fails a refused call, an empty log, an empty required step and a
 *   missing required method.
 * - US-447: a seed proxy with `target` giftgrove forwards giftgrove (and
 *   production Security/Search) only; no proxy takes production, and
 *   main takes test only.
 */
import http2 from "node:http2";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import grpc from "@grpc/grpc-js";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import {
  checkLog,
  decide,
  startProxy,
} from "../../scripts/checks/tenant-proxy.mjs";

const SENTINEL_KEY = "sentinel-key-436";
const SEARCH = "/fintekkers.services.security_service.Security/Search";
const CREATE = "/fintekkers.services.security_service.Security/CreateOrUpdate";
const GET_BY_IDS = "/fintekkers.services.security_service.Security/GetByIds";
const SEARCH_FOO = "/fintekkers.services.security_service.Security/SearchFoo";
const PORTFOLIO_DELETE =
  "/fintekkers.services.portfolio_service.Portfolio/Delete";
const identity = (b: Buffer) => b;

/** One gRPC length-prefixed message. */
function frame(text: string): Buffer {
  const body = Buffer.from(text);
  const head = Buffer.alloc(5);
  head.writeUInt32BE(body.length, 1);
  return Buffer.concat([head, body]);
}

interface Proxy {
  port: number;
  close(): Promise<void>;
}

let upstream: http2.Http2Server;
/** Each stream the upstream saw: method and the tenant it carried. */
let upstreamStreams: { method: string; tenant: string | null }[] = [];
let mainProxy: Proxy;
let seedProxy: Proxy;
let dir: string;
let log: string;
let mainClient: grpc.Client;
let seedClient: grpc.Client;
let upstreamTarget: string;

beforeAll(async () => {
  upstream = http2.createServer();
  upstream.on("stream", (stream, headers) => {
    const method = String(headers[":path"]);
    const tenant = headers["x-fintekkers-tenant"];
    upstreamStreams.push({
      method,
      tenant: tenant === undefined ? null : String(tenant),
    });
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("end", () => {
      if (method === "/t.S/Missing") {
        stream.respond(
          {
            ":status": 200,
            "content-type": "application/grpc",
            "grpc-status": "5",
            "grpc-message": "no such row",
          },
          { endStream: true }
        );
        return;
      }
      if (method === "/t.S/Unavailable") {
        stream.respond(
          {
            ":status": 200,
            "content-type": "application/grpc",
            "grpc-status": "14",
            "grpc-message": "tenant test is down",
          },
          { endStream: true }
        );
        return;
      }
      stream.respond(
        { ":status": 200, "content-type": "application/grpc" },
        { waitForTrailers: true }
      );
      stream.on("wantTrailers", () =>
        stream.sendTrailers({ "grpc-status": "0" })
      );
      if (method === "/t.S/Stream") {
        for (const text of ["one", "two", "three"]) stream.write(frame(text));
      } else {
        // Echo: the request's framed message straight back.
        stream.write(Buffer.concat(chunks));
      }
      stream.end();
    });
  });
  await new Promise<void>((resolve) =>
    upstream.listen(0, "127.0.0.1", resolve)
  );
  const upstreamPort = (upstream.address() as { port: number }).port;
  dir = mkdtempSync(path.join(os.tmpdir(), "tenant-proxy-test-"));
  log = path.join(dir, "calls.jsonl");
  const target = `127.0.0.1:${upstreamPort}`;
  upstreamTarget = target;
  mainProxy = await startProxy({ upstream: target, log, role: "main" });
  seedProxy = await startProxy({ upstream: target, log, role: "seed" });
  const insecure = grpc.credentials.createInsecure();
  mainClient = new grpc.Client(`127.0.0.1:${mainProxy.port}`, insecure);
  seedClient = new grpc.Client(`127.0.0.1:${seedProxy.port}`, insecure);
});

afterAll(async () => {
  mainClient?.close();
  seedClient?.close();
  await mainProxy?.close();
  await seedProxy?.close();
  await new Promise<void>((resolve) => upstream.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

beforeEach(() => {
  upstreamStreams = [];
  writeFileSync(log, "");
});

function metadata(tenant?: string | string[], apiKey?: string): grpc.Metadata {
  const md = new grpc.Metadata();
  for (const value of tenant === undefined ? [] : [tenant].flat()) {
    md.add("x-fintekkers-tenant", value);
  }
  if (apiKey !== undefined) md.add("x-api-key", apiKey);
  return md;
}

function unary(
  client: grpc.Client,
  method: string,
  md: grpc.Metadata
): Promise<{ error: grpc.ServiceError | null; reply?: string }> {
  return new Promise((resolve) => {
    client.makeUnaryRequest(
      method,
      identity,
      identity,
      Buffer.from("ping"),
      md,
      (error, reply) =>
        resolve({ error: error ?? null, reply: reply?.toString() })
    );
  });
}

function serverStream(
  method: string,
  md: grpc.Metadata
): Promise<{ messages: string[]; status: grpc.StatusObject }> {
  return new Promise((resolve) => {
    const messages: string[] = [];
    const call = mainClient.makeServerStreamRequest(
      method,
      identity,
      identity,
      Buffer.from("go"),
      md
    );
    call.on("data", (m: Buffer) => messages.push(m.toString()));
    call.on("error", () => {});
    call.on("status", (status) => resolve({ messages, status }));
  });
}

function logLines(): Record<string, unknown>[] {
  return readFileSync(log, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

describe("tenant-proxy.mjs, main role (server, specs, probes)", () => {
  test("forwards a call tagged test and logs it", async () => {
    const { error, reply } = await unary(
      mainClient,
      "/t.S/Echo",
      metadata("test")
    );
    expect(error).toBeNull();
    expect(reply).toBe("ping");
    expect(upstreamStreams).toEqual([{ method: "/t.S/Echo", tenant: "test" }]);
    expect(logLines()).toEqual([
      {
        role: "main",
        method: "/t.S/Echo",
        tenant: "test",
        stamped: false,
        refused: false,
      },
    ]);
    expect(checkLog(log).ok).toBe(true);
  });

  test("stamps test on a call with no tenant, forwards it and logs it as stamped", async () => {
    const { error, reply } = await unary(mainClient, "/t.S/Echo", metadata());
    expect(error).toBeNull();
    expect(reply).toBe("ping");
    expect(upstreamStreams).toEqual([{ method: "/t.S/Echo", tenant: "test" }]);
    expect(logLines()).toEqual([
      {
        role: "main",
        method: "/t.S/Echo",
        tenant: null,
        stamped: true,
        refused: false,
      },
    ]);
    expect(checkLog(log).ok).toBe(true);
  });

  test.each([
    ["production", "production", "production"],
    [
      "production Security/Search (the seed's read, from the server or a spec)",
      "production",
      "production",
      SEARCH,
    ],
    ["Test (wrong case)", "Test", "Test"],
    [
      "production and test, both sent",
      ["production", "test"],
      "production, test",
    ],
  ])(
    "refuses %s with FAILED_PRECONDITION before the upstream",
    async (_label, tenant, logged, method = "/t.S/Echo") => {
      const { error } = await unary(mainClient, method, metadata(tenant));
      expect(error?.code).toBe(grpc.status.FAILED_PRECONDITION);
      expect(error?.details).toBe("tenant must be test");
      expect(upstreamStreams).toEqual([]);
      const line = {
        role: "main",
        method,
        tenant: logged,
        stamped: false,
        refused: true,
      };
      expect(logLines()).toEqual([line]);
      const result = checkLog(log);
      expect(result.ok).toBe(false);
      expect(result.bad).toEqual([line]);
    }
  );

  test("passes a server stream of 3 messages and its OK status", async () => {
    const { messages, status } = await serverStream(
      "/t.S/Stream",
      metadata("test")
    );
    expect(messages).toEqual(["one", "two", "three"]);
    expect(status.code).toBe(grpc.status.OK);
  });

  test("passes a trailers-only NOT_FOUND as NOT_FOUND", async () => {
    const { messages, status } = await serverStream(
      "/t.S/Missing",
      metadata("test")
    );
    expect(messages).toEqual([]);
    expect(status.code).toBe(grpc.status.NOT_FOUND);
    expect(status.details).toBe("no such row");
  });

  test("passes an upstream UNAVAILABLE back unchanged, once, with no retry", async () => {
    const { error } = await unary(
      mainClient,
      "/t.S/Unavailable",
      metadata("test")
    );
    expect(error?.code).toBe(grpc.status.UNAVAILABLE);
    expect(error?.details).toBe("tenant test is down");
    expect(upstreamStreams).toEqual([
      { method: "/t.S/Unavailable", tenant: "test" },
    ]);
  });

  test("logs no request header but the tenant: never the API key", async () => {
    await unary(mainClient, "/t.S/Echo", metadata("test", SENTINEL_KEY));
    await unary(mainClient, "/t.S/Echo", metadata(undefined, SENTINEL_KEY));
    await unary(mainClient, "/t.S/Echo", metadata("production", SENTINEL_KEY));
    await unary(seedClient, SEARCH, metadata("production", SENTINEL_KEY));
    const lines = logLines();
    expect(lines).toHaveLength(4);
    for (const line of lines) {
      expect(Object.keys(line).sort()).toEqual([
        "method",
        "refused",
        "role",
        "stamped",
        "tenant",
      ]);
    }
    expect(readFileSync(log, "utf8")).not.toContain(SENTINEL_KEY);
  });
});

describe("tenant-proxy.mjs, seed role (the seed step only)", () => {
  test("forwards production Security/Search, the one live read", async () => {
    const { error, reply } = await unary(
      seedClient,
      SEARCH,
      metadata("production")
    );
    expect(error).toBeNull();
    expect(reply).toBe("ping");
    expect(upstreamStreams).toEqual([{ method: SEARCH, tenant: "production" }]);
    expect(checkLog(log).ok).toBe(true);
  });

  test("forwards test calls", async () => {
    const { error } = await unary(seedClient, CREATE, metadata("test"));
    expect(error).toBeNull();
    expect(upstreamStreams).toEqual([{ method: CREATE, tenant: "test" }]);
  });

  test.each([CREATE, PORTFOLIO_DELETE, GET_BY_IDS, SEARCH_FOO])(
    "refuses production %s before the upstream",
    async (method) => {
      const { error } = await unary(seedClient, method, metadata("production"));
      expect(error?.code).toBe(grpc.status.FAILED_PRECONDITION);
      expect(error?.details).toBe(
        "production is read-only: Security/Search only"
      );
      expect(upstreamStreams).toEqual([]);
      expect(checkLog(log).ok).toBe(false);
    }
  );

  test.each([
    ["no tenant (only main stamps)", undefined, null],
    ["Test", "Test", "Test"],
    [
      "production and test, both sent",
      ["production", "test"],
      "production, test",
    ],
  ])("refuses %s before the upstream", async (_label, tenant, logged) => {
    const { error } = await unary(seedClient, SEARCH, metadata(tenant));
    expect(error?.code).toBe(grpc.status.FAILED_PRECONDITION);
    expect(upstreamStreams).toEqual([]);
    expect(logLines()).toEqual([
      {
        role: "seed",
        method: SEARCH,
        tenant: logged,
        stamped: false,
        refused: true,
      },
    ]);
  });
});

describe("tenant-proxy.mjs, seed role for a customer tenant (US-447)", () => {
  let giftgrove: Proxy;
  let client: grpc.Client;

  beforeAll(async () => {
    giftgrove = await startProxy({
      upstream: upstreamTarget,
      log,
      role: "seed",
      target: "giftgrove",
    });
    client = new grpc.Client(
      `127.0.0.1:${giftgrove.port}`,
      grpc.credentials.createInsecure()
    );
  });

  afterAll(async () => {
    client?.close();
    await giftgrove?.close();
  });

  test("forwards giftgrove and production Security/Search, and the log checks OK", async () => {
    expect(
      (await unary(client, CREATE, metadata("giftgrove"))).error
    ).toBeNull();
    expect(
      (await unary(client, SEARCH, metadata("production"))).error
    ).toBeNull();
    expect(upstreamStreams).toEqual([
      { method: CREATE, tenant: "giftgrove" },
      { method: SEARCH, tenant: "production" },
    ]);
    expect(logLines()[0]).toEqual({
      role: "seed",
      method: CREATE,
      tenant: "giftgrove",
      stamped: false,
      refused: false,
      target: "giftgrove",
    });
    expect(checkLog(log).ok).toBe(true);
  });

  test("refuses test, and production writes, before the upstream", async () => {
    const test_ = await unary(client, CREATE, metadata("test"));
    expect(test_.error?.code).toBe(grpc.status.FAILED_PRECONDITION);
    expect(test_.error?.details).toBe("tenant must be giftgrove");
    for (const method of [CREATE, GET_BY_IDS]) {
      const { error } = await unary(client, method, metadata("production"));
      expect(error?.details).toBe(
        "production is read-only: Security/Search only"
      );
    }
    expect(upstreamStreams).toEqual([]);
    expect(checkLog(log).bad).toHaveLength(3);
  });

  test.each([
    ["seed", "production"],
    ["seed", ""],
    ["seed", "Giftgrove"],
    ["main", "giftgrove"],
  ])("refuses to start a %s proxy for tenant %j", async (role, target) => {
    await expect(
      startProxy({ upstream: upstreamTarget, log, role, target })
    ).rejects.toThrow(/tenant-proxy:/);
  });

  test("checkLog judges a line by its own target", () => {
    const line = (tenant: string, target?: string) =>
      JSON.stringify({
        role: "seed",
        method: CREATE,
        tenant,
        stamped: false,
        refused: false,
        ...(target ? { target } : {}),
      });
    writeFileSync(
      log,
      [line("giftgrove", "giftgrove"), line("test")].join("\n")
    );
    expect(checkLog(log).ok).toBe(true);
    writeFileSync(log, line("giftgrove") + "\n");
    expect(checkLog(log).ok).toBe(false);
  });
});

describe("decide", () => {
  // HTTP/2 strips a header value's trailing space before the proxy sees
  // it, so these near-misses are checked on the rule itself.
  test.each(["main", "seed"])("%s refuses near-miss tenants", (role) => {
    for (const tenant of [
      "test ",
      " test",
      "Test",
      "TEST",
      "production, test",
      "",
    ]) {
      expect(decide(role, SEARCH, tenant)).toBe("refuse");
    }
  });

  test("only main stamps, only seed forwards production, and only its Search", () => {
    expect(decide("main", SEARCH, null)).toBe("stamp");
    expect(decide("seed", SEARCH, null)).toBe("refuse");
    expect(decide("seed", SEARCH, "production")).toBe("forward");
    expect(decide("seed", `${SEARCH}/`, "production")).toBe("refuse");
    expect(decide("seed", SEARCH_FOO, "production")).toBe("refuse");
    expect(decide("main", SEARCH, "production")).toBe("refuse");
  });

  test("an unknown role is refused everything", () => {
    expect(decide("other", SEARCH, "test")).toBe("refuse");
  });
});

describe("checkLog", () => {
  const call = (
    role: string,
    tenant: string | null,
    method = "/x.Portfolio/Search",
    extra: Record<string, unknown> = {}
  ) =>
    JSON.stringify({
      role,
      method,
      tenant,
      stamped: role === "main" && tenant === null,
      refused: false,
      ...extra,
    });
  const marker = (name: string) => JSON.stringify({ marker: name });
  const write = (...lines: string[]) =>
    writeFileSync(log, lines.join("\n") + "\n");

  test("fails a log with no calls", () => {
    write(marker("server"));
    const result = checkLog(log);
    expect(result.ok).toBe(false);
    expect(result.problems).toContain("no broker calls were logged");
  });

  test("fails when a required step made no calls through the proxy", () => {
    write(
      marker("seed"),
      call("seed", "test"),
      marker("server"),
      marker("e2e")
    );
    const result = checkLog(log, { require: ["seed", "server", "e2e"] });
    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      'no broker calls during the "server" step',
      'no broker calls during the "e2e" step',
    ]);
  });

  test("passes when every step made calls its role may make", () => {
    write(
      marker("seed"),
      call("seed", "production", SEARCH),
      call("seed", "test"),
      marker("server"),
      call("main", null),
      marker("e2e"),
      call("main", "test")
    );
    const result = checkLog(log, { require: ["seed", "server", "e2e"] });
    expect(result.problems).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.calls).toBe(4);
  });

  test("a main-role production Security/Search is bad, even in the seed section", () => {
    write(marker("seed"), call("main", "production", SEARCH));
    const result = checkLog(log);
    expect(result.ok).toBe(false);
    expect(result.bad).toHaveLength(1);
  });

  test("a seed-role production Security/Search is good, even after the server marker", () => {
    write(marker("seed"), marker("server"), call("seed", "production", SEARCH));
    expect(checkLog(log).ok).toBe(true);
  });

  test("a refused call fails the log", () => {
    write(call("main", "test", "/x.Portfolio/Search", { refused: true }));
    expect(checkLog(log).ok).toBe(false);
  });

  test("a required method with no allowed call in its section fails", () => {
    const portfolio = "/fintekkers.services.portfolio_service.Portfolio/Search";
    const position = "/fintekkers.services.position_service.Position/Search";
    write(
      marker("server"),
      call("main", null, position),
      marker("e2e"),
      call("main", null, portfolio),
      call("main", "production", SEARCH, { refused: true })
    );
    const result = checkLog(log, {
      requireMethods: {
        e2e: ["Portfolio/Search", "Security/Search", "Position/Search"],
      },
    });
    expect(result.problems).toEqual([
      expect.stringContaining("refused or not allowed"),
      'no Security/Search call during the "e2e" step',
      'no Position/Search call during the "e2e" step',
    ]);
  });

  test("fails a malformed line", () => {
    write(call("main", "test"), "{not json");
    expect(checkLog(log).problems).toEqual(["line 2 is not JSON"]);
  });
});
