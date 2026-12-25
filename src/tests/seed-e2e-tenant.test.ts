// @vitest-environment node
/**
 * US-436: scripts/lib/seed-e2e-tenant.ts against an in-memory fake of
 * tenant `test` (no services; e2e.sh runs the real seed twice and
 * --verify against ledger_test).
 * - Metric 2: a second run writes nothing and leaves exactly one
 *   ValuationTest and one SOMA portfolio; so do two runs at once. Junk and
 *   duplicate seeded names are deleted; fresh probes and fresh
 *   spec-created portfolios are kept.
 * - Guardrail 1: no `test` tenant, no seed proxy URL or a direct broker or
 *   backend port: exit 2 before any call. `test` unavailable: exit 1, no
 *   write and no retry.
 * - Guardrail 3: the API key reaches no log or error line.
 * - Guardrail 4: SeedDeps is the seed's only way to the ledger.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test, vi } from "vitest";
import Decimal from "decimal.js";
import {
  BondDetailsProto,
  CashDetailsProto,
  SecurityProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { PortfolioProto } from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import { IdentifierProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types.js";
import { SOMA_PORTFOLIO_NAME } from "$lib/server/requests/soma";
import { toDecimalProto } from "$lib/decimal";
import { makeProbeName } from "./probe-cleanup";
import {
  FIXTURE_PORTFOLIOS,
  SOMA_PORTFOLIO,
  VALUATION_TEST,
  guard,
  main,
  SOMA_FIRST_WEEK,
  SOMA_PRIOR_WEEK,
  planSecurities,
  somaTrades,
  splitPar,
  uuid5,
  uuidHexOf,
  uuidProtoOf,
  type SeedDeps,
} from "../../scripts/lib/seed-e2e-tenant";

const NOW = new Date("2026-12-22T12:00:00Z");
const MINUTE = 60_000;
const SENTINEL_KEY = "sentinel-key-436";
const ENV = {
  FINTEKKERS_TENANT: "test",
  FT_SEED_BROKER_URL: "127.0.0.1:41234",
  FT_SEED_API_KEY: SENTINEL_KEY,
};
const USD_UUID = "00000000000000010000000000000001";

function date(iso: string): LocalDateProto {
  const [y, m, d] = iso.split("-").map(Number);
  return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
}

function identifier(type: IdentifierTypeProto, value: string) {
  return new IdentifierProto()
    .setIdentifierType(type)
    .setIdentifierValue(value);
}

function usd(): SecurityProto {
  const s = new SecurityProto()
    .setProductType(ProductTypeProto.CURRENCY)
    .setAssetClass("CASH")
    .setIssuerName("USD")
    .setIdentifiersList([identifier(IdentifierTypeProto.CASH, "USD")])
    .setCashDetails(new CashDetailsProto().setCashId("USD"));
  stampOwn(s);
  s.setUuid(uuidProtoOf(USD_UUID));
  s.setAsOf(ZonedDateTime.from(new Date("1000-01-01T00:00:00Z")).toProto());
  return s;
}

function bond(
  uuidHex: string,
  cusip: string,
  productType: ProductTypeProto,
  issue: string,
  maturity: string
): SecurityProto {
  const s = new SecurityProto()
    .setProductType(productType)
    .setAssetClass("RATES")
    .setIssuerName("US Government")
    .setIdentifiersList([identifier(IdentifierTypeProto.CUSIP, cusip)])
    .setSettlementCurrency(usd())
    .setBondDetails(
      new BondDetailsProto()
        .setIssueDate(date(issue))
        .setDatedDate(date(issue))
        .setMaturityDate(date(maturity))
        .setFaceValue(toDecimalProto("1000"))
        .setCouponRate(toDecimalProto("4.25"))
    );
  stampOwn(s);
  s.setUuid(uuidProtoOf(uuidHex));
  s.setAsOf(ZonedDateTime.from(new Date(`${issue}T00:00:00Z`)).toProto());
  return s;
}

/** The live ledger: USD, ValuationTest's 3 CUSIPs and one SOMA bill. */
function liveSecurities(): SecurityProto[] {
  return [
    usd(),
    bond(
      "aa000000000000000000000000000001",
      "91282CJG7",
      ProductTypeProto.TREASURY_NOTE,
      "2023-10-31",
      "2028-10-31"
    ),
    bond(
      "aa000000000000000000000000000002",
      "912810RL4",
      ProductTypeProto.TIPS,
      "2015-02-27",
      "2045-02-15"
    ),
    bond(
      "aa000000000000000000000000000003",
      "91282CQM6",
      ProductTypeProto.TREASURY_FRN,
      "2026-04-30",
      "2028-04-30"
    ),
    // In soma-2026-11-04.ledger-par.json: one SOMA trade at 2026-11-04.
    bond(
      "aa000000000000000000000000000004",
      "912797SU2",
      ProductTypeProto.TBILL,
      "2026-06-01",
      "2027-06-01"
    ),
  ];
}

function portfolio(name: string, uuidHex: string, asOf: Date): PortfolioProto {
  const p = new PortfolioProto();
  stampOwn(p);
  p.setUuid(uuidProtoOf(uuidHex));
  p.setPortfolioName(name);
  p.setAsOf(ZonedDateTime.from(asOf).toProto());
  return p;
}

const versionKey = (s: SecurityProto) =>
  `${uuidHexOf(s.getUuid())}@${s.getAsOf()?.getTimestamp()?.getSeconds()}`;

/** Tenant `test`, in memory. Every op yields first, so runs interleave. */
class FakeLedger {
  securities = new Map<string, SecurityProto>([[versionKey(usd()), usd()]]);
  portfolios = new Map<string, PortfolioProto>();
  transactions = new Map<string, TransactionProto>();
  writes: string[] = [];
  calls: string[] = [];
  live = liveSecurities();

  constructor(portfolios: PortfolioProto[] = []) {
    for (const p of portfolios) this.portfolios.set(uuidHexOf(p.getUuid()), p);
  }

  names(): string[] {
    return [...this.portfolios.values()]
      .map((p) => p.getPortfolioName())
      .sort();
  }

  deps(overrides: Partial<SeedDeps> = {}, lines: string[] = []): SeedDeps {
    const tick = () => new Promise((done) => setTimeout(done, 0));
    const op =
      <A extends unknown[], R>(name: string, body: (...args: A) => R) =>
      async (...args: A): Promise<R> => {
        this.calls.push(name);
        await tick();
        return body(...args);
      };
    return {
      liveSecurities: op("liveSecurities", () =>
        this.live.map((s) => s.clone())
      ),
      testSecurities: op("testSecurities", () =>
        [...this.securities.values()].map((s) => s.clone())
      ),
      writeSecurity: op("writeSecurity", (s: SecurityProto) => {
        this.writes.push(`security ${versionKey(s)}`);
        this.securities.set(versionKey(s), s.clone());
      }),
      deleteSecurity: op("deleteSecurity", (uuid: string) => {
        this.writes.push(`delete security ${uuid}`);
        for (const [key, s] of this.securities) {
          if (uuidHexOf(s.getUuid()) === uuid) this.securities.delete(key);
        }
      }),
      portfolios: op("portfolios", () =>
        [...this.portfolios.values()].map((p) => p.clone())
      ),
      writePortfolio: op("writePortfolio", (p: PortfolioProto) => {
        this.writes.push(`portfolio ${p.getPortfolioName()}`);
        this.portfolios.set(uuidHexOf(p.getUuid()), p.clone());
      }),
      deletePortfolio: op("deletePortfolio", (uuid: string) => {
        this.writes.push(`delete ${uuid}`);
        const name = this.portfolios.get(uuid)?.getPortfolioName();
        this.portfolios.delete(uuid);
        for (const [id, t] of this.transactions) {
          if (uuidHexOf(t.getPortfolio()?.getUuid()) === uuid || !name) {
            this.transactions.delete(id);
          }
        }
      }),
      transactions: op("transactions", (name: string) =>
        [...this.transactions.values()]
          .filter((t) => t.getPortfolio()?.getPortfolioName() === name)
          .map((t) => t.clone())
      ),
      writeTransaction: op("writeTransaction", (t: TransactionProto) => {
        this.writes.push(`transaction ${uuidHexOf(t.getUuid())}`);
        this.transactions.set(uuidHexOf(t.getUuid()), t.clone());
      }),
      log: (line) => lines.push(line),
      error: (line) => lines.push(line),
      ...overrides,
    };
  }
}

const hex = (n: number) => n.toString(16).padStart(32, "0");

/** tenant `test` as found: junk, a duplicate ValuationTest, a stale and a
 * fresh probe, and a fresh portfolio an overlapping run's spec made. */
function seededJunk(): PortfolioProto[] {
  const stale = NOW.getTime() - 2 * 60 * MINUTE;
  const fresh = NOW.getTime() - 10 * MINUTE;
  return [
    portfolio("Test portfolio", hex(1), new Date("2026-10-01T00:00:00Z")),
    portfolio("dummy portfolio: 40", hex(2), new Date("2026-10-02T00:00:00Z")),
    portfolio(VALUATION_TEST, hex(3), new Date("2026-10-27T00:00:00Z")),
    portfolio(makeProbeName(stale), hex(4), new Date(stale)),
    portfolio(makeProbeName(fresh), hex(5), new Date(fresh)),
    portfolio(
      "another run's portfolio",
      hex(6),
      new Date(NOW.getTime() - 5 * MINUTE)
    ),
  ];
}

const run = (ledger: FakeLedger, verify = false, lines: string[] = []) =>
  main(ENV, () => ledger.deps({}, lines), {
    verify,
    now: () => NOW,
    report: { log: (l) => lines.push(l), error: (l) => lines.push(l) },
  });

describe("metric 2: the seed is idempotent", () => {
  test("a second run writes nothing and leaves one of each seeded portfolio", async () => {
    const ledger = new FakeLedger(seededJunk());
    expect(await run(ledger)).toBe(0);
    const first = ledger.writes.length;
    // 4 new securities (USD is there), and ValuationTest's 4 buys plus
    // SOMA's trades in the 4 CUSIPs.
    expect(ledger.writes.filter((w) => w.startsWith("security"))).toHaveLength(
      4
    );
    const transactions = [...ledger.transactions.values()];
    expect(
      transactions.filter(
        (t) => t.getPortfolio()?.getPortfolioName() === VALUATION_TEST
      )
    ).toHaveLength(4);
    expect(
      transactions.filter(
        (t) => t.getPortfolio()?.getPortfolioName() === SOMA_PORTFOLIO
      ).length
    ).toBeGreaterThan(0);

    expect(await run(ledger)).toBe(0);
    expect(ledger.writes).toHaveLength(first);
    expect(ledger.names()).toEqual(
      [
        "Federal Reserve SOMA Holdings",
        "ValuationTest",
        "another run's portfolio",
        makeProbeName(NOW.getTime() - 10 * MINUTE),
      ].sort()
    );
    expect(ledger.portfolios.get(uuid5(VALUATION_TEST))).toBeDefined();
    expect(ledger.portfolios.get(uuid5(SOMA_PORTFOLIO))).toBeDefined();
  });

  test("junk, a stale probe and a duplicate seeded name are deleted; fresh portfolios are kept", async () => {
    const ledger = new FakeLedger(seededJunk());
    expect(await run(ledger)).toBe(0);
    const deleted = ledger.writes.filter((w) => w.startsWith("delete")).sort();
    expect(deleted).toEqual([1, 2, 3, 4].map((n) => `delete ${hex(n)}`));
  });

  test("two runs at once converge, and a third writes nothing", async () => {
    const once = new FakeLedger(seededJunk());
    expect(await run(once)).toBe(0);
    const ledger = new FakeLedger(seededJunk());
    const codes = await Promise.all([run(ledger), run(ledger)]);
    expect(codes).toEqual([0, 0]);
    const names = ledger.names();
    expect(names.filter((n) => n === VALUATION_TEST)).toHaveLength(1);
    expect(names.filter((n) => n === SOMA_PORTFOLIO)).toHaveLength(1);
    expect([...ledger.transactions.keys()].sort()).toEqual(
      [...once.transactions.keys()].sort()
    );
    const before = ledger.writes.length;
    expect(await run(ledger)).toBe(0);
    expect(ledger.writes).toHaveLength(before);
  });

  test("--verify writes nothing: it fails before the seed, passes after", async () => {
    const ledger = new FakeLedger(seededJunk());
    const lines: string[] = [];
    expect(await run(ledger, true, lines)).toBe(1);
    expect(ledger.writes).toEqual([]);
    expect(lines.join("\n")).toContain(
      '0 "Federal Reserve SOMA Holdings" portfolios, not 1'
    );
    expect(await run(ledger)).toBe(0);
    const before = ledger.writes.length;
    expect(await run(ledger, true)).toBe(0);
    expect(ledger.writes).toHaveLength(before);
  });

  test("--verify fails on two of a seeded name", async () => {
    const ledger = new FakeLedger();
    expect(await run(ledger)).toBe(0);
    ledger.portfolios.set(hex(9), portfolio(SOMA_PORTFOLIO, hex(9), NOW));
    const lines: string[] = [];
    expect(await run(ledger, true, lines)).toBe(1);
    expect(lines.join("\n")).toContain(
      '2 "Federal Reserve SOMA Holdings" portfolios, not 1'
    );
  });
});

describe("guardrail 1: test only, through the seed proxy, no fallback", () => {
  test.each([
    ["tenant production", { FINTEKKERS_TENANT: "production" }],
    ["no tenant", { FINTEKKERS_TENANT: undefined }],
    ["no seed proxy URL", { FT_SEED_BROKER_URL: undefined }],
    ["the broker directly", { FT_SEED_BROKER_URL: "127.0.0.1:8085" }],
    ["the live ledger directly", { FT_SEED_BROKER_URL: "127.0.0.1:8082" }],
    ["the broker's port 80", { FT_SEED_BROKER_URL: "localhost:80" }],
    [
      "the test ledger directly",
      { FT_SEED_BROKER_URL: "http://127.0.0.1:8092" },
    ],
    ["no API key", { FT_SEED_API_KEY: "" }],
  ])("refuses %s: exit 2, no call made", async (_label, change) => {
    const makeDeps = vi.fn();
    const lines: string[] = [];
    const code = await main({ ...ENV, ...change }, makeDeps, {
      report: { log: (l) => lines.push(l), error: (l) => lines.push(l) },
    });
    expect(code).toBe(2);
    expect(makeDeps).not.toHaveBeenCalled();
    expect(lines.join("\n")).toContain("refused, nothing written");
    expect(lines.join("\n")).not.toContain(SENTINEL_KEY);
  });

  test("the seed proxy's port passes the guard", () => {
    expect(guard(ENV)).toBeNull();
  });

  test("tenant test unavailable: exit 1, no write, no retry, no other tenant", async () => {
    const ledger = new FakeLedger(seededJunk());
    const unavailable = Object.assign(
      new Error("14 UNAVAILABLE: tenant test is down"),
      {
        code: 14,
      }
    );
    const lines: string[] = [];
    const code = await main(
      ENV,
      () =>
        ledger.deps(
          {
            testSecurities: async () => {
              ledger.calls.push("testSecurities");
              throw unavailable;
            },
          },
          lines
        ),
      { now: () => NOW }
    );
    expect(code).toBe(1);
    expect(ledger.writes).toEqual([]);
    expect(ledger.calls.filter((c) => c === "testSecurities")).toHaveLength(1);
    expect(ledger.calls.filter((c) => c === "liveSecurities")).toHaveLength(1);
    expect(lines.join("\n")).toContain("UNAVAILABLE");
  });
});

describe("guardrail 3: the key is never printed", () => {
  test("not by a run, a verify or a failing write", async () => {
    const ledger = new FakeLedger(seededJunk());
    const lines: string[] = [];
    const seen: string[] = [];
    const code = await main(
      ENV,
      ({ apiKey }) => {
        seen.push(apiKey);
        return ledger.deps(
          {
            writeTransaction: async () => {
              throw new Error("13 INTERNAL: failed to create transaction");
            },
          },
          lines
        );
      },
      {
        now: () => NOW,
        report: { log: (l) => lines.push(l), error: (l) => lines.push(l) },
      }
    );
    expect(code).toBe(1);
    expect(seen).toEqual([SENTINEL_KEY]);
    expect(await run(ledger, true, lines)).toBe(1);
    expect(lines.length).toBeGreaterThan(3);
    expect(lines.join("\n")).not.toContain(SENTINEL_KEY);
  });
});

describe("guardrail 4: SeedDeps is the only writer", () => {
  test("the seed library opens no client of its own", () => {
    const src = readFileSync(
      path.resolve("scripts/lib/seed-e2e-tenant.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/@grpc\/grpc-js/);
    expect(src).not.toMatch(/_grpc_pb/);
    expect(src).not.toMatch(/getServiceConnection|wrappers\/services\//);
  });

  test("the entry point sends production for the live Security/Search only", () => {
    const src = readFileSync(
      path.resolve("scripts/seed-e2e-tenant.ts"),
      "utf8"
    );
    expect(src.match(/searchSecurities\("production"\)/g)).toHaveLength(1);
    expect(src.match(/metadata\(tenant, apiKey\)/g)).toHaveLength(1);
    // Every other call: test.
    expect(src.match(/metadata\("test", apiKey\)/g)).toHaveLength(6);
    expect(src).not.toMatch(/metadata\("production"/);
  });
});

describe("plans", () => {
  test("SOMA_PORTFOLIO is the page's SOMA portfolio", () => {
    expect(SOMA_PORTFOLIO).toBe(SOMA_PORTFOLIO_NAME);
  });

  test("uuid5 is a stable version-5 UUID per name", () => {
    expect(uuid5(VALUATION_TEST)).toBe(uuid5(VALUATION_TEST));
    expect(uuid5(VALUATION_TEST)).not.toBe(uuid5(SOMA_PORTFOLIO));
    expect(uuid5(VALUATION_TEST)).toMatch(
      /^[0-9a-f]{12}5[0-9a-f]{3}[89ab][0-9a-f]{15}$/
    );
  });

  test("a test-only security holding a live identifier is deleted, then the live one mirrored", async () => {
    const junk = bond(
      hex(77),
      "91282CJG7",
      ProductTypeProto.TREASURY_NOTE,
      "2020-01-01",
      "2030-01-01"
    );
    const plan = planSecurities(liveSecurities(), [usd(), junk]);
    expect(plan.conflicts).toEqual([
      `${IdentifierTypeProto.CUSIP}:91282CJG7 test=${hex(77)}`,
    ]);
    expect(plan.remove).toEqual([hex(77)]);
    expect(plan.create).toHaveLength(4);

    const ledger = new FakeLedger();
    ledger.securities.set(versionKey(junk), junk);
    expect(await run(ledger)).toBe(0);
    expect(ledger.writes).toContain(`delete security ${hex(77)}`);
    expect(
      [...ledger.securities.values()].map((s) => uuidHexOf(s.getUuid()))
    ).toContain("aa000000000000000000000000000001");
    const before = ledger.writes.length;
    expect(await run(ledger, true)).toBe(0);
    expect(ledger.writes).toHaveLength(before);
  });

  // US-482: the seed never copies a live mortgage pool to `test` (LS-348).
  const pool = (issue: string) =>
    bond(
      hex(80),
      "3140XRUK1",
      ProductTypeProto.MORTGAGE_BACKED,
      issue,
      "2055-01-01"
    );
  const treasury = (issue: string) =>
    bond(
      hex(81),
      "91282CKZ3",
      ProductTypeProto.TREASURY_NOTE,
      issue,
      "2031-07-15"
    );
  const writtenUuids = (plan: {
    create: SecurityProto[];
    update: SecurityProto[];
  }) => [...plan.create, ...plan.update].map((s) => uuidHexOf(s.getUuid()));

  test("a live mortgage pool test lacks is not created; a live Treasury is", () => {
    const plan = planSecurities(
      [usd(), pool("2025-01-01"), treasury("2024-07-15")],
      [usd()]
    );
    expect(plan.create.map((s) => uuidHexOf(s.getUuid()))).toEqual([hex(81)]);
    expect(plan.update).toEqual([]);
    expect(writtenUuids(plan)).not.toContain(hex(80));
  });

  test("a live mortgage pool test holds an older version of is not updated; a live Treasury is", () => {
    const plan = planSecurities(
      [usd(), pool("2025-01-01"), treasury("2024-07-15")],
      [usd(), pool("2024-01-01"), treasury("2024-01-15")]
    );
    expect(plan.create).toEqual([]);
    expect(plan.update.map((s) => uuidHexOf(s.getUuid()))).toEqual([hex(81)]);
    expect(writtenUuids(plan)).not.toContain(hex(80));
    expect(plan.remove).toEqual([]);
  });

  test("a mortgage pool in test is never deleted, even when it holds a live identifier", () => {
    const clash = bond(
      hex(82),
      "91282CJG7",
      ProductTypeProto.MORTGAGE_BACKED,
      "2020-01-01",
      "2050-01-01"
    );
    const plan = planSecurities(liveSecurities(), [usd(), clash]);
    expect(plan.conflicts).toEqual([]);
    expect(plan.remove).toEqual([]);
  });

  test("a test-only security held only by a junk portfolio's transactions is deleted after that portfolio", async () => {
    // As on tenant `test` (23 Dec): a test-only TBIL with a live identifier,
    // referenced by junk campaign portfolios' transactions. The ledger
    // refuses Security/Delete while a transaction references it.
    const junk = bond(
      hex(77),
      "91282CJG7",
      ProductTypeProto.TREASURY_NOTE,
      "2020-01-01",
      "2030-01-01"
    );
    const ledger = new FakeLedger([
      portfolio("campaign/junk", hex(1), new Date("2026-10-01T00:00:00Z")),
    ]);
    ledger.securities.set(versionKey(junk), junk);
    const holding = new TransactionProto();
    stampOwn(holding);
    holding.setUuid(uuidProtoOf(hex(90)));
    holding.setPortfolio(
      new PortfolioProto().setUuid(uuidProtoOf(hex(1))).setIsLink(true)
    );
    holding.setSecurity(
      new SecurityProto().setUuid(uuidProtoOf(hex(77))).setIsLink(true)
    );
    ledger.transactions.set(hex(90), holding);
    const deps = ledger.deps();
    const deleteSecurity = deps.deleteSecurity;
    deps.deleteSecurity = async (uuid) => {
      const held = [...ledger.transactions.values()].some(
        (t) => uuidHexOf(t.getSecurity()?.getUuid()) === uuid
      );
      if (held) throw new Error("Delete refused: referenced by transactions");
      return deleteSecurity(uuid);
    };
    expect(
      await main(ENV, () => deps, {
        now: () => NOW,
        report: { log: () => undefined, error: () => undefined },
      })
    ).toBe(0);
    const deletes = ledger.writes.filter((w) => w.startsWith("delete"));
    expect(deletes).toEqual([`delete ${hex(1)}`, `delete security ${hex(77)}`]);
  });

  test("the US-453 JEPI golden fixture portfolios are kept, whatever their age", async () => {
    expect(FIXTURE_PORTFOLIOS).toEqual([
      "JEPI golden owed",
      "JEPI golden settled",
    ]);
    const old = new Date("2026-10-01T00:00:00Z");
    const ledger = new FakeLedger([
      portfolio("JEPI golden owed", hex(11), old),
      portfolio("JEPI golden settled", hex(12), old),
      portfolio("Test portfolio", hex(13), old),
    ]);
    expect(await run(ledger)).toBe(0);
    expect(ledger.writes.filter((w) => w.startsWith("delete"))).toEqual([
      `delete ${hex(13)}`,
    ]);
    expect(ledger.names()).toEqual(
      expect.arrayContaining(["JEPI golden owed", "JEPI golden settled"])
    );
    expect(await run(ledger, true)).toBe(0);
  });

  test("SOMA holds one long bond from 2004Q2 to the prior week, adding trades only", () => {
    const live = liveSecurities();
    const long = bond(
      "aa000000000000000000000000000005",
      "912810FE3",
      ProductTypeProto.TREASURY_BOND,
      "1998-11-15",
      "2028-11-15"
    );
    const latest = (list: SecurityProto[]) =>
      new Map(list.map((s) => [uuidHexOf(s.getUuid()), s]));
    const trades = somaTrades(latest([...live, long])).trades;
    const first = trades.filter((t) => t.tradeDate === SOMA_FIRST_WEEK);
    expect(first).toEqual([
      expect.objectContaining({
        key: `${SOMA_FIRST_WEEK}:912810FE3`,
        cusip: "912810FE3",
        type: "BUY",
        quantity: "1000000000",
      }),
    ]);
    // Sold again in the prior week under its own key, beside the prior
    // week's own BUY of the bond: the week's holdings are unchanged.
    const prior = trades.filter(
      (t) => t.tradeDate === SOMA_PRIOR_WEEK && t.cusip === "912810FE3"
    );
    expect(prior.map((t) => [t.key, t.type])).toEqual([
      [`${SOMA_PRIOR_WEEK}:912810FE3:first`, "SELL"],
      [`${SOMA_PRIOR_WEEK}:912810FE3`, "BUY"],
    ]);
    expect(new Set(trades.map((t) => t.key)).size).toBe(trades.length);
  });

  test("splitPar keeps the total, weighted by the later week's par", () => {
    const split = splitPar(new Decimal(1001), ["A", "B", "C"], {
      A: "1",
      B: "3",
    });
    expect(split.map(([c, p]) => [c, p.toString()])).toEqual([
      ["A", "251"],
      ["B", "750"],
    ]);
    const even = splitPar(new Decimal(10), ["A", "B", "C"], {});
    expect(even.map(([, p]) => p.toString())).toEqual(["4", "3", "3"]);
  });
});
