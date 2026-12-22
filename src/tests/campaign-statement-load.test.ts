/**
 * US-428: the campaign statement page, /data/campaigns/<uuid>/statement.
 *
 * The broker is mocked at the wrapper: TransactionService (Transaction/
 * Search), LinkResolver and $lib/positions' searchPositions (Position/
 * Search). No test reaches 127.0.0.1:8082 or 8085.
 *
 * - Six flows (gift, sweep, income, fee, margin, payout) render as six rows,
 *   each with its date, type, LM-652 role label and amount string exactly as
 *   received (metric 1, R1, R2, R5).
 * - Transaction/Search carries PORTFOLIO_ID, STRATEGY and TRADE_NAME EQUALS
 *   with the URL's values (metric 1, R3); a row from another strategy still
 *   shows, so the UI does no filtering (R4).
 * - Totals are Position/Search's strings as received, and its request has
 *   the same three filters, fields and measure (metric 2, R6).
 * - No flows: the empty state, no table, no error (metric 3); a broker
 *   error shows the banner, not the empty state (R7).
 * - The API key reaches TransactionService, LinkResolver and
 *   searchPositions (R8).
 */
import { cleanup, render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transactions: [] as any[],
  positions: [] as any[],
  transactionError: null as Error | null,
  serviceKeys: [] as (string | undefined)[],
  searchCalls: [] as any[][],
  resolverOptions: [] as any[],
  positionCalls: [] as { request: any; apiKey: string | undefined }[],
}));

vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService",
  () => ({
    TransactionService: class {
      constructor(apiKey?: string) {
        mocks.serviceKeys.push(apiKey);
      }
      async searchWithSecurityAndPortfolio(...args: any[]) {
        mocks.searchCalls.push(args);
        if (mocks.transactionError) throw mocks.transactionError;
        return mocks.transactions;
      }
    },
  })
);

vi.mock("@fintekkers/ledger-models/node/wrappers/util/link-resolver", () => ({
  default: class {
    constructor(opts: any) {
      mocks.resolverOptions.push(opts);
    }
  },
}));

vi.mock("$lib/positions", () => ({
  searchPositions: async (request: any, apiKey?: string) => {
    mocks.positionCalls.push({ request, apiKey });
    return mocks.positions;
  },
}));

import transactionPkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import transactionTypePkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import strategyPkg from "@fintekkers/ledger-models/node/fintekkers/models/strategy/strategy_pb.js";
import allocationPkg from "@fintekkers/ledger-models/node/fintekkers/models/strategy/strategy_allocation_pb.js";
import localDatePkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import positionPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import uuidPkg from "@fintekkers/ledger-models/node/fintekkers/models/util/uuid_pb.js";
import Transaction from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { toDecimalProto } from "$lib/decimal";
import { load } from "../routes/(authenticated)/data/campaigns/[id=uuid]/statement/+page.server";
import StatementPage from "../routes/(authenticated)/data/campaigns/[id=uuid]/statement/+page.svelte";

const { TransactionProto } = transactionPkg;
const { TransactionTypeProto } = transactionTypePkg;
const { StrategyProto, StrategyRoleProto } = strategyPkg;
const { StrategyAllocationProto, MapFieldEntry } = allocationPkg;
const { LocalDateProto } = localDatePkg;
const { PositionProto } = positionPkg;
const { FieldMapEntry, MeasureMapEntry, PositionFilterOperator } =
  positionUtilPkg;
const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const { UUIDProto } = uuidPkg;

const PORTFOLIO_ID = "6f1c2a4e-8b3d-4c5e-9f60-7a1b2c3d4e5f";
const STRATEGY = "Gift Grove";
const TRADE_NAME = "GG-2026-Q4";
const OTHER_STRATEGY_ID = "0b9e5d1c-2f3a-4b6c-8d7e-9f0a1b2c3d4e";

type Entry = { name: string; role: number; id?: string };

function allocation(entries: Entry[]) {
  return new StrategyAllocationProto().setAllocationsList(
    entries.map((e) => {
      const strategy = new StrategyProto()
        .setStrategyName(e.name)
        .setRole(e.role);
      if (e.id) {
        strategy.setUuid(
          new UUIDProto().setRawUuid(new Uint8Array(UUID.fromString(e.id)))
        );
      }
      return new MapFieldEntry().setKey(strategy).setValue(toDecimalProto("1"));
    })
  );
}

function flow(
  date: [number, number, number],
  type: number,
  amount: string,
  entries: Entry[],
  tradeName = TRADE_NAME
) {
  return new Transaction(
    new TransactionProto()
      .setAsOf(ZonedDateTime.now().toProto())
      .setTradeDate(
        new LocalDateProto().setYear(date[0]).setMonth(date[1]).setDay(date[2])
      )
      .setTransactionType(type)
      .setQuantity(toDecimalProto(amount))
      .setTradeName(tradeName)
      .setStrategyAllocation(allocation(entries))
  );
}

const PRINCIPAL = {
  name: STRATEGY,
  role: StrategyRoleProto.CUSTOMER_PRINCIPAL,
};
const INCOME = { name: STRATEGY, role: StrategyRoleProto.BUSINESS_INCOME };

// Gift, sweep, income, fee, margin and payout, in the broker's order. The
// amounts are ones a float would change (R1). The margin flow has no entry
// for the campaign strategy; the payout has two, with different roles (R2).
const SIX_FLOWS = () => [
  flow([2026, 11, 2], TransactionTypeProto.DEPOSIT, "250.00", [PRINCIPAL]),
  flow([2026, 11, 4], TransactionTypeProto.BUY, "1000000000000.000001", [
    PRINCIPAL,
  ]),
  flow([2026, 11, 19], TransactionTypeProto.DEPOSIT, "0.10000000000000001", [
    INCOME,
  ]),
  flow([2026, 11, 30], TransactionTypeProto.FEE, "-1.25", [INCOME]),
  flow([2026, 12, 1], TransactionTypeProto.DEPOSIT, "2.00", [
    { name: "Another campaign", role: StrategyRoleProto.BUSINESS_INCOME },
  ]),
  flow([2026, 12, 20], TransactionTypeProto.WITHDRAWAL, "-250.00", [
    { name: "Another campaign", role: StrategyRoleProto.BUSINESS_INCOME },
    PRINCIPAL,
  ]),
];

const SIX_ROWS = [
  ["2026-11-02", "DEPOSIT", "Customer principal", "250.00"],
  ["2026-11-04", "BUY", "Customer principal", "1000000000000.000001"],
  ["2026-11-19", "DEPOSIT", "Business income", "0.10000000000000001"],
  ["2026-11-30", "FEE", "Business income", "-1.25"],
  ["2026-12-01", "DEPOSIT", "Role not set", "2.00"],
  ["2026-12-20", "WITHDRAWAL", "Customer principal", "-250.00"],
];

function total(description: string, quantity: string) {
  return new Position(
    new PositionProto()
      .setFieldsList([
        new FieldMapEntry()
          .setField(FieldProto.SECURITY_DESCRIPTION)
          .setStringValue(description),
      ])
      .setMeasuresList([
        new MeasureMapEntry()
          .setMeasure(MeasureProto.DIRECTED_QUANTITY)
          .setMeasureDecimalValue(toDecimalProto(quantity)),
      ])
  );
}

const TWO_TOTALS = () => [
  total("USD Cash", "248.750000001"),
  total("TBIL", "4.9625"),
];

function statementUrl(params: Record<string, string> = {}): URL {
  const qs = new URLSearchParams({
    strategy: STRATEGY,
    tradeName: TRADE_NAME,
    ...params,
  });
  return new URL(
    `http://localhost/data/campaigns/${PORTFOLIO_ID}/statement?${qs}`
  );
}

async function loadStatement(url = statementUrl()): Promise<any> {
  return load({
    params: { id: PORTFOLIO_ID },
    url,
    locals: { user: { apiKey: "tenant-key" } },
  } as any);
}

async function renderStatement(): Promise<any> {
  const data = await loadStatement();
  render(StatementPage, { props: { data } });
  return data;
}

function cellText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

function bodyRows(): string[][] {
  return Array.from(screen.getByRole("table").querySelectorAll("tbody tr")).map(
    (tr) => Array.from(tr.querySelectorAll("td")).map(cellText)
  );
}

/** The decoded filters, by field: operator and value. */
function filtersOf(entries: any[]) {
  return Object.fromEntries(
    entries.map((e: any) => [
      Object.keys(FieldProto).find(
        (name) => (FieldProto as any)[name] === e.getField()
      ),
      {
        operator: e.getOperator(),
        value:
          e.getField() === FieldProto.PORTFOLIO_ID
            ? UUID.fromU8Array(
                UUIDProto.deserializeBinary(
                  e.getFieldValuePacked().getValue_asU8()
                ).getRawUuid_asU8()
              ).toString()
            : e.getStringValue(),
      },
    ])
  );
}

const CAMPAIGN_FILTERS = {
  PORTFOLIO_ID: {
    operator: PositionFilterOperator.EQUALS,
    value: PORTFOLIO_ID,
  },
  STRATEGY: { operator: PositionFilterOperator.EQUALS, value: STRATEGY },
  TRADE_NAME: { operator: PositionFilterOperator.EQUALS, value: TRADE_NAME },
};

beforeEach(() => {
  mocks.transactions = SIX_FLOWS();
  mocks.positions = TWO_TOTALS();
  mocks.transactionError = null;
  mocks.serviceKeys.length = 0;
  mocks.searchCalls.length = 0;
  mocks.resolverOptions.length = 0;
  mocks.positionCalls.length = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("flows (metric 1)", () => {
  test("six flows render as six rows: date, type, role and the exact amount", async () => {
    const data = await renderStatement();
    expect(data.error).toBeNull();
    expect(bodyRows()).toEqual(SIX_ROWS);
    // Each amount is the fixture string itself, not a reformatted number.
    expect(data.rows.map((r: any) => r.amount)).toStrictEqual(
      SIX_ROWS.map((r) => r[3])
    );
  });

  test("the table's headers match the canvas", async () => {
    await renderStatement();
    const headers = within(screen.getByRole("table"))
      .getAllByRole("columnheader")
      .map(cellText);
    expect(headers).toEqual(["Date", "Flow", "Strategy role", "Amount"]);
  });

  test("Transaction/Search sends PORTFOLIO_ID, STRATEGY and TRADE_NAME EQUALS with the URL's values", async () => {
    await loadStatement();
    expect(mocks.searchCalls).toHaveLength(1);
    const [, filter, limit] = mocks.searchCalls[0];
    expect(filtersOf(filter.toProto().getFiltersList())).toEqual(
      CAMPAIGN_FILTERS
    );
    expect(limit).toBe(1000);
  });

  test("a row from another strategy and trade name still shows: the UI does not filter", async () => {
    mocks.transactions = [
      ...SIX_FLOWS(),
      flow(
        [2026, 12, 21],
        TransactionTypeProto.DEPOSIT,
        "5.00",
        [
          {
            name: "Other",
            role: StrategyRoleProto.CUSTOMER_PRINCIPAL,
            id: OTHER_STRATEGY_ID,
          },
        ],
        "Other trade"
      ),
    ];
    await renderStatement();
    expect(bodyRows()).toEqual([
      ...SIX_ROWS,
      ["2026-12-21", "DEPOSIT", "Role not set", "5.00"],
    ]);
  });

  test("a campaign named by strategy UUID shows the matching entry's role", async () => {
    mocks.transactions = [
      flow([2026, 12, 21], TransactionTypeProto.DEPOSIT, "5.00", [
        { name: "Unrelated", role: StrategyRoleProto.CUSTOMER_PRINCIPAL },
        {
          name: "Renamed",
          role: StrategyRoleProto.BUSINESS_INCOME,
          id: OTHER_STRATEGY_ID,
        },
      ]),
    ];
    const data = await loadStatement(
      statementUrl({ strategy: OTHER_STRATEGY_ID.toUpperCase() })
    );
    expect(data.error).toBeNull();
    expect(data.rows[0].role).toBe("Business income");
  });
});

describe("totals (metric 2)", () => {
  test("Position/Search has the same three filters, fields and measure", async () => {
    await loadStatement();
    expect(mocks.positionCalls).toHaveLength(1);
    const request = mocks.positionCalls[0].request;
    expect(filtersOf(request.getFilterFields().getFiltersList())).toEqual(
      CAMPAIGN_FILTERS
    );
    expect(request.getFieldsList()).toEqual([
      FieldProto.STRATEGY,
      FieldProto.SECURITY_DESCRIPTION,
    ]);
    expect(request.getMeasuresList()).toEqual([MeasureProto.DIRECTED_QUANTITY]);
  });

  test("the totals are the Position/Search strings, unchanged, on the page", async () => {
    const data = await renderStatement();
    expect(data.totals.map((t: any) => t.directedQuantity)).toStrictEqual([
      "248.750000001",
      "4.9625",
    ]);
    const footer = Array.from(
      screen.getByRole("table").querySelectorAll("tfoot tr")
    ).map((tr) => Array.from(tr.querySelectorAll("td")).map(cellText));
    expect(footer).toEqual([
      ["Total · USD Cash", "248.750000001"],
      ["Total · TBIL", "4.9625"],
    ]);
  });
});

describe("empty and error states (metric 3)", () => {
  test("no flows: the empty-state message, no table and no error", async () => {
    mocks.transactions = [];
    mocks.positions = [];
    const data = await renderStatement();
    expect(data.rows).toEqual([]);
    expect(data.error).toBeNull();
    expect(
      screen.getByText("No flows booked for this campaign yet.")
    ).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a broker error shows the error banner, not the empty state", async () => {
    mocks.transactionError = Object.assign(new Error("unavailable"), {
      details: "14 UNAVAILABLE: broker down",
    });
    const data = await renderStatement();
    expect(data.rows).toEqual([]);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("The statement could not be loaded.");
    expect(alert.textContent).toContain("14 UNAVAILABLE: broker down");
    expect(
      screen.queryByText("No flows booked for this campaign yet.")
    ).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("tenant (guardrail 3)", () => {
  test("the API key reaches TransactionService, LinkResolver and searchPositions", async () => {
    await loadStatement();
    expect(mocks.serviceKeys).toEqual(["tenant-key"]);
    expect(mocks.resolverOptions).toEqual([{ apiKey: "tenant-key" }]);
    expect(mocks.positionCalls.map((c) => c.apiKey)).toEqual(["tenant-key"]);
  });
});

describe("request checks", () => {
  test.each([
    ["no strategy", { strategy: "" }],
    ["a blank trade name", { tradeName: "  " }],
  ])("%s is a 400", async (_name, params) => {
    await expect(loadStatement(statementUrl(params))).rejects.toMatchObject({
      status: 400,
    });
    expect(mocks.searchCalls).toHaveLength(0);
  });

  test("a statement at the 1000-row limit says flows may be missing", async () => {
    mocks.transactions = Array.from({ length: 1000 }, () =>
      flow([2026, 11, 2], TransactionTypeProto.DEPOSIT, "1.00", [PRINCIPAL])
    );
    const data = await renderStatement();
    expect(data.truncated).toBe(true);
    expect(screen.getByRole("status").textContent).toContain(
      "Showing the first 1000 flows"
    );
  });
});
