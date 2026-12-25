/**
 * US-453: loadIncome ($lib/server/income) and its requests
 * ($lib/server/requests/income). With the JEPI golden fixture:
 *  - each portfolio's DIVIDEND_INCOME is 409.06, its own figure, and the
 *    requests ask for that measure only, no P&L (metric 1);
 *  - the PENDING portfolio is 409.06 owed and 0 settled, the SETTLED one
 *    the reverse (metric 2);
 *  - an empty owed or settled result is "0"; a failed call or a missing
 *    measure is null ("—"), never 0 (ruling, 23 Dec).
 * Every name comes from @fintekkers/ledger-models (guardrail 2).
 *
 * @vitest-environment node
 */
import fs from "fs";
import path from "path";
import { describe, expect, test, vi } from "vitest";
import grpc from "@grpc/grpc-js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import util_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import product_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb.js";
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import portfolio_pkg from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import transaction_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import settlement_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/settlement_status_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import any_pkg from "google-protobuf/google/protobuf/any_pb.js";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { loadIncome, type IncomeDeps } from "$lib/server/income";
import {
  INCOME_FIELDS,
  INCOME_MEASURES,
  incomeRequest,
  owedPaymentsRequest,
  sharesHeldRequest,
} from "$lib/server/requests/income";
import {
  GOLDEN_CREDIT,
  US453_DIVIDEND_ID,
  US453_PENDING,
  US453_PORTFOLIOS,
  US453_SECURITIES,
  buildIncomePositions,
  buildPendingTransactions,
  type IncomeSearch,
  type Us453LedgerModels,
} from "./fixtures/income-us453";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { SettlementStatusProto } = settlement_pkg;

const LM: Us453LedgerModels = {
  PositionProto: position_pkg.PositionProto,
  FieldMapEntry: util_pkg.FieldMapEntry,
  MeasureMapEntry: util_pkg.MeasureMapEntry,
  FieldProto,
  MeasureProto,
  SecurityProto: security_pkg.SecurityProto,
  IdentifierProto: identifier_pkg.IdentifierProto,
  ProductTypeProto: product_type_pkg.ProductTypeProto,
  IdentifierTypeProto: identifier_type_pkg.IdentifierTypeProto,
  PortfolioProto: portfolio_pkg.PortfolioProto,
  TransactionProto: transaction_pkg.TransactionProto,
  TransactionTypeProto: transaction_type_pkg.TransactionTypeProto,
  SettlementStatusProto,
  LocalDateProto: local_date_pkg.LocalDateProto,
  Any: any_pkg.Any,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

const KEY = "sentinel-income-key";
const OWED = US453_PORTFOLIOS.owed;
const SETTLED = US453_PORTFOLIOS.settled;

/** The request's SETTLEMENT_STATUS filter value, or ALL with none. */
function searchOf(request: any): IncomeSearch {
  const filter = request
    .getFilterFields()
    ?.getFiltersList()
    .find((f: any) => f.getField() === FieldProto.SETTLEMENT_STATUS);
  return filter ? (filter.getStringValue() as IncomeSearch) : "ALL";
}

const grpcError = (code: number) =>
  Object.assign(new Error(`grpc ${code}`), { code, details: `code ${code}` });

// Plain functions, not vi.fn() rejections: Vitest 0.34 reports a spy's
// rejection as a failure even when the code under test catches it.
function deps(
  opts: {
    positions?: (search: IncomeSearch) => Promise<Position[]>;
    transactions?: () => Promise<any[]>;
  } = {}
) {
  const requests: any[] = [];
  const keys: (string | undefined)[] = [];
  const golden = async (search: IncomeSearch) =>
    buildIncomePositions(search, LM).map((p) => new Position(p));
  const d: IncomeDeps = {
    searchPositions: (request, apiKey) => {
      requests.push(request);
      keys.push(apiKey);
      return (opts.positions ?? golden)(searchOf(request));
    },
    searchTransactions: (_request, apiKey) => {
      keys.push(apiKey);
      return (
        opts.transactions ?? (async () => buildPendingTransactions(LM))
      )();
    },
  };
  return { deps: d, requests, keys };
}

async function loaded(d: IncomeDeps) {
  const section = await loadIncome(KEY, d);
  if (section?.status !== "ok") throw new Error("income unavailable");
  return section.data;
}

const rowOf = (data: Awaited<ReturnType<typeof loaded>>, id: string) =>
  data.rows.find((r) => r.portfolioId === id);

describe("loadIncome: the golden fixture (metrics 1 and 2)", () => {
  test("each portfolio's JEPI DIVIDEND_INCOME is 409.06, its own figure (metric 1)", async () => {
    const data = await loaded(deps().deps);
    // Cash earns no dividend: only the JEPI holdings are shown.
    expect(data.rows).toEqual([
      {
        portfolioId: OWED.id,
        portfolioName: OWED.name,
        security: "JEPI",
        securityId: US453_SECURITIES.jepi.uuid,
        income: GOLDEN_CREDIT,
        owed: GOLDEN_CREDIT,
        settled: "0",
      },
      {
        portfolioId: SETTLED.id,
        portfolioName: SETTLED.name,
        security: "JEPI",
        securityId: US453_SECURITIES.jepi.uuid,
        income: GOLDEN_CREDIT,
        owed: "0",
        settled: GOLDEN_CREDIT,
      },
    ]);
  });

  test("PENDING is 409.06 owed, 0 settled; SETTLED is the reverse (metric 2)", async () => {
    const data = await loaded(deps().deps);
    expect(rowOf(data, OWED.id)).toMatchObject({
      owed: "409.06",
      settled: "0",
    });
    expect(rowOf(data, SETTLED.id)).toMatchObject({
      owed: "0",
      settled: "409.06",
    });
  });

  test("three searches, DIVIDEND_INCOME only, no P&L measure (metric 1)", async () => {
    const { deps: d, requests, keys } = deps();
    await loadIncome(KEY, d);
    expect(requests.map(searchOf).sort()).toEqual([
      "ALL",
      "PENDING",
      "SETTLED",
    ]);
    for (const request of requests) {
      expect(request.getMeasuresList()).toEqual([MeasureProto.DIVIDEND_INCOME]);
    }
    expect(keys).toEqual([KEY, KEY, KEY, KEY]);
  });

  test("the owed payments are the PENDING dividend deposits, as stored", async () => {
    const data = await loaded(deps().deps);
    expect(data.owedPayments).toEqual({
      status: "ok",
      data: {
        payments: [
          {
            portfolioId: OWED.id,
            securityId: US453_SECURITIES.usd.uuid,
            dividendId: US453_DIVIDEND_ID,
            security: null,
            amount: "409.06",
            payDate: "2026-12-03",
          },
        ],
        truncated: false,
      },
    });
  });

  test("a payment with no pay date is still owed, with payDate null", async () => {
    const { deps: d } = deps({
      transactions: async () =>
        buildPendingTransactions(LM, [
          { ...US453_PENDING[0], settlementDate: null },
          // Other pending cash, not a dividend: not an owed payment.
          { ...US453_PENDING[0], amount: "5.00", dividend: false },
        ]),
    });
    const data = await loaded(d);
    expect(data.owedPayments).toEqual({
      status: "ok",
      data: {
        payments: [
          {
            portfolioId: OWED.id,
            securityId: US453_SECURITIES.usd.uuid,
            dividendId: US453_DIVIDEND_ID,
            security: null,
            amount: "409.06",
            payDate: null,
          },
        ],
        truncated: false,
      },
    });
  });
});

describe("loadIncome: 0 versus — (ruling, 23 Dec)", () => {
  test("an empty SETTLED result is 0, not null", async () => {
    const { deps: d } = deps({
      positions: async (search) =>
        search === "SETTLED"
          ? []
          : buildIncomePositions(search, LM).map((p) => new Position(p)),
    });
    const data = await loaded(d);
    expect(rowOf(data, OWED.id)?.settled).toBe("0");
    expect(rowOf(data, SETTLED.id)?.settled).toBe("0");
    expect(data.settledUnavailable).toBe(false);
  });

  test("a failed SETTLED call is null in that column only", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps({
      positions: async (search) => {
        if (search === "SETTLED") throw grpcError(grpc.status.UNAVAILABLE);
        return buildIncomePositions(search, LM).map((p) => new Position(p));
      },
    });
    const data = await loaded(d);
    expect(data.settledUnavailable).toBe(true);
    expect(data.owedUnavailable).toBe(false);
    expect(rowOf(data, OWED.id)).toMatchObject({
      income: "409.06",
      owed: "409.06",
      settled: null,
    });
  });

  test("a row with no DIVIDEND_INCOME measure is null, never 0", async () => {
    const { deps: d } = deps({
      positions: async (search) =>
        buildIncomePositions(search, LM).map((p) => {
          if (search === "ALL") p.setMeasuresList([]);
          return new Position(p);
        }),
    });
    const data = await loaded(d);
    expect(data.rows.map((r) => r.income)).toEqual([null, null]);
  });

  test("a failed income call makes the card unavailable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps({
      positions: async (search) => {
        if (search === "ALL") throw grpcError(grpc.status.INTERNAL);
        return [];
      },
    });
    expect(await loadIncome(KEY, d)).toEqual({ status: "unavailable" });
  });

  test("a failed owed-payments call is unavailable in that list only", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { deps: d } = deps({
      transactions: async () => {
        throw grpcError(grpc.status.UNAVAILABLE);
      },
    });
    const data = await loaded(d);
    expect(data.owedPayments).toEqual({ status: "unavailable" });
    expect(data.rows).toHaveLength(2);
  });

  test("no key makes no calls and shows no card", async () => {
    const { deps: d, requests, keys } = deps();
    expect(await loadIncome(undefined, d)).toBeUndefined();
    expect(requests).toHaveLength(0);
    expect(keys).toHaveLength(0);
  });
});

describe("requests/income: what is sent", () => {
  const asOf = ZonedDateTime.from(new Date("2026-12-02T23:59:59Z"));

  test("income: TRANSACTION positions by portfolio and security, no filter, the given as_of", () => {
    const request = incomeRequest(undefined, asOf);
    expect(request.getPositionType()).toBe(PositionTypeProto.TRANSACTION);
    expect(request.getPositionView()).toBe(PositionViewProto.DEFAULT_VIEW);
    expect(request.getFieldsList()).toEqual([
      FieldProto.PORTFOLIO_ID,
      FieldProto.PORTFOLIO_NAME,
      FieldProto.SECURITY,
    ]);
    expect(request.getMeasuresList()).toEqual([MeasureProto.DIVIDEND_INCOME]);
    expect(request.getFilterFields()?.getFiltersList() ?? []).toEqual([]);
    expect(request.getAsOf()?.toObject()).toEqual(asOf.toProto().toObject());
  });

  test.each(["PENDING", "SETTLED"] as const)(
    "%s: one SETTLEMENT_STATUS EQUALS filter, no TRADE_DATE filter (current status)",
    (status) => {
      const filters = incomeRequest(status, asOf)
        .getFilterFields()!
        .getFiltersList();
      expect(filters).toHaveLength(1);
      expect(filters[0].getField()).toBe(FieldProto.SETTLEMENT_STATUS);
      expect(filters[0].getStringValue()).toBe(status);
      expect(Object.hasOwn(SettlementStatusProto, status)).toBe(true);
    }
  );

  test("owed payments: Transaction/Search on PENDING, with a row limit", () => {
    const request = owedPaymentsRequest(asOf);
    const filters = request.getSearchTransactionInput()!.getFiltersList();
    expect(filters.map((f) => [f.getField(), f.getStringValue()])).toEqual([
      [FieldProto.SETTLEMENT_STATUS, "PENDING"],
    ]);
    expect(request.getLimit()).toBe(1000);
  });

  test("shares held: SECURITY_ID and DIRECTED_QUANTITY", () => {
    const request = sharesHeldRequest(US453_PORTFOLIOS.owed.id, asOf);
    expect(request.getFieldsList()).toEqual([FieldProto.SECURITY_ID]);
    expect(request.getMeasuresList()).toEqual([MeasureProto.DIRECTED_QUANTITY]);
  });
});

describe("no local copies of the LM-676 names (guardrail 2)", () => {
  test("the measure and fields are the ledger-models enum values", () => {
    expect(INCOME_MEASURES).toEqual([MeasureProto.DIVIDEND_INCOME]);
    expect(INCOME_FIELDS).toContain(FieldProto.PORTFOLIO_ID);
  });

  test("no income module defines its own enum number", () => {
    for (const file of [
      "src/lib/server/requests/income.ts",
      "src/lib/server/income.ts",
      "src/lib/income.ts",
    ]) {
      // Whitespace-free, so a reformat can't break it.
      const src = fs
        .readFileSync(path.resolve(file), "utf-8")
        .replace(/\s+/g, "");
      expect(src).not.toMatch(
        /(DIVIDEND_INCOME|SETTLEMENT_STATUS|PENDING|SETTLED)[:=]\d/
      );
      expect(src).not.toMatch(
        /enum(MeasureProto|FieldProto|SettlementStatusProto)/
      );
    }
  });
});
