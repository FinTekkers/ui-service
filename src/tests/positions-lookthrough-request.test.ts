/**
 * US-393: the QueryPositionRequestProto FetchPosition sends, read off a
 * mocked PositionClient, and the warnings it reads back.
 *
 * - Toggle off (no options): the bytes equal REQUEST_BEFORE_US393, captured
 *   from FetchPosition before this item with the same inputs (metric 1).
 * - `{ lookthrough: true }` sets QueryPositionRequestProto.lookthrough
 *   (field 34, LM-587) and nothing else changes (metric 2).
 * - `errors_or_warnings` texts reach `opts.warnings` (metric 5).
 * - US-474: `{ productType }` adds one PRODUCT_TYPE EQUALS string filter
 *   and nothing else changes; without it no such filter is sent.
 * - Rows from protos without look-through carry no `_lineKind`, `_via` or
 *   `_securityKey` (guardrail 3).
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  responses: [] as any[],
  getSecurity: vi.fn(),
  resolverOptions: [] as any[],
}));

vi.mock("@fintekkers/ledger-models/node/wrappers/util/link-resolver", () => ({
  default: vi.fn().mockImplementation((opts: any) => {
    mocks.resolverOptions.push(opts);
    return { getSecurity: mocks.getSecurity };
  }),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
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

import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import positionPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import responsePkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import summaryPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js";
import errorPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import messagePkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import securityPkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifierPkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import identifierTypePkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { Any } from "google-protobuf/google/protobuf/any_pb";
import { StringValue } from "google-protobuf/google/protobuf/wrappers_pb";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { toDecimalProto } from "$lib/decimal";
import { FetchPosition } from "$lib/positions";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const {
  PositionProto,
  PositionViewProto,
  PositionTypeProto,
  PositionLookthroughProto,
  LookthroughLineKindProto,
} = positionPkg;
const { FieldMapEntry, MeasureMapEntry, PositionFilterOperator } =
  positionUtilPkg;
const { SecurityProto } = securityPkg;
const { IdentifierProto } = identifierPkg;
const { IdentifierTypeProto } = identifierTypePkg;
const { QueryPositionResponseProto } = responsePkg;
const { SummaryProto } = summaryPkg;
const { WarningProto, ErrorProto, ErrorCode } = errorPkg;
const { Message } = messagePkg;

// FetchPosition's request on main before US-393 (a5c6f76), for the inputs
// in fetchToday() at NOW. The toggle-off request must stay these bytes.
const REQUEST_BEFORE_US393 =
  "087c120218015004a00101a80101f201020c3dfa010201028202a801080a12021801aa01" +
  "4b081e22440a39747970652e676f6f676c65617069732e636f6d2f66696e74656b6b6572" +
  "732e6d6f64656c732e7574696c2e4c6f63616c4461746550726f746f120708ea0f100c18" +
  "12a00104aa0151080f224a0a34747970652e676f6f676c65617069732e636f6d2f66696e" +
  "74656b6b6572732e6d6f64656c732e7574696c2e5555494450726f746f12120a10550e84" +
  "00e29b41d4a716446655440000a001018a021a0a0608f8a295d9061210416d6572696361" +
  "2f4e65775f596f726b";

const NOW = new Date("2026-12-18T15:30:00Z");
const PORTFOLIO = "550e8400-e29b-41d4-a716-446655440000";

function fetchToday(opts?: {
  lookthrough?: boolean;
  warnings?: string[];
  productType?: string;
}) {
  const args = [
    {
      fields: [FieldProto.SECURITY, FieldProto.SECURITY_DESCRIPTION],
      measures: [MeasureProto.DIRECTED_QUANTITY, MeasureProto.MARKET_VALUE],
    },
    PositionViewProto.DEFAULT_VIEW,
    PositionTypeProto.TRANSACTION,
    undefined,
    "asc",
    undefined,
    "2026-12-18",
    "LESS_THAN_OR_EQUALS",
    undefined,
    PORTFOLIO,
    "key",
    undefined,
  ] as const;
  return opts === undefined
    ? (FetchPosition as any)(...args)
    : (FetchPosition as any)(...args, opts);
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");

function warning(text: string) {
  return new WarningProto()
    .setCode(ErrorCode.WARNING)
    .setDetail(new Message().setMessageForUser(text));
}

const AAPL_ID = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const SPY_ID = "6fa459ea-ee8a-4ca4-894e-db77e160355e";

function security(id: string, ticker: string) {
  return new SecurityProto()
    .setUuid(new UUID(UUID.fromString(id)).toUUIDProto())
    .setIdentifiersList([
      new IdentifierProto()
        .setIdentifierType(IdentifierTypeProto.EXCH_TICKER)
        .setIdentifierValue(ticker),
    ]);
}

/** A position as the server streams it: SECURITY, description, measures. */
function positionProto(
  sec: ReturnType<typeof security> | null,
  description: string | null,
  measures: Array<[number, string]>,
  lineKind?: number,
  via: any = security(SPY_ID, "SPY")
) {
  const fields = [];
  if (sec) {
    const any = new Any();
    any.pack(sec.serializeBinary(), "fintekkers.models.security.SecurityProto");
    fields.push(
      new FieldMapEntry().setField(FieldProto.SECURITY).setFieldValuePacked(any)
    );
  }
  if (description) {
    fields.push(
      new FieldMapEntry()
        .setField(FieldProto.SECURITY_DESCRIPTION)
        .setStringValue(description)
    );
  }
  const proto = new PositionProto()
    .setFieldsList(fields)
    .setMeasuresList(
      measures.map(([m, v]) =>
        new MeasureMapEntry()
          .setMeasure(m)
          .setMeasureDecimalValue(toDecimalProto(v))
      )
    );
  if (lineKind !== undefined) {
    proto.setLookthrough(
      new PositionLookthroughProto().setLineKind(lineKind).setViaSecurity(via)
    );
  }
  return proto;
}

function response(positions: any[], warnings: any[] = [], errors: any[] = []) {
  return new QueryPositionResponseProto()
    .setPositionsList(positions)
    .setErrorsOrWarnings(
      new SummaryProto().setWarningsList(warnings).setErrorsList(errors)
    );
}

/** The ETF as LS-261 sends it: a link with only the uuid. */
function spyLink() {
  return new SecurityProto()
    .setUuid(new UUID(UUID.fromString(SPY_ID)).toUUIDProto())
    .setIsLink(true);
}

beforeEach(() => {
  mocks.getSecurity.mockReset();
  mocks.resolverOptions.length = 0;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.sent.length = 0;
  mocks.responses.length = 0;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
});

describe("FetchPosition request", () => {
  test("with no options the bytes equal the request sent before US-393", async () => {
    await fetchToday();
    expect(mocks.sent).toHaveLength(1);
    expect(mocks.sent[0].getLookthrough()).toBe(false);
    expect(hex(mocks.sent[0].serializeBinary())).toBe(REQUEST_BEFORE_US393);
  });

  test("an empty options object sends the same bytes", async () => {
    await fetchToday({});
    expect(hex(mocks.sent[0].serializeBinary())).toBe(REQUEST_BEFORE_US393);
  });

  test("lookthrough: true sets the flag and changes nothing else", async () => {
    await fetchToday({ lookthrough: true });
    const sent = mocks.sent[0];
    expect(sent.getLookthrough()).toBe(true);
    // Field 34, varint: tag bytes 90 02, value 01.
    expect(hex(sent.serializeBinary())).toContain("900201");
    const cleared = sent.cloneMessage().setLookthrough(false);
    expect(hex(cleared.serializeBinary())).toBe(REQUEST_BEFORE_US393);
  });

  test("productType adds one PRODUCT_TYPE EQUALS string filter and changes nothing else", async () => {
    await fetchToday({ productType: "EQUITY_VANILLA" });
    const sent = mocks.sent[0];
    const filters = sent.getFilterFields().getFiltersList();
    const added = filters.filter(
      (f: any) => f.getField() === FieldProto.PRODUCT_TYPE
    );
    expect(added).toHaveLength(1);
    expect(added[0].getOperator()).toBe(PositionFilterOperator.EQUALS);
    expect(
      StringValue.deserializeBinary(
        added[0].getFieldValuePacked().getValue_asU8()
      ).getValue()
    ).toBe("EQUITY_VANILLA");
    const cleared = sent.cloneMessage();
    cleared
      .getFilterFields()
      .setFiltersList(
        filters.filter((f: any) => f.getField() !== FieldProto.PRODUCT_TYPE)
      );
    expect(hex(cleared.serializeBinary())).toBe(REQUEST_BEFORE_US393);
  });

  test("without productType no PRODUCT_TYPE filter is sent", async () => {
    await fetchToday({ lookthrough: false, warnings: [] });
    const filters = mocks.sent[0].getFilterFields().getFiltersList();
    expect(
      filters.some((f: any) => f.getField() === FieldProto.PRODUCT_TYPE)
    ).toBe(false);
    expect(hex(mocks.sent[0].serializeBinary())).toBe(REQUEST_BEFORE_US393);
  });
});

describe("FetchPosition warnings", () => {
  const NO_SPY = "no holdings for SPY on or before 2026-12-18";

  test("a warning's message_for_user reaches opts.warnings, once", async () => {
    // A per-position warning rides on PositionProto.warnings.
    const aapl = positionProto(null, "AAPL", [
      [MeasureProto.MARKET_VALUE, "1"],
    ]).setWarningsList([warning("stale price for AAPL")]);
    mocks.responses.push(
      response([aapl], [warning(NO_SPY)]),
      response([], [warning(NO_SPY)]),
      response(
        [],
        [],
        [
          new ErrorProto()
            .setCode(ErrorCode.UNKNOWN_ERROR)
            .setDetail(new Message().setMessageForUser("SPY price missing")),
        ]
      )
    );
    const warnings: string[] = [];
    await fetchToday({ lookthrough: true, warnings });
    // The per-position warning is a row badge's, not the page's.
    expect(warnings).toEqual([NO_SPY, "SPY price missing"]);
  });

  test("without a warnings array the rows still come back", async () => {
    mocks.responses.push(
      response(
        [positionProto(null, "AAPL", [[MeasureProto.MARKET_VALUE, "1"]])],
        [warning(NO_SPY)]
      )
    );
    const rows = await fetchToday({ lookthrough: true });
    expect(rows).toHaveLength(1);
  });
});

describe("FetchPosition rows", () => {
  function streamed() {
    mocks.responses.push(
      response([
        positionProto(security(AAPL_ID, "AAPL"), "Apple Inc.", [
          [MeasureProto.DIRECTED_QUANTITY, "50"],
        ]),
        positionProto(
          security(AAPL_ID, "AAPL"),
          "Apple Inc.",
          [
            [MeasureProto.DIRECTED_QUANTITY, "16.80"],
            [MeasureProto.MARKET_VALUE, "4200.00"],
          ],
          LookthroughLineKindProto.DERIVED
        ),
        positionProto(
          null,
          null,
          [[MeasureProto.MARKET_VALUE, "84.20"]],
          LookthroughLineKindProto.CASH_AND_OTHER
        ),
      ])
    );
  }

  test("look-through off: no row carries a look-through tag", async () => {
    streamed();
    const rows = await fetchToday();
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(Object.keys(row).filter((k) => k.startsWith("_"))).toEqual([]);
    }
  });

  test("look-through on: rows carry the server's line kind, ETF and security id", async () => {
    streamed();
    const rows = await fetchToday({ lookthrough: true });
    expect(rows[0]._lineKind).toBeUndefined();
    expect(rows[0]._securityKey).toBe(AAPL_ID);
    expect(rows[1]).toMatchObject({
      _lineKind: "DERIVED",
      _via: "SPY",
      _securityKey: AAPL_ID,
      [MeasureProto.DIRECTED_QUANTITY]: "16.80",
      [MeasureProto.MARKET_VALUE]: "4200.00",
    });
    expect(rows[2]).toMatchObject({
      _lineKind: "CASH_AND_OTHER",
      _via: "SPY",
      [MeasureProto.MARKET_VALUE]: "84.20",
    });
    expect(rows[2]._securityKey).toBeUndefined();
  });
});

describe("the ETF named on look-through rows", () => {
  function linkedRows() {
    mocks.responses.push(
      response([
        positionProto(
          security(AAPL_ID, "AAPL"),
          "Apple Inc.",
          [[MeasureProto.DIRECTED_QUANTITY, "16.80"]],
          LookthroughLineKindProto.DERIVED,
          spyLink()
        ),
        positionProto(
          null,
          null,
          [[MeasureProto.MARKET_VALUE, "84.20"]],
          LookthroughLineKindProto.CASH_AND_OTHER,
          spyLink()
        ),
      ])
    );
  }

  test("a linked ETF is looked up once, with the caller's key, and named by ticker", async () => {
    mocks.getSecurity.mockResolvedValue({ proto: security(SPY_ID, "SPY") });
    linkedRows();
    const rows = await fetchToday({ lookthrough: true });
    expect(mocks.getSecurity).toHaveBeenCalledTimes(1);
    expect(mocks.getSecurity.mock.calls[0][0].toString()).toBe(SPY_ID);
    expect(mocks.resolverOptions).toEqual([{ apiKey: "key" }]);
    expect(rows.map((r: any) => r._via)).toEqual(["SPY", "SPY"]);
    expect(rows.some((r: any) => "_viaId" in r)).toBe(false);
  });

  test("an ETF that can't be read is named ETF, and the rows still load", async () => {
    mocks.getSecurity.mockRejectedValue(new Error("UNAVAILABLE"));
    linkedRows();
    const rows = await fetchToday({ lookthrough: true });
    expect(rows.map((r: any) => r._via)).toEqual(["ETF", "ETF"]);
  });

  test("look-through off never looks anything up", async () => {
    linkedRows();
    await fetchToday();
    expect(mocks.resolverOptions).toEqual([]);
  });
});
