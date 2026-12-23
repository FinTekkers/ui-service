/**
 * US-419: /data/securities/<uuid>'s load builds the Cashflows card. The
 * security lookup (Security/GetByIds), the price search, the CPI-U and
 * fixings lookups and the valuation client are stubbed; ledger-models'
 * builders, the measure catalog and RunCashflowSchedule are real.
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { render } from "@testing-library/svelte";

// Plain functions, not vi.fn(): Vitest 0.34's spy reports a rejection it
// passes through as a test failure even when the caller catches it.
const mocks = vi.hoisted(() => ({
  securities: [] as unknown[],
  securityError: null as Error | null,
  getByIdsCalls: 0,
  prices: [] as unknown[],
  priceError: null as Error | null,
  priceSearches: 0,
  requests: [] as any[],
  respond: (() => []) as () => unknown[],
  valuationError: null as Error | null,
  fixingsCalls: 0,
  cpiCalls: 0,
  // Metric 4: the MBS arm with PRESENT_VALUE_CASHFLOWS, as after VS-250.
  mbsComputesCashflows: false,
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: function () {
      return {
        getByIds: (_request: unknown, callback: Function) => {
          mocks.getByIdsCalls += 1;
          setTimeout(() =>
            mocks.securityError
              ? callback(mocks.securityError)
              : callback(null, {
                  getSecurityResponseList: () => mocks.securities,
                })
          );
        },
      };
    },
  })
);
vi.mock("$lib/server/closes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/server/closes")>()),
  createPriceSearch: () => async () => {
    mocks.priceSearches += 1;
    if (mocks.priceError) throw mocks.priceError;
    const { QueryPriceResponseProto } = await import(
      "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_response_pb.js"
    );
    return [
      new QueryPriceResponseProto().setPriceResponseList(mocks.prices as any),
    ];
  },
}));
vi.mock("$lib/cpi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/cpi")>()),
  fetchCpiReadings: async () => {
    mocks.cpiCalls += 1;
    const { CPI_READINGS } = await import("./fixtures/pricer-securities");
    return { readings: CPI_READINGS, latestMonth: null };
  },
}));
vi.mock("$lib/fixings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/fixings")>()),
  fetchFixings: async () => {
    mocks.fixingsCalls += 1;
    const { ReferenceRateFixingProto } = await import(
      "@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js"
    );
    const { LocalDateProto } = await import(
      "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js"
    );
    const { toDecimalProto } = await import("$lib/decimal");
    const index_type_pkg = (
      await import(
        "@fintekkers/ledger-models/node/fintekkers/models/security/index/index_type_pb.js"
      )
    ).default;
    return [
      new ReferenceRateFixingProto()
        .setIndex(index_type_pkg.IndexTypeProto.T_BILL_13_WEEK)
        .setFixingDate(
          new LocalDateProto().setYear(2026).setMonth(12).setDay(15)
        )
        .setRate(toDecimalProto("4.215")),
    ];
  },
}));
vi.mock("$lib/productInputs", async (importOriginal) => {
  const real = await importOriginal<typeof import("$lib/productInputs")>();
  const measure_pkg = (
    await import(
      "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js"
    )
  ).default;
  return {
    ...real,
    measuresForArm: (arm: string) =>
      arm === "mbs" && mocks.mbsComputesCashflows
        ? [
            ...real.measuresForArm(arm),
            measure_pkg.MeasureProto.PRESENT_VALUE_CASHFLOWS,
          ]
        : real.measuresForArm(arm),
  };
});
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: function () {
      return {
        runValuation: (request: unknown, callback: Function) => {
          mocks.requests.push(request);
          setTimeout(() =>
            mocks.valuationError
              ? callback(mocks.valuationError)
              : callback(null, {
                  getMeasureResultsList: () => [],
                  getCashflowsList: mocks.respond,
                  getPsaSpeedUsed: () => undefined,
                })
          );
        },
      };
    },
  })
);
vi.mock("$lib/security-delete", () => ({ deleteSecurity: () => undefined }));

import { CashflowProto } from "@fintekkers/ledger-models/node/fintekkers/models/valuation/cashflow_pb.js";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb.js";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { load } from "../routes/(authenticated)/data/securities/[id=uuid]/+page.server";
import CashflowSchedule from "../components/widgets/CashflowSchedule.svelte";
import { lookedUp } from "./fixtures/pricer-securities";
import { us417Proto } from "./helpers/us417Securities";

const { MeasureProto } = measure_pkg;

/** Build step 1's live response for 91282CMM0 (PRESENT_VALUE_CASHFLOWS at
 * its stored price), with the coupon rows' coupon_rate as returned. */
const LIVE = JSON.parse(
  readFileSync(
    resolve(__dirname, "fixtures/cashflows-91282CMM0-live.json"),
    "utf8"
  )
) as {
  securityId: string;
  price: { value: string; date: string };
  cashflows: {
    date: string;
    fvAmount?: string;
    pvAmount?: string;
    couponRate?: string;
  }[];
};

function cashflow(row: {
  date: string;
  fvAmount?: string;
  pvAmount?: string;
  couponRate?: string;
}): CashflowProto {
  const [y, m, d] = row.date.split("-").map(Number);
  const cf = new CashflowProto().setCashflowDate(
    new LocalDateProto().setYear(y).setMonth(m).setDay(d)
  );
  if (row.fvAmount) cf.setFvAmount(toDecimalProto(row.fvAmount));
  if (row.pvAmount) cf.setPvAmount(toDecimalProto(row.pvAmount));
  if (row.couponRate) cf.setCouponRate(toDecimalProto(row.couponRate));
  return cf;
}

function storedPrice(iso: string, value?: string): PriceProto {
  const price = new PriceProto().setAsOf(
    new LocalTimestampProto().setTimestamp(
      new Timestamp().setSeconds(Date.parse(iso) / 1000)
    )
  );
  if (value !== undefined) price.setPrice(toDecimalProto(value));
  return price;
}

/** A stored security as GetByIds returns it: with this UUID and an as-of. */
function stored(proto: SecurityProto, uuid: string): SecurityProto {
  return proto
    .setUuid(new UUID(UUID.fromString(uuid)).toUUIDProto())
    .setAsOf(ZonedDateTime.now().toProto());
}

const ID = "41900000-0000-4000-8000-000000000001";
const user = { id: "u", name: "User", email: "", apiKey: "key" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const event = () => ({ params: { id: ID }, locals: { user } } as any);

/** The product input arm a captured request sets. */
function armInput(request: any) {
  const input = request.getProductInput();
  return input.getBond() ?? input.getTips() ?? input.getFrn() ?? input.getMbs();
}

beforeEach(() => {
  mocks.securities = [];
  mocks.securityError = null;
  mocks.getByIdsCalls = 0;
  mocks.prices = [];
  mocks.priceError = null;
  mocks.priceSearches = 0;
  mocks.requests = [];
  mocks.respond = () => [];
  mocks.valuationError = null;
  mocks.fixingsCalls = 0;
  mocks.cpiCalls = 0;
  mocks.mbsComputesCashflows = false;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("US-419 metric 1: a bond's schedule at its stored price", () => {
  test("one PRESENT_VALUE_CASHFLOWS request at exactly the newest stored price", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    // An older row, then the newest, whose value a float round-trip would
    // change ("100.015625000" → 100.015625).
    mocks.prices = [
      storedPrice("2026-12-18T21:00:00Z", "99.5"),
      storedPrice("2026-12-21T21:00:00Z", "100.015625000"),
    ];
    mocks.respond = () => LIVE.cashflows.map(cashflow);

    const data: any = await load(event());

    expect(mocks.getByIdsCalls).toBe(1);
    expect(mocks.requests).toHaveLength(1);
    const [request] = mocks.requests;
    expect(request.getMeasuresList()).toEqual([
      MeasureProto.PRESENT_VALUE_CASHFLOWS,
    ]);
    expect(fromDecimalProto(armInput(request).getCleanPrice())).toBe(
      "100.015625000"
    );
    expect(data.cashflows.price).toEqual({
      value: "100.015625000",
      date: "2026-12-21",
    });
  });

  test("the live 91282CMM0 response gives one row per date, maturity with both cells", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [storedPrice("2026-12-21T21:00:00Z", LIVE.price.value)];
    mocks.respond = () => LIVE.cashflows.map(cashflow);

    const data: any = await load(event());

    expect(data.cashflows.state).toBe("rows");
    const rows = data.cashflows.rows;
    const dates = [...new Set(LIVE.cashflows.map((cf) => cf.date))];
    expect(rows.map((r: any) => r.date)).toEqual(dates);
    expect(rows[0]).toEqual({ date: "2027-02-15", coupon: "23.125000" });
    expect(rows.at(-1)).toEqual({
      date: "2035-02-15",
      coupon: "23.125000",
      principal: "1000.0",
    });
    // Coupon dates before maturity have no principal.
    expect(rows.slice(0, -1).every((r: any) => r.principal === undefined)).toBe(
      true
    );
  });
});

describe("US-419 metric 2: TIPS, FRN and MBS through the same path", () => {
  const ROWS = [
    { date: "2027-07-15", fvAmount: "10.625", couponRate: "2.125" },
    { date: "2030-01-15", fvAmount: "10.625", couponRate: "2.125" },
    { date: "2030-01-15", fvAmount: "1000" },
  ];

  test.each([
    ["TIPS", "tips"],
    ["FRN", "frn"],
    ["MBS", "mbs"],
  ] as const)(
    "a %s sends one PRESENT_VALUE_CASHFLOWS request and renders its rows",
    async (type, arm) => {
      mocks.mbsComputesCashflows = true;
      mocks.securities = [stored(lookedUp(type), ID)];
      mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "101.25")];
      mocks.respond = () => ROWS.map(cashflow);

      const data: any = await load(event());

      expect(mocks.requests).toHaveLength(1);
      const [request] = mocks.requests;
      expect(
        request.getProductInput()[`get${arm[0].toUpperCase()}${arm.slice(1)}`]()
      ).toBeTruthy();
      expect(request.getMeasuresList()).toEqual([
        MeasureProto.PRESENT_VALUE_CASHFLOWS,
      ]);
      expect(fromDecimalProto(armInput(request).getCleanPrice())).toBe(
        "101.25"
      );
      if (type === "TIPS") expect(mocks.cpiCalls).toBe(1);
      if (type === "FRN") expect(mocks.fixingsCalls).toBe(1);

      expect(data.cashflows).toEqual({
        state: "rows",
        price: { value: "101.25", date: "2026-12-21" },
        rows: [
          { date: "2027-07-15", coupon: "10.625" },
          { date: "2030-01-15", coupon: "10.625", principal: "1000" },
        ],
      });

      // The same component, given only the load's output: no product prop.
      const { getAllByRole, container } = render(CashflowSchedule, {
        props: { schedule: data.cashflows },
      });
      const cells = getAllByRole("row")
        .slice(1)
        .map((row) =>
          [...row.querySelectorAll("td")].map((td) => td.textContent?.trim())
        );
      expect(cells).toEqual([
        ["2027-07-15", "10.625", "—"],
        ["2030-01-15", "10.625", "1000"],
      ]);
      expect(container.querySelector(".error-banner")).toBeNull();
    }
  );
});

describe("US-419 metric 3: no stored price", () => {
  test("no stored price is no-price, and valuation is never called", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [];

    const data: any = await load(event());

    expect(data.cashflows).toEqual({ state: "no-price" });
    expect(mocks.priceSearches).toBe(1);
    expect(mocks.requests).toHaveLength(0);
  });

  test("a valueless newest row is no-price; the older valued row is not used", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [
      storedPrice("2026-12-18T21:00:00Z", "99.5"),
      storedPrice("2026-12-21T21:00:00Z"),
    ];

    const data: any = await load(event());

    expect(data.cashflows).toEqual({ state: "no-price" });
    expect(mocks.requests).toHaveLength(0);
  });

  test("a valueless older row with a valued newest row values at the newest", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [
      storedPrice("2026-12-18T21:00:00Z"),
      storedPrice("2026-12-21T21:00:00Z", "99.84375"),
    ];
    mocks.respond = () => LIVE.cashflows.map(cashflow);

    const data: any = await load(event());

    expect(data.cashflows.state).toBe("rows");
    expect(data.cashflows.price.value).toBe("99.84375");
    expect(fromDecimalProto(armInput(mocks.requests[0]).getCleanPrice())).toBe(
      "99.84375"
    );
  });
});

describe("US-419 metric 4: MBS with no cashflows is unavailable, not an error", () => {
  test("measure on (after VS-250), 0 cashflows returned: unavailable with the price", async () => {
    mocks.mbsComputesCashflows = true;
    mocks.securities = [stored(lookedUp("MBS"), ID)];
    mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "99.406")];
    mocks.respond = () => [];

    const data: any = await load(event());

    expect(mocks.requests).toHaveLength(1);
    expect(data.cashflows).toEqual({
      state: "unavailable",
      reason: "none-returned",
      price: { value: "99.406", date: "2026-12-21" },
    });
  });

  test("today's catalog (unmocked, LM-635 in ledger-models 1.1.146): one cashflows call at the stored price; none back is unavailable with the price", async () => {
    mocks.securities = [stored(lookedUp("MBS"), ID)];
    mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "99.406")];

    const data: any = await load(event());

    expect(data.cashflows).toEqual({
      state: "unavailable",
      reason: "none-returned",
      price: { value: "99.406", date: "2026-12-21" },
    });
    expect(mocks.priceSearches).toBe(1);
    expect(mocks.requests).toHaveLength(1);
    expect(mocks.requests[0].getMeasuresList()).toEqual([
      measure_pkg.MeasureProto.PRESENT_VALUE_CASHFLOWS,
    ]);
  });
});

describe("US-419 guardrails", () => {
  test("a cashflow with no fv_amount stays absent, never 0", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "99.5")];
    mocks.respond = () => [
      cashflow({ date: "2027-05-15", couponRate: "4.375" }),
      cashflow({ date: "2027-11-15", fvAmount: "1000" }),
    ];

    const data: any = await load(event());

    expect(data.cashflows.rows).toEqual([
      { date: "2027-05-15" },
      { date: "2027-11-15", principal: "1000" },
    ]);
    expect(data.cashflows.rows[0].coupon).toBeUndefined();
  });

  test.each(["equity", "cash"] as const)(
    "%s is not-applicable: no price search, no valuation call",
    async (key) => {
      mocks.securities = [stored(us417Proto(key), ID)];
      mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "190.5")];

      const data: any = await load(event());

      expect(data.cashflows).toEqual({ state: "not-applicable" });
      expect(mocks.priceSearches).toBe(0);
      expect(mocks.requests).toHaveLength(0);
    }
  );

  test("a failed price search is an error, not no-price", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.priceError = new Error("UNAVAILABLE: price service down");

    const data: any = await load(event());

    expect(data.cashflows.state).toBe("error");
    expect(data.cashflows.message).toContain("price service down");
    expect(mocks.requests).toHaveLength(0);
  });

  test("a failed valuation is an error", async () => {
    mocks.securities = [stored(us417Proto("bond"), ID)];
    mocks.prices = [storedPrice("2026-12-21T21:00:00Z", "99.5")];
    mocks.valuationError = Object.assign(new Error("bad"), {
      code: 3,
      details: "CashflowSchedule requires a non-zero coupon frequency",
    });

    const data: any = await load(event());

    expect(data.cashflows).toEqual({
      state: "error",
      message:
        "INVALID_ARGUMENT: CashflowSchedule requires a non-zero coupon frequency",
    });
  });

  test("a failed security lookup is the unavailable page, not a 404, with no cashflow calls", async () => {
    mocks.securityError = Object.assign(new Error("UNAVAILABLE"), { code: 14 });

    const data: any = await load(event());

    expect(data.security).toBeNull();
    expect(data.cashflows).toBeUndefined();
    expect(mocks.priceSearches).toBe(0);
    expect(mocks.requests).toHaveLength(0);
  });

  test("no security with the UUID is a 404", async () => {
    mocks.securities = [];
    await expect(load(event())).rejects.toMatchObject({ status: 404 });
    expect(mocks.priceSearches).toBe(0);
  });
});
