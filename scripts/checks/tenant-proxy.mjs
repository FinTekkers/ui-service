#!/usr/bin/env node
/**
 * US-436: the e2e run's only way to the broker. A plain HTTP/2 (h2c)
 * passthrough that e2e.sh starts on a free port and points BROKER_HOST and
 * FT_BROKER_URL at, so the server, the Playwright workers, the probes and
 * the seed all reach the broker through it.
 *
 * Two roles, one rule (`decide`):
 * - `main` (the server, specs and probes): a call tagged exactly `test` is
 *   forwarded. A call with no `x-fintekkers-tenant` is stamped `test` and
 *   forwarded: the ledger-models wrapper clients send none, and the broker
 *   would read that as `production` (owner ruling, 22 Dec). Any other
 *   tenant, `production` included, is refused.
 * - `seed` (scripts/seed-e2e-tenant.ts only): `test` is forwarded, and
 *   `production` only for the read-only Security/Search the seed mirrors
 *   live securities with. Every other call is refused, writes above all.
 *   e2e.sh stops this proxy before the server starts.
 *
 * A refused call is answered here with FAILED_PRECONDITION and never
 * reaches the broker, so a run that lost its tenant fails instead of
 * falling back to production (guardrail 1).
 *
 * Every call is logged as one JSONL line,
 * `{"role","method","tenant","stamped","refused"}`, with `tenant` as the
 * caller sent it (null when absent). Nothing else from the request is
 * logged: never x-api-key (guardrail 3). Response headers, messages and
 * trailers are copied as they come, so server streams and upstream errors
 * reach the caller unchanged.
 *
 * CLI:
 *   node scripts/checks/tenant-proxy.mjs --role main|seed --log <file>
 *       [--upstream 127.0.0.1:8085]
 *     prints `tenant-proxy: listening <port>` once it accepts calls.
 *   node scripts/checks/tenant-proxy.mjs --check <file> [--require a,b,…]
 *       [--require-methods <section>:<Service/Method>,…]
 *     exits 1 when the log has no calls, a refused call, a call its role
 *     may not make, a malformed line, a required section (a
 *     `{"marker":…}` line e2e.sh writes before each step) with no calls, or
 *     a required method with no allowed call in its section.
 */
import http2 from "node:http2";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const TENANT_HEADER = "x-fintekkers-tenant";
export const REQUIRED_TENANT = "test";
export const PRODUCTION_TENANT = "production";
/** The one call the seed role may send as `production`: a read. */
export const SEED_PRODUCTION_METHOD =
  "/fintekkers.services.security_service.Security/Search";
export const ROLES = ["main", "seed"];
const GRPC_FAILED_PRECONDITION = "9";
const GRPC_UNAVAILABLE = "14";
const END_STREAM = http2.constants.NGHTTP2_FLAG_END_STREAM;

const ignore = () => undefined;

// Hop-specific request headers the client session sets itself.
const DROPPED_REQUEST_HEADERS = new Set([":authority", ":scheme"]);

/**
 * What the proxy does with a call: "forward" it as sent, "stamp" it with
 * tenant `test` and forward it, or "refuse" it. `tenant` is the header as
 * sent, null when absent. Exact matches only: `Test`, `test ` and
 * `production, test` are refused, as is any path but Security/Search.
 * @param {string} role
 * @param {string} method
 * @param {string | null} tenant
 * @returns {"forward" | "stamp" | "refuse"}
 */
export function decide(role, method, tenant) {
  if (!ROLES.includes(role)) return "refuse";
  if (tenant === REQUIRED_TENANT) return "forward";
  if (role === "main" && tenant === null) return "stamp";
  if (
    role === "seed" &&
    tenant === PRODUCTION_TENANT &&
    method === SEED_PRODUCTION_METHOD
  ) {
    return "forward";
  }
  return "refuse";
}

/**
 * True when `role` may make this call (forwarded or stamped).
 * @param {string} role
 * @param {string} method
 * @param {string | null} tenant
 */
export function isAllowed(role, method, tenant) {
  return decide(role, method, tenant) !== "refuse";
}

/**
 * @param {string} role
 * @param {string | null} tenant
 */
function refusal(role, tenant) {
  if (role === "seed" && tenant === PRODUCTION_TENANT) {
    return "production is read-only: Security/Search only";
  }
  return `tenant must be ${REQUIRED_TENANT}`;
}

/** grpc-message's percent-encoding: only '%' and bytes outside printable
 * ASCII, as the gRPC HTTP/2 spec has it.
 * @param {string} text
 */
function grpcMessage(text) {
  return Array.from(Buffer.from(text, "utf8"))
    .map((byte) =>
      byte >= 0x20 && byte <= 0x7e && byte !== 0x25
        ? String.fromCharCode(byte)
        : `%${byte.toString(16).toUpperCase().padStart(2, "0")}`
    )
    .join("");
}

/**
 * @param {http2.ServerHttp2Stream} stream
 * @param {string} code
 * @param {string} message
 */
function grpcError(stream, code, message) {
  if (stream.destroyed || stream.closed) return;
  if (stream.headersSent) {
    stream.close(http2.constants.NGHTTP2_INTERNAL_ERROR);
    return;
  }
  stream.respond(
    {
      ":status": 200,
      "content-type": "application/grpc",
      "grpc-status": code,
      "grpc-message": grpcMessage(message),
    },
    { endStream: true }
  );
}

/**
 * Starts the proxy. `upstream` is `host:port` of the broker, `log` the JSONL
 * file, `role` "main" or "seed". Resolves once listening, with the bound
 * port and a close().
 * @param {{ upstream: string, log: string, role: string, port?: number,
 *   host?: string }} options
 * @returns {Promise<{ port: number, close(): Promise<void> }>}
 */
export function startProxy({
  upstream,
  log,
  role,
  port = 0,
  host = "127.0.0.1",
}) {
  if (!ROLES.includes(role)) {
    return Promise.reject(new Error(`tenant-proxy: unknown role ${role}`));
  }
  /** @type {http2.ClientHttp2Session | null} */
  let session = null;
  /** @returns {http2.ClientHttp2Session} */
  const upstreamSession = () => {
    if (session && !session.closed && !session.destroyed) return session;
    session = http2.connect(`http://${upstream}`);
    const own = session;
    // Errors surface on each stream; a dead session is replaced on next use.
    own.on("error", ignore);
    own.on("close", () => {
      if (session === own) session = null;
    });
    return own;
  };

  const server = http2.createServer();
  // Callers' sessions, so close() needn't wait for idle channels.
  const sessions = new Set();
  server.on("session", (s) => {
    sessions.add(s);
    s.on("close", () => sessions.delete(s));
  });
  server.on("stream", (stream, headers) => {
    const method = String(headers[":path"] ?? "");
    const raw = headers[TENANT_HEADER];
    // Repeated headers arrive joined ("production, test"): never `test`.
    const tenant =
      raw === undefined
        ? null
        : Array.isArray(raw)
        ? raw.join(", ")
        : String(raw);
    const action = decide(role, method, tenant);
    appendFileSync(
      log,
      JSON.stringify({
        role,
        method,
        tenant,
        stamped: action === "stamp",
        refused: action === "refuse",
      }) + "\n"
    );
    // A caller that goes away mid-call surfaces as an error: nothing to do.
    stream.on("error", ignore);

    if (action === "refuse") {
      // Drain and drop the request body; the broker never sees this call.
      stream.resume();
      grpcError(stream, GRPC_FAILED_PRECONDITION, refusal(role, tenant));
      return;
    }

    /** @type {http2.OutgoingHttpHeaders} */
    const forwarded = {};
    for (const [name, value] of Object.entries(headers)) {
      if (!DROPPED_REQUEST_HEADERS.has(name)) forwarded[name] = value;
    }
    if (action === "stamp") forwarded[TENANT_HEADER] = REQUIRED_TENANT;
    let request;
    try {
      request = upstreamSession().request(forwarded);
    } catch (error) {
      grpcError(
        stream,
        GRPC_UNAVAILABLE,
        `tenant-proxy: ${/** @type {Error} */ (error).message}`
      );
      return;
    }

    /** @type {http2.IncomingHttpHeaders | null} */
    let trailers = null;
    request.on("response", (responseHeaders, flags) => {
      if (stream.destroyed || stream.closed) return;
      // A trailers-only response (an error with no messages) must stay one
      // HEADERS frame, or the client reads its status as missing.
      if (flags & END_STREAM) {
        stream.respond(responseHeaders, { endStream: true });
        return;
      }
      stream.respond(responseHeaders, { waitForTrailers: true });
      stream.on("wantTrailers", () =>
        stream.sendTrailers(
          /** @type {http2.OutgoingHttpHeaders} */ (trailers ?? {})
        )
      );
      request.pipe(stream);
    });
    request.on("trailers", (t) => {
      trailers = t;
    });
    request.on("error", (error) => {
      grpcError(stream, GRPC_UNAVAILABLE, `tenant-proxy: ${error.message}`);
    });
    request.on("close", () => {
      if (!stream.headersSent && !stream.closed) {
        grpcError(
          stream,
          GRPC_UNAVAILABLE,
          `tenant-proxy: upstream closed the stream (${request.rstCode})`
        );
      }
    });
    // The caller cancelled (or went away): cancel upstream too.
    stream.on("close", () => {
      if (!request.closed) request.close(http2.constants.NGHTTP2_CANCEL);
    });
    stream.pipe(request);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve({
        port: /** @type {import("node:net").AddressInfo} */ (server.address())
          .port,
        close: () =>
          /** @type {Promise<void>} */ (
            new Promise((done) => {
              server.close(() => done());
              for (const s of sessions) s.destroy();
              session?.destroy();
            })
          ),
      });
    });
  });
}

/**
 * Judges a proxy log. A call is bad when it was refused or its own `role`
 * may not make it (`isAllowed`); the section it sits in never makes a call
 * good. `require` lists marker sections that must each hold at least one
 * call. `requireMethods` maps a section to methods (a `Service/Method`
 * suffix of the path) it must hold an allowed call of. Returns `ok`, the
 * call count, the bad calls, per-method and per-section counts and the
 * problems found.
 * @typedef {{ role: string, method: string, tenant: string | null,
 *   stamped?: boolean, refused?: boolean }} LogCall
 * @param {string} path
 * @param {{ require?: string[], requireMethods?: Record<string, string[]> }}
 *   [options]
 */
export function checkLog(path, { require = [], requireMethods = {} } = {}) {
  /** @type {LogCall[]} */
  const calls = [];
  /** @type {LogCall[]} */
  const bad = [];
  /** @type {string[]} */
  const problems = [];
  /** @type {Map<string, number>} */
  const perSection = new Map();
  /** @type {Map<string, number>} */
  const perMethod = new Map();
  /** @type {Map<string, Set<string>>} */
  const sectionMethods = new Map();
  /** @type {string | null} */
  let section = null;
  const lines = readFileSync(path, "utf8").split("\n");
  lines.forEach((line, index) => {
    if (!line.trim()) return;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      problems.push(`line ${index + 1} is not JSON`);
      return;
    }
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
      problems.push(`line ${index + 1} is not an object`);
      return;
    }
    if (Object.hasOwn(entry, "marker")) {
      section = String(entry.marker);
      if (!perSection.has(section)) perSection.set(section, 0);
      return;
    }
    if (
      typeof entry.method !== "string" ||
      typeof entry.role !== "string" ||
      !Object.hasOwn(entry, "tenant") ||
      (entry.tenant !== null && typeof entry.tenant !== "string")
    ) {
      problems.push(`line ${index + 1} has no role, method or tenant`);
      return;
    }
    calls.push(entry);
    perMethod.set(entry.method, (perMethod.get(entry.method) ?? 0) + 1);
    if (section !== null) {
      perSection.set(section, (perSection.get(section) ?? 0) + 1);
    }
    if (
      entry.refused !== false ||
      !isAllowed(entry.role, entry.method, entry.tenant)
    ) {
      bad.push(entry);
    } else if (section !== null) {
      const methods = sectionMethods.get(section) ?? new Set();
      methods.add(entry.method);
      sectionMethods.set(section, methods);
    }
  });
  if (calls.length === 0) problems.push("no broker calls were logged");
  if (bad.length > 0) {
    problems.push(
      `${bad.length} of ${calls.length} calls refused or not allowed: ` +
        bad
          .slice(0, 10)
          .map((c) => `${c.role} ${c.method} tenant=${c.tenant}`)
          .join(", ")
    );
  }
  for (const name of require) {
    if (!perSection.get(name)) {
      problems.push(`no broker calls during the "${name}" step`);
    }
  }
  for (const [name, methods] of Object.entries(requireMethods)) {
    const seen = [...(sectionMethods.get(name) ?? [])];
    for (const method of methods) {
      if (!seen.some((m) => m.endsWith(`.${method}`))) {
        problems.push(`no ${method} call during the "${name}" step`);
      }
    }
  }
  return {
    ok: problems.length === 0,
    calls: calls.length,
    bad,
    perMethod,
    perSection,
    problems,
  };
}

/**
 * @param {string[]} argv
 * @param {string} flag
 */
function argValue(argv, flag) {
  const i = argv.indexOf(flag);
  return i >= 0 ? argv[i + 1] : undefined;
}

/** @param {string[]} argv */
async function cli(argv) {
  const checkPath = argValue(argv, "--check");
  if (checkPath) {
    const required = (argValue(argv, "--require") ?? "")
      .split(",")
      .filter(Boolean);
    // --require-methods e2e:Portfolio/Search,Security/Search
    /** @type {Record<string, string[]>} */
    const requireMethods = {};
    const spec = argValue(argv, "--require-methods");
    if (spec) {
      const [name, list = ""] = spec.split(":");
      requireMethods[name] = list.split(",").filter(Boolean);
    }
    const result = checkLog(checkPath, { require: required, requireMethods });
    for (const [method, count] of [...result.perMethod].sort()) {
      console.log(`tenant-proxy: ${count}\t${method}`);
    }
    for (const [name, count] of result.perSection) {
      console.log(`tenant-proxy: step ${name}: ${count} calls`);
    }
    if (!result.ok) {
      console.error(`tenant-proxy: FAIL ${result.problems.join("; ")}`);
      return 1;
    }
    console.log(
      `tenant-proxy: OK ${result.calls} calls, none refused, production only for the seed's Security/Search`
    );
    return 0;
  }
  const log = argValue(argv, "--log");
  const role = argValue(argv, "--role");
  if (!log || !role || !ROLES.includes(role)) {
    console.error(
      "tenant-proxy: pass --role main|seed --log <file>, or --check <file>"
    );
    return 2;
  }
  const upstream = argValue(argv, "--upstream") ?? "127.0.0.1:8085";
  const proxy = await startProxy({
    upstream,
    log,
    role,
    port: Number(argValue(argv, "--port") ?? 0),
  });
  console.log(`tenant-proxy: listening ${proxy.port}`);
  const stop = () => proxy.close().then(() => process.exit(0));
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const code = await cli(process.argv.slice(2));
  if (code !== null) process.exit(code);
}
