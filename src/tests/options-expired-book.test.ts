/**
 * US-474: /data/options/expired's load, review and book, over the wire to
 * an in-process mock broker (tests/e2e/fixtures/mock-option-broker), never
 * the live broker, ledger or production tenant. The ledger URL variables
 * point at a closed port, so only the mock can answer. Every request names
 * its business date (2026-10-19, after the 16 Oct expiry); the clock is
 * not used.
 *
 * - Metric 1: load lists the long and short rows LS-332 marks "expired,
 *   awaiting exercise", not the close-missing, no-status or stock rows.
 *   Its query filters PRODUCT_TYPE EQUALS EQUITY_VANILLA, and the mock
 *   then answers with options only.
 * - Metric 2: Book on a long exercise and a short assignment sends one
 *   CreateOrUpdate whose transaction is byte for byte what US-473's
 *   builder makes for the same inputs (uuid and as_of aside).
 * - Metric 3: after a booked expiry, load runs the query again and the row
 *   is gone.
 * - Metric 4: load and review send no CreateOrUpdate or Validate.
 * - Metric 5: a refused uncovered call assignment answers "refused" with
 *   the broker's text unchanged, and the row stays listed.
 * - Guardrail 3: after DEADLINE_EXCEEDED the answer is "unclear"; a submit
 *   for a row no longer listed answers 409 "gone" and sends nothing.
 *
 * @vitest-environment node
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import transaction_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import type { TransactionProto as TransactionProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import {
  AMZN_ID,
  AWAITING_TEXT,
  OPTION_ID,
  OPTION_LONG_ID,
  OPTION_PUT_ID,
  PORTFOLIO_ID,
  PORTFOLIO_NAME,
  startMockOptionBroker,
  type MockOptionBroker,
} from "../../tests/e2e/fixtures/mock-option-broker";
import type { AwaitingRow } from "$lib/optionExpiry";

import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import position_util_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { StringValue } from "google-protobuf/google/protobuf/wrappers_pb";

const { TransactionProto } = transaction_pkg;
const { FieldProto } = field_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { PositionFilterOperator } = position_util_pkg;
const { TransactionTypeProto } = transaction_type_pkg;

const BUSINESS_DATE = "2026-10-19";
const UNCOVERED =
  "Assignment refused: the call is not covered. The portfolio holds 0 AMZN and needs 300.";

let broker: MockOptionBroker;
let page: any;
let reviewGet: (event: any) => Promise<Response>;
let builder: typeof import("$lib/server/optionEvents");
let eventInputOf: typeof import("$lib/server/expiredOptions").eventInputOf;

beforeAll(async () => {
  broker = await startMockOptionBroker();
  process.env.BROKER_HOST = broker.address;
  process.env.LEDGER_SERVICE_HOST = "127.0.0.1";
  process.env.LEDGER_SERVICE_PORT = "1";
  process.env.API_URL = "http://127.0.0.1:1";
  // After the env: $lib/grpc-auth reads BROKER_HOST when it loads.
  page = await import(
    "../routes/(authenticated)/data/options/expired/+page.server"
  );
  ({ GET: reviewGet } = (await import(
    "../routes/(authenticated)/data/options/expired/review/+server"
  )) as any);
  builder = await import("$lib/server/optionEvents");
  ({ eventInputOf } = await import("$lib/server/expiredOptions"));
});

afterAll(async () => {
  await broker?.close();
});

beforeEach(() => {
  broker.reset();
});

const locals = { user: { apiKey: "test-key" }, session: null };
const key = (securityId: string) => `${PORTFOLIO_ID}:${securityId}`;
const sends = () =>
  broker.log.filter((r) => r.rpc === "CreateOrUpdate" || r.rpc === "Validate");

async function load(): Promise<{ rows: AwaitingRow[]; [k: string]: any }> {
  return page.load({
    url: new URL(
      `http://localhost/data/options/expired?businessDate=${BUSINESS_DATE}`
    ),
    locals,
  });
}

async function book(securityId: string, kind: string) {
  const body = new FormData();
  body.set("portfolioId", PORTFOLIO_ID);
  body.set("securityId", securityId);
  body.set("kind", kind);
  body.set("businessDate", BUSINESS_DATE);
  const result = await page.actions.book({
    request: new Request("http://localhost/data/options/expired?/book", {
      method: "POST",
      body,
    }),
    locals,
  });
  // fail() gives an ActionFailure ({ status, data }); success the data.
  return "status" in result && "data" in result
    ? { status: result.status, ...result.data }
    : { status: 200, ...result };
}

/**
 * The transaction without what differs per build: uuid and as_of, and its
 * price's uuid and as_of, at every level.
 */
function normalised(tx: TransactionProtoType): Uint8Array {
  const copy = TransactionProto.deserializeBinary(tx.serializeBinary());
  const strip = (t: TransactionProtoType) => {
    t.clearUuid();
    t.clearAsOf();
    t.getPrice()?.clearUuid();
    t.getPrice()?.clearAsOf();
    t.getChildtransactionsList().forEach(strip);
  };
  strip(copy);
  return copy.serializeBinary();
}

describe("load (metric 1)", () => {
  test("lists the long and short awaiting rows only, with the ledger's text", async () => {
    const data = await load();
    expect(data.error).toBeNull();
    expect(data.rows.map((r) => [r.securityId, r.side, r.quantity])).toEqual([
      [OPTION_ID, "SHORT", "-3"],
      [OPTION_LONG_ID, "LONG", "2"],
      [OPTION_PUT_ID, "SHORT", "-5"],
    ]);
    expect(data.rows[0]).toMatchObject({
      positionKey: key(OPTION_ID),
      portfolioName: PORTFOLIO_NAME,
      osi: "AMZN  261016C00265000",
      putCall: "Call",
      strike: "265",
      expiry: "2026-10-16",
      contracts: "3",
      status: AWAITING_TEXT,
    });
    // The underlier-close-missing row is counted for the link, not listed.
    expect(data.closeMissing).toBe(1);
  });

  test("the query asks for options only, and the mock answers with options only", async () => {
    await load();
    const [search] = broker.log.filter((r) => r.rpc === "Position/Search");
    const productTypes = search.request
      .getFilterFields()
      .getFiltersList()
      .filter((f: any) => f.getField() === FieldProto.PRODUCT_TYPE);
    expect(productTypes).toHaveLength(1);
    expect(productTypes[0].getOperator()).toBe(PositionFilterOperator.EQUALS);
    expect(
      StringValue.deserializeBinary(
        productTypes[0].getFieldValuePacked().getValue_asU8()
      ).getValue()
    ).toBe("EQUITY_VANILLA");

    // The same query with and without the filter: AMZN stock only without.
    const { FetchPosition } = await import("$lib/positions");
    const { EXPIRED_OPTION_FIELDS, EXPIRED_OPTION_MEASURES } = await import(
      "$lib/server/expiredOptions"
    );
    const securityIds = async (opts: { productType?: string }) =>
      (
        await FetchPosition(
          { fields: EXPIRED_OPTION_FIELDS, measures: EXPIRED_OPTION_MEASURES },
          PositionViewProto.DEFAULT_VIEW,
          PositionTypeProto.TRANSACTION,
          undefined,
          "asc",
          undefined,
          undefined,
          undefined,
          undefined,
          undefined,
          "test-key",
          undefined,
          opts
        )
      ).map((p: any) => String(p[FieldProto.SECURITY_ID]));
    expect(await securityIds({})).toContain(AMZN_ID);
    const options = await securityIds({ productType: "EQUITY_VANILLA" });
    expect(options).toHaveLength(5);
    expect(options).not.toContain(AMZN_ID);
  });
});

describe("book (metric 2)", () => {
  test.each([
    [
      "long exercise",
      OPTION_LONG_ID,
      "exercise",
      TransactionTypeProto.OPTION_EXERCISE,
    ],
    [
      "short assignment",
      OPTION_ID,
      "assignment",
      TransactionTypeProto.OPTION_ASSIGNMENT,
    ],
  ])(
    "%s sends one CreateOrUpdate equal to US-473's builder output",
    async (_name, securityId, kind, type) => {
      const row = (await load()).rows.find((r) => r.securityId === securityId)!;
      broker.reset();
      const result = await book(securityId, kind);
      expect(result).toMatchObject({
        status: 200,
        outcome: "booked",
        positionKey: key(securityId),
      });
      const created = broker.created();
      expect(created).toHaveLength(1);
      expect(created[0].getTransactionType()).toBe(type);
      expect(created[0].getChildtransactionsList().length).toBeGreaterThan(0);

      const expected = await builder.buildOptionEvent(
        eventInputOf(row, kind as "exercise" | "assignment"),
        "test-key"
      );
      const obj = (b: Uint8Array) =>
        TransactionProto.deserializeBinary(b).toObject();
      expect(obj(normalised(created[0]))).toEqual(
        obj(normalised(expected.proto))
      );
      expect(normalised(created[0])).toEqual(normalised(expected.proto));
    }
  );
});

describe("recorded expiry (metric 3)", () => {
  test("after the broker accepts it, the query runs again and the row is gone", async () => {
    const result = await book(OPTION_PUT_ID, "expiry");
    expect(result).toMatchObject({ status: 200, outcome: "booked" });
    const created = broker.created();
    expect(created).toHaveLength(1);
    expect(created[0].getTransactionType()).toBe(
      TransactionTypeProto.OPTION_EXPIRY
    );

    const searchesBefore = broker.log.filter(
      (r) => r.rpc === "Position/Search"
    ).length;
    const data = await load();
    expect(broker.log.filter((r) => r.rpc === "Position/Search").length).toBe(
      searchesBefore + 1
    );
    expect(data.rows.map((r) => r.securityId)).toEqual([
      OPTION_ID,
      OPTION_LONG_ID,
    ]);
  });
});

describe("no click books nothing (metric 4)", () => {
  test("load and the review row's preview send no CreateOrUpdate or Validate", async () => {
    await load();
    const res = await reviewGet({
      url: new URL(
        `http://localhost/data/options/expired/review?portfolioId=${PORTFOLIO_ID}&securityId=${OPTION_ID}&kind=assignment&businessDate=${BUSINESS_DATE}`
      ),
      locals,
    });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.rows.map((r: any) => r.role)).toEqual([
      "PARENT",
      "STOCK",
      "CASH",
    ]);
    expect(sends()).toEqual([]);
  });
});

describe("refusal (metric 5)", () => {
  test("an uncovered call assignment refused by the broker: its text unchanged, the row stays", async () => {
    broker.createError = { code: 9, details: UNCOVERED }; // FAILED_PRECONDITION
    const result = await book(OPTION_ID, "assignment");
    expect(result).toMatchObject({
      status: 422,
      outcome: "refused",
      positionKey: key(OPTION_ID),
      message: UNCOVERED,
      source: "server",
    });
    expect(broker.created()).toHaveLength(1);
    expect((await load()).rows.map((r) => r.securityId)).toContain(OPTION_ID);
  });
});

describe("unclear reply and a stale submit (guardrail 3)", () => {
  test("DEADLINE_EXCEEDED is unclear; a submit for a row no longer listed is 409 gone and sends nothing", async () => {
    broker.createError = { code: 4, details: "Deadline exceeded" };
    const unclear = await book(OPTION_PUT_ID, "expiry");
    expect(unclear).toMatchObject({ status: 504, outcome: "unclear" });
    expect(broker.created()).toHaveLength(1);

    // The ledger did book it after all: the next query no longer lists it.
    broker.reset();
    broker.booked.add(OPTION_PUT_ID);
    const again = await book(OPTION_PUT_ID, "expiry");
    expect(again).toEqual({
      status: 409,
      outcome: "gone",
      positionKey: key(OPTION_PUT_ID),
    });
    expect(sends()).toEqual([]);
  });

  test("the wrong kind for the side, an unknown kind or no sign-in sends nothing", async () => {
    expect(await book(OPTION_LONG_ID, "assignment")).toMatchObject({
      status: 400,
      outcome: "invalid",
    });
    expect(await book(OPTION_ID, "bulk")).toMatchObject({
      status: 400,
      outcome: "invalid",
    });
    const anonymous = await page.actions.book({
      request: new Request("http://localhost/data/options/expired?/book", {
        method: "POST",
        body: new FormData(),
      }),
      locals: { user: null },
    });
    expect(anonymous.status).toBe(401);
    expect(sends()).toEqual([]);
  });
});
