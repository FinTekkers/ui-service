// @vitest-environment node
/**
 * US-436: the ledger-models wrapper clients the server uses (services and
 * LinkResolver) send no x-fintekkers-tenant. Under e2e.sh they must still
 * reach the broker only through the main tenant proxy, by BROKER_HOST, and
 * arrive tagged `test`. Each call here goes through a real `main` proxy to
 * a stub upstream, which records the tenant it got.
 */
import http2 from "node:http2";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { PortfolioService } from "@fintekkers/ledger-models/node/wrappers/services/portfolio-service/PortfolioService";
import { SecurityService } from "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService";
import { TransactionService } from "@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService";
import LinkResolver from "@fintekkers/ledger-models/node/wrappers/util/link-resolver";
import {
  Service,
  resolve,
  target,
} from "@fintekkers/ledger-models/node/wrappers/util/serviceaddress";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
// @ts-expect-error: a plain .mjs check script with no type declarations.
import { startProxy } from "../../scripts/checks/tenant-proxy.mjs";

let upstream: http2.Http2Server;
let proxy: { port: number; close(): Promise<void> };
let dir: string;
let log: string;
const seen: { method: string; tenant: string | null }[] = [];
const savedBrokerHost = process.env.BROKER_HOST;

beforeAll(async () => {
  // Every call: an OK stream with no messages.
  upstream = http2.createServer();
  upstream.on("stream", (stream, headers) => {
    const tenant = headers["x-fintekkers-tenant"];
    seen.push({
      method: String(headers[":path"]),
      tenant: tenant === undefined ? null : String(tenant),
    });
    stream.resume();
    stream.on("end", () => {
      stream.respond(
        { ":status": 200, "content-type": "application/grpc" },
        { waitForTrailers: true }
      );
      stream.on("wantTrailers", () =>
        stream.sendTrailers({ "grpc-status": "0" })
      );
      stream.end();
    });
  });
  await new Promise<void>((done) => upstream.listen(0, "127.0.0.1", done));
  dir = mkdtempSync(path.join(os.tmpdir(), "tenant-proxy-wrappers-"));
  log = path.join(dir, "calls.jsonl");
  proxy = await startProxy({
    upstream: `127.0.0.1:${(upstream.address() as { port: number }).port}`,
    log,
    role: "main",
  });
  process.env.BROKER_HOST = `127.0.0.1:${proxy.port}`;
});

afterAll(async () => {
  if (savedBrokerHost === undefined) delete process.env.BROKER_HOST;
  else process.env.BROKER_HOST = savedBrokerHost;
  await proxy?.close();
  await new Promise<void>((done) => upstream.close(() => done()));
  rmSync(dir, { recursive: true, force: true });
});

const asOf = () => ZonedDateTime.now().toProto();

/** The calls made since `from`, as the upstream saw them. */
const since = (from: number) => seen.slice(from);

describe("ledger-models wrappers under e2e.sh's BROKER_HOST", () => {
  test("every service address resolves to the proxy", () => {
    for (const service of Object.values(Service)) {
      expect(target(resolve(service))).toBe(`127.0.0.1:${proxy.port}`);
    }
  });

  test.each([
    [
      "PortfolioService.searchPortfolio",
      "Portfolio/Search",
      () =>
        new PortfolioService("key").searchPortfolio(
          asOf(),
          new PositionFilter()
        ),
    ],
    [
      "SecurityService.searchSecurity",
      "Security/Search",
      () =>
        new SecurityService("key").searchSecurity(asOf(), new PositionFilter()),
    ],
    [
      "TransactionService.searchTransaction",
      "Transaction/Search",
      () =>
        new TransactionService("key").searchTransaction(
          asOf(),
          new PositionFilter()
        ),
    ],
    [
      "LinkResolver.getPortfolio",
      "Portfolio/GetByIds",
      () => new LinkResolver({ apiKey: "key" }).getPortfolio(UUID.random()),
    ],
    [
      "LinkResolver.getSecurity",
      "Security/GetByIds",
      () => new LinkResolver({ apiKey: "key" }).getSecurity(UUID.random()),
    ],
  ])(
    "%s reaches the broker through the proxy, stamped test",
    async (_label, method, call) => {
      const from = seen.length;
      // The stub's empty answer can make a call reject; only the wire
      // matters here.
      await call().catch(() => undefined);
      const calls = since(from);
      expect(calls.map((c) => c.method)).toEqual([
        expect.stringMatching(new RegExp(`\\.${method}$`)),
      ]);
      expect(calls[0].tenant).toBe("test");
      const lines = readFileSync(log, "utf8").trim().split("\n");
      expect(JSON.parse(lines[lines.length - 1])).toMatchObject({
        role: "main",
        tenant: null,
        stamped: true,
        refused: false,
      });
    }
  );
});
