/**
 * US-474: /data/options/expired's load and page, on a stubbed
 * PositionClient streaming real ledger-models PositionProtos (SECURITY
 * packed as the option's SecurityProto, LS-332's warnings) and a stubbed
 * TransactionClient that counts every call. No backend is reached. Every
 * load names its business date, 2026-10-19, after the 16 Oct expiry.
 *
 * - Metric 1: of long and short awaiting rows, a close-missing row, a row
 *   with no status and a row whose text says "expired, awaiting exercise"
 *   under another code, only the long and short awaiting rows are listed.
 * - Guardrail 1: the request is the one /data/positions sends for the same
 *   fields, measures and business date (TRANSACTION, DEFAULT_VIEW, no
 *   look-through), plus one PRODUCT_TYPE EQUALS EQUITY_VANILLA filter so
 *   only options are read; /data/positions' own request has no such filter.
 * - Metric 3: rendered again with the next load's data, a booked row is
 *   gone from the page.
 * - Metric 4: rendering, opening a review row, cancelling and unmounting
 *   make no TransactionClient call.
 */
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  responses: [] as any[],
  transactionCalls: [] as string[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));
vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: vi.fn().mockResolvedValue([]),
}));
vi.mock("$app/navigation", () => ({
  goto: vi.fn(),
  invalidateAll: vi.fn().mockResolvedValue(undefined),
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js",
  () => ({
    PositionClient: vi.fn().mockImplementation(() => ({
      search: (request: any) => {
        mocks.sent.push(request);
        const handlers: Record<string, (arg?: any) => void> = {};
        const stream = {
          on(event: string, handler: (arg?: any) => void) {
            handlers[event] = handler;
            if (event === "end") {
              queueMicrotask(() => {
                for (const r of mocks.responses) handlers.data?.(r);
                handlers.end?.();
              });
            }
            return stream;
          },
        };
        return stream;
      },
    })),
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js",
  () => ({
    TransactionClient: vi.fn().mockImplementation(() => {
      mocks.transactionCalls.push("new TransactionClient");
      const record = (name: string) => () => {
        mocks.transactionCalls.push(name);
        throw new Error(`${name} must not be called`);
      };
      return {
        createOrUpdate: record("createOrUpdate"),
        validateCreateOrUpdate: record("validateCreateOrUpdate"),
        search: record("search"),
      };
    }),
  })
);

import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import positionPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import responsePkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import requestPkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb.js";
import errorPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import messagePkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import securityPkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifierPkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import localDatePkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { Any } from "google-protobuf/google/protobuf/any_pb";
import { StringValue } from "google-protobuf/google/protobuf/wrappers_pb";
import { toDecimalProto } from "$lib/decimal";
import {
  US471_OPTIONS,
  buildUs471Amzn,
  buildUs471Option,
  type Us471Models,
} from "./fixtures/option-us471";
import { load } from "../routes/(authenticated)/data/options/expired/+page.server";
import { load as positionsLoad } from "../routes/(authenticated)/data/positions/+page.server";
import ExpiredPage from "../routes/(authenticated)/data/options/expired/+page.svelte";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const { PositionProto, PositionTypeProto, PositionViewProto } = positionPkg;
const { FieldMapEntry, MeasureMapEntry, PositionFilterOperator } =
  positionUtilPkg;
const { QueryPositionResponseProto } = responsePkg;
const { QueryPositionRequestProto } = requestPkg;
const { WarningProto, ErrorCode } = errorPkg;
const { Message } = messagePkg;

const LM: Us471Models = {
  SecurityProto: securityPkg.SecurityProto,
  OptionDetailsProto: securityPkg.OptionDetailsProto,
  IdentifierProto: identifierPkg.IdentifierProto,
  LocalDateProto: localDatePkg.LocalDateProto,
  ProductTypeProto: ProductTypeProto as unknown as Record<string, number>,
  IdentifierTypeProto: IdentifierTypeProto as unknown as Record<string, number>,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

const BUSINESS_DATE = "2026-10-19";
const PORTFOLIO_ID = "47400000-0000-4000-8000-0000000000f1";
const AWAITING = "expired, awaiting exercise";
const CLOSE_MISSING = "underlier close missing for 16 Oct 2026";

const PUT_SHORT = {
  ...US471_OPTIONS.put,
  uuid: "47400000-0000-4000-8000-000000000005",
  osi: "AMZN  261120P00210000",
  strike: "210",
};
const CALL_MIS_CODED = {
  ...US471_OPTIONS.call,
  uuid: "47400000-0000-4000-8000-000000000006",
  osi: "AMZN  261016C00270000",
  strike: "270",
};

function packed(field: number, message: any, typeName: string) {
  const any = new Any();
  any.pack(message.serializeBinary(), typeName);
  return new FieldMapEntry().setField(field).setFieldValuePacked(any);
}

/** A TRANSACTION position on `security` with a quantity and LS-332 warnings. */
function position(
  security: any,
  quantity: string,
  warnings: Array<[number, number, string]> = []
) {
  const uuidOf = (id: string) => new UUID(UUID.fromString(id)).toUUIDProto();
  const securityId = UUID.fromU8Array(
    security.getUuid().getRawUuid_asU8()
  ).toString();
  const proto = new PositionProto()
    .setPositionView(PositionViewProto.DEFAULT_VIEW)
    .setPositionType(PositionTypeProto.TRANSACTION)
    .setFieldsList([
      packed(
        FieldProto.PORTFOLIO_ID,
        uuidOf(PORTFOLIO_ID),
        "fintekkers.models.util.UUIDProto"
      ),
      new FieldMapEntry()
        .setField(FieldProto.PORTFOLIO_NAME)
        .setStringValue("Fixture portfolio A"),
      packed(
        FieldProto.SECURITY_ID,
        uuidOf(securityId),
        "fintekkers.models.util.UUIDProto"
      ),
      packed(
        FieldProto.SECURITY,
        security,
        "fintekkers.models.security.SecurityProto"
      ),
    ])
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(toDecimalProto(quantity)),
    ]);
  for (const [code, measure, text] of warnings) {
    proto.addWarnings(
      new WarningProto()
        .setCode(code as any)
        .setMeasure(measure as any)
        .setDetail(new Message().setMessageForUser(text))
    );
  }
  return proto;
}

const awaiting: [number, number, string] = [
  ErrorCode.EXPIRED,
  MeasureProto.MARKET_VALUE,
  AWAITING,
];

const SHORT_CALL = position(buildUs471Option(US471_OPTIONS.call, LM), "-885", [
  awaiting,
]);
const LONG_PUT = position(buildUs471Option(US471_OPTIONS.put, LM), "5", [
  awaiting,
]);
const FIXTURE = [
  SHORT_CALL,
  LONG_PUT,
  position(buildUs471Option(PUT_SHORT, LM), "-5", [
    [ErrorCode.MISSING_INPUT, MeasureProto.MARKET_VALUE, CLOSE_MISSING],
  ]),
  position(buildUs471Option(US471_OPTIONS.live, LM), "10"),
  // The awaiting sentence under another code: the code decides, so not listed.
  position(buildUs471Option(CALL_MIS_CODED, LM), "-2", [
    [ErrorCode.MISSING_INPUT, MeasureProto.MARKET_VALUE, AWAITING],
  ]),
  position(buildUs471Amzn(LM), "300"),
];

/** A row's accessible name: the OSI symbol (spaces collapsed) and Call or Put. */
const label = (o: { osi: string; optionType: string }) =>
  `${o.osi.replace(/\s+/g, " ")} · ${o.optionType === "CALL" ? "Call" : "Put"}`;

const response = (positions: any[]) =>
  new QueryPositionResponseProto().setPositionsList(positions);

async function loadAt(positions: any[]): Promise<any> {
  mocks.responses = [response(positions)];
  return load({
    url: new URL(
      `http://localhost/data/options/expired?businessDate=${BUSINESS_DATE}`
    ),
    locals: { user: { apiKey: "key" } },
  } as any);
}

beforeEach(() => {
  mocks.sent = [];
  mocks.responses = [];
  mocks.transactionCalls = [];
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("load (metric 1, guardrail 1)", () => {
  test("lists the long and short awaiting rows only, matched by code", async () => {
    const data = await loadAt(FIXTURE);
    expect(data.error).toBeNull();
    expect(
      data.rows.map((r: any) => [r.osi, r.side, r.quantity, r.status])
    ).toEqual([
      [US471_OPTIONS.call.osi, "SHORT", "-885", AWAITING],
      [US471_OPTIONS.put.osi, "LONG", "5", AWAITING],
    ]);
    expect(data.closeMissing).toBe(2);
    expect(mocks.transactionCalls).toEqual([]);
  });

  test("sends /data/positions' request for the same fields, measures and business date", async () => {
    await loadAt([]);
    expect(mocks.sent).toHaveLength(1);
    const ours = mocks.sent[0];
    expect(ours.getPositionType()).toBe(PositionTypeProto.TRANSACTION);
    expect(ours.getPositionView()).toBe(PositionViewProto.DEFAULT_VIEW);
    expect(ours.getFieldsList()).toEqual([
      FieldProto.PORTFOLIO_ID,
      FieldProto.PORTFOLIO_NAME,
      FieldProto.SECURITY_ID,
      FieldProto.SECURITY,
    ]);
    expect(ours.getMeasuresList()).toEqual([
      MeasureProto.DIRECTED_QUANTITY,
      MeasureProto.MARKET_VALUE,
    ]);
    expect(ours.getLookthrough()).toBe(false);
    // Options only: one PRODUCT_TYPE EQUALS "EQUITY_VANILLA" filter.
    const productTypeFilters = ours
      .getFilterFields()
      .getFiltersList()
      .filter((f: any) => f.getField() === FieldProto.PRODUCT_TYPE);
    expect(productTypeFilters).toHaveLength(1);
    expect(productTypeFilters[0].getOperator()).toBe(
      PositionFilterOperator.EQUALS
    );
    expect(
      StringValue.deserializeBinary(
        productTypeFilters[0].getFieldValuePacked().getValue_asU8()
      ).getValue()
    ).toBe("EQUITY_VANILLA");

    const qs = new URLSearchParams({
      fields: "PORTFOLIO_ID,PORTFOLIO_NAME,SECURITY_ID,SECURITY",
      measures: "DIRECTED_QUANTITY,MARKET_VALUE",
      positionView: "DEFAULT_VIEW",
      positionType: "TRANSACTION",
      businessDate: BUSINESS_DATE,
    });
    await positionsLoad({
      locals: { user: { apiKey: "key" } },
      request: { url: `http://localhost/data/positions?${qs}` },
    } as any);
    expect(mocks.sent).toHaveLength(2);
    // as_of is the time of each request; less the options-only filter,
    // everything else must match.
    const withoutAsOf = (request: any) => {
      const copy = QueryPositionRequestProto.deserializeBinary(
        request.serializeBinary()
      );
      copy.clearAsOf();
      const filterFields = copy.getFilterFields();
      filterFields?.setFiltersList(
        filterFields
          .getFiltersList()
          .filter((f: any) => f.getField() !== FieldProto.PRODUCT_TYPE)
      );
      return copy.serializeBinary();
    };
    expect(
      mocks.sent[1]
        .getFilterFields()
        .getFiltersList()
        .some((f: any) => f.getField() === FieldProto.PRODUCT_TYPE)
    ).toBe(false);
    expect(withoutAsOf(ours)).toEqual(withoutAsOf(mocks.sent[1]));
  });

  test("a failed position query shows the error, no rows and no buttons", async () => {
    mocks.responses = [];
    const failing = vi.fn();
    const { PositionClient } = await import(
      "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js"
    );
    (PositionClient as any).mockImplementationOnce(() => ({
      search: () => {
        const stream: any = {
          on(event: string, handler: (arg?: any) => void) {
            if (event === "error")
              queueMicrotask(() => handler(new Error("ledger down")));
            return stream;
          },
        };
        failing();
        return stream;
      },
      validateQueryRequest: (_r: any, cb: any) => cb(new Error("no")),
    }));
    const data: any = await load({
      url: new URL(
        `http://localhost/data/options/expired?businessDate=${BUSINESS_DATE}`
      ),
      locals: { user: { apiKey: "key" } },
    } as any);
    expect(failing).toHaveBeenCalled();
    expect(data.rows).toEqual([]);
    render(ExpiredPage, { props: { data } });
    expect(screen.getByRole("alert").textContent).toContain(
      "Positions could not be loaded, so nothing is shown."
    );
    expect(
      screen.queryAllByRole("button", { name: /Confirm|Record expiry/ })
    ).toEqual([]);
  });
});

describe("page", () => {
  test("re-rendered with the next load's data, the booked row is gone (metric 3)", async () => {
    const first = await loadAt(FIXTURE);
    const { component } = render(ExpiredPage, { props: { data: first } });
    expect(screen.getAllByRole("row")).toHaveLength(3);
    expect(
      screen.getByRole("rowheader", { name: label(US471_OPTIONS.put) })
    ).toBeTruthy();

    const second = await loadAt(FIXTURE.filter((p) => p !== LONG_PUT));
    component.$set({ data: second });
    await new Promise((r) => setTimeout(r, 0));
    expect(
      screen.queryByRole("rowheader", {
        name: label(US471_OPTIONS.put),
      })
    ).toBeNull();
    expect(
      screen.getByRole("rowheader", {
        name: label(US471_OPTIONS.call),
      })
    ).toBeTruthy();
  });

  test("long rows offer exercise, short rows assignment, both record expiry", async () => {
    render(ExpiredPage, { props: { data: await loadAt(FIXTURE) } });
    const [, shortRow, longRow] = screen.getAllByRole("row");
    const names = (row: HTMLElement) =>
      within(row)
        .getAllByRole("button")
        .map((b) => b.textContent?.trim());
    expect(names(shortRow)).toEqual(["Confirm assignment", "Record expiry"]);
    expect(names(longRow)).toEqual(["Confirm exercise", "Record expiry"]);
  });

  test("render, open a review row, cancel, unmount: no transaction call (metric 4)", async () => {
    const reviewRows = [
      {
        role: "PARENT",
        transactionType: "OPTION_EXPIRY",
        positionEffect: null,
        security: US471_OPTIONS.put.osi,
        quantity: "5",
        price: "",
        cashAmount: "",
      },
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ rows: reviewRows }), { status: 200 })
      );
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = render(ExpiredPage, {
      props: { data: await loadAt(FIXTURE) },
    });
    const longRow = screen.getAllByRole("row")[2];
    await fireEvent.click(
      within(longRow).getByRole("button", { name: /^Record expiry/ })
    );
    expect(
      await screen.findByRole("button", { name: "Book expiry" })
    ).toBeTruthy();
    expect(await screen.findByText("OPTION_EXPIRY")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Book expiry" }) as HTMLButtonElement)
        .disabled
    ).toBe(false);

    await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: "Book expiry" })).toBeNull();
    unmount();

    // Only the read-only review GET was fetched; no transaction client call.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toMatch(
      /^\/data\/options\/expired\/review\?.*kind=expiry/
    );
    expect(mocks.transactionCalls).toEqual([]);
  });

  test("the empty state when nothing is awaiting", async () => {
    render(ExpiredPage, { props: { data: await loadAt([]) } });
    expect(screen.getByText("No expired options are waiting.")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});
