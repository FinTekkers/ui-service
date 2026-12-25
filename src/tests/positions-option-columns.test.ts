/**
 * US-471: /data/positions shows an option row's strike, expiry, call or
 * put, market value, price date and the ledger's status. Each test streams
 * real ledger-models PositionProtos (SECURITY packed as the option's
 * SecurityProto, PRICE as a PriceProto, LS-332's warnings) from a stubbed
 * PositionClient through the real load (FetchPosition, elementsToReturn,
 * optionOfPosition) and renders the real page. No backend is reached.
 *
 * - Metric 3: a live option row shows strike, expiry, call/put, market
 *   value and price date.
 * - Metric 4: two expired rows show the ledger's two statuses verbatim and
 *   an empty market value cell, never $0.00 or the quote.
 * - Guardrail 1: a status sent with a value shows both; a past-expiry row
 *   with a value and no status shows its value and no status (the UI works
 *   out no expiry).
 * - Guardrail 3: a bond-only view shows today's headers; in a mixed view
 *   the bond keeps its value and leaves the option cells blank; the request
 *   fields are unchanged.
 */
import { cleanup, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  responses: [] as any[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));
vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: vi.fn().mockResolvedValue([]),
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
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import responsePkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import errorPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import messagePkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import pricePkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import priceSourcePkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js";
import localTimestampPkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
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
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb";
import { toDecimalProto } from "$lib/decimal";
import {
  US471_OPTIONS,
  buildUs471Option,
  type Us471Models,
} from "./fixtures/option-us471";
import { load } from "../routes/(authenticated)/data/positions/+page.server";
import PositionsPage from "../routes/(authenticated)/data/positions/+page.svelte";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const { PositionProto, PositionTypeProto, PositionViewProto } = positionPkg;
const { FieldMapEntry, MeasureMapEntry } = positionUtilPkg;
const { QueryPositionResponseProto } = responsePkg;
const { WarningProto, ErrorCode } = errorPkg;
const { Message } = messagePkg;
const { PriceProto } = pricePkg;
const { PriceSourceProto } = priceSourcePkg;
const { LocalTimestampProto } = localTimestampPkg;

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

const AWAITING = "expired, awaiting exercise";
// Not in the UI's date format: the cell must be the ledger's text verbatim.
const CLOSE_MISSING = "underlier close missing for 16 Oct 2026";

function localTimestamp(iso: string) {
  return new LocalTimestampProto()
    .setTimestamp(
      new Timestamp().setSeconds(Date.parse(`${iso}T00:00:00Z`) / 1000)
    )
    .setTimeZone("UTC");
}

function packed(field: number, message: any, typeName: string) {
  const any = new Any();
  any.pack(message.serializeBinary(), typeName);
  return new FieldMapEntry().setField(field).setFieldValuePacked(any);
}

function bondSecurity() {
  return new LM.SecurityProto()
    .setUuid(
      new UUID(
        UUID.fromString("47100000-0000-4000-8000-0000000000b1")
      ).toUUIDProto()
    )
    .setProductType(ProductTypeProto.TREASURY_NOTE)
    .setIdentifiersList([
      new LM.IdentifierProto()
        .setIdentifierType(IdentifierTypeProto.CUSIP)
        .setIdentifierValue("912828YK0"),
    ]);
}

/**
 * A position on `security`, keyed by its description, with measures (a
 * measure left out is absent), an optional PRICE and LS-332 style warnings
 * ([code, measure, text]).
 */
function position(
  description: string,
  security: any,
  measures: Record<string, string>,
  opts: {
    price?: { price: string; date: string };
    warnings?: Array<[number, number, string]>;
  } = {}
) {
  const proto = new PositionProto()
    .setPositionView(PositionViewProto.DEFAULT_VIEW)
    .setPositionType(PositionTypeProto.TAX_LOT);
  proto.addFields(
    packed(
      FieldProto.SECURITY,
      security,
      "fintekkers.models.security.SecurityProto"
    )
  );
  proto.addFields(
    new FieldMapEntry()
      .setField(FieldProto.SECURITY_DESCRIPTION)
      .setStringValue(description)
  );
  for (const [name, value] of Object.entries(measures)) {
    proto.addMeasures(
      new MeasureMapEntry()
        .setMeasure(MeasureProto[name as keyof typeof MeasureProto])
        .setMeasureDecimalValue(toDecimalProto(value))
    );
  }
  if (opts.price) {
    proto.addFields(
      packed(
        FieldProto.PRICE,
        new PriceProto()
          .setPrice(toDecimalProto(opts.price.price))
          .setAsOf(localTimestamp(opts.price.date))
          .setPriceSource(PriceSourceProto.MARKET),
        "fintekkers.models.price.PriceProto"
      )
    );
  }
  for (const [code, measure, text] of opts.warnings ?? []) {
    proto.addWarnings(
      new WarningProto()
        .setCode(code as any)
        .setMeasure(measure as any)
        .setDetail(new Message().setMessageForUser(text))
    );
  }
  return proto;
}

const response = (positions: any[]) =>
  new QueryPositionResponseProto().setPositionsList(positions);

function pageUrl(params: Record<string, string> = {}): string {
  const qs = new URLSearchParams({
    fields: "SECURITY,SECURITY_DESCRIPTION",
    measures: "DIRECTED_QUANTITY,MARKET_VALUE",
    positionView: "DEFAULT_VIEW",
    positionType: "TAX_LOT",
    ...params,
  });
  return `/data/positions?${qs}`;
}

async function renderAt(path: string, responses: any[]) {
  mocks.responses = responses;
  window.history.replaceState({}, "", path);
  const data: any = await load({
    locals: { user: { apiKey: "key" } },
    request: { url: `http://localhost${path}` },
  } as any);
  render(PositionsPage, { props: { data } });
  return data;
}

function cellText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

function headers(): string[] {
  return Array.from(screen.getByRole("table").querySelectorAll("thead th")).map(
    (th) => cellText(th).replace(/[↑↓]/g, "").trim()
  );
}

function rowOf(description: string): Record<string, string> {
  const names = headers();
  const row = Array.from(screen.getByRole("table").querySelectorAll("tbody tr"))
    .map((tr) =>
      Object.fromEntries(
        Array.from(tr.querySelectorAll("td")).map((td, i) => [
          names[i],
          cellText(td),
        ])
      )
    )
    .find((r) => r["Security Description"] === description);
  if (!row) throw new Error(`no row ${description}`);
  return row;
}

const OPTION_HEADERS = ["Strike", "Expiry", "Call / put", "Status"];
const option = (key: keyof typeof US471_OPTIONS) =>
  buildUs471Option(US471_OPTIONS[key], LM);

beforeEach(() => {
  mocks.sent = [];
  mocks.responses = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("metric 3: a live option row", () => {
  test("shows strike, expiry, call/put, market value and price date", async () => {
    await renderAt(pageUrl({ priceUsed: "true" }), [
      response([
        position(
          "AMZN Jan 2027 265 call",
          option("live"),
          { DIRECTED_QUANTITY: "10", MARKET_VALUE: "1420.00" },
          { price: { price: "1.42", date: "2026-12-22" } }
        ),
      ]),
    ]);
    expect(headers()).toEqual(
      expect.arrayContaining([...OPTION_HEADERS, "Price date"])
    );
    const row = rowOf("AMZN Jan 2027 265 call");
    expect(row.Strike).toBe("265");
    expect(row.Expiry).toBe("2027-01-15");
    expect(row["Call / put"]).toBe("Call");
    expect(row["Market Value"]).toBe("$1,420.00");
    expect(row["Price date"]).toBe("2026-12-22");
    expect(row.Status).toBe("");
  });
});

describe("metric 4: expired options", () => {
  test("show the ledger's statuses verbatim and an empty market value", async () => {
    await renderAt(pageUrl({ priceUsed: "true" }), [
      response([
        position(
          "AMZN Oct 2026 265 call",
          option("call"),
          { DIRECTED_QUANTITY: "10" },
          {
            warnings: [
              [ErrorCode.EXPIRED, MeasureProto.MARKET_VALUE, AWAITING],
            ],
          }
        ),
        position(
          "AMZN Nov 2026 200 put",
          option("put"),
          { DIRECTED_QUANTITY: "5" },
          {
            warnings: [
              [
                ErrorCode.MISSING_INPUT,
                MeasureProto.MARKET_VALUE,
                CLOSE_MISSING,
              ],
            ],
          }
        ),
      ]),
    ]);
    const call = rowOf("AMZN Oct 2026 265 call");
    const put = rowOf("AMZN Nov 2026 200 put");
    expect(call.Status).toBe(AWAITING);
    expect(put.Status).toBe(CLOSE_MISSING);
    expect(put["Call / put"]).toBe("Put");
    for (const row of [call, put]) {
      expect(row["Market Value"]).toBe("");
      expect(row["Price date"]).toBe("");
    }
    expect(document.body.textContent).not.toMatch(/NaN/);
  });
});

describe("guardrail 1: values and statuses as sent", () => {
  test("a status sent with a value shows both", async () => {
    await renderAt(pageUrl(), [
      response([
        position(
          "AMZN Oct 2026 265 call",
          option("call"),
          { DIRECTED_QUANTITY: "10", MARKET_VALUE: "850.00" },
          {
            warnings: [
              [ErrorCode.EXPIRED, MeasureProto.MARKET_VALUE, AWAITING],
            ],
          }
        ),
      ]),
    ]);
    const row = rowOf("AMZN Oct 2026 265 call");
    expect(row["Market Value"]).toBe("$850.00");
    expect(row.Status).toBe(AWAITING);
  });

  test("a past-expiry row with a value and no status keeps its value; no status is made up", async () => {
    await renderAt(pageUrl(), [
      response([
        position("AMZN Oct 2026 265 call", option("call"), {
          DIRECTED_QUANTITY: "10",
          MARKET_VALUE: "0",
        }),
      ]),
    ]);
    const row = rowOf("AMZN Oct 2026 265 call");
    expect(row["Market Value"]).toBe("$0.00");
    expect(row.Status).toBe("");
  });
});

describe("guardrail 3: other products as before", () => {
  test("a bond-only view has today's headers and request", async () => {
    await renderAt(pageUrl(), [
      response([
        position("UST 2.25% 2027", bondSecurity(), {
          DIRECTED_QUANTITY: "100000",
          MARKET_VALUE: "98312.50",
        }),
      ]),
    ]);
    expect(headers()).toEqual([
      "Security",
      "Security Description",
      "Directed Quantity",
      "Market Value",
    ]);
    expect(rowOf("UST 2.25% 2027")["Market Value"]).toBe("$98,312.50");
    expect(mocks.sent[0].getFieldsList()).toEqual([
      FieldProto.SECURITY,
      FieldProto.SECURITY_DESCRIPTION,
    ]);
  });

  test("in a mixed view the bond keeps its value and leaves the option cells blank", async () => {
    await renderAt(pageUrl(), [
      response([
        position("UST 2.25% 2027", bondSecurity(), {
          DIRECTED_QUANTITY: "100000",
          MARKET_VALUE: "98312.50",
        }),
        position(
          "AMZN Oct 2026 265 call",
          option("call"),
          { DIRECTED_QUANTITY: "10" },
          {
            warnings: [
              [ErrorCode.EXPIRED, MeasureProto.MARKET_VALUE, AWAITING],
            ],
          }
        ),
      ]),
    ]);
    const bond = rowOf("UST 2.25% 2027");
    expect(bond["Market Value"]).toBe("$98,312.50");
    for (const header of OPTION_HEADERS) expect(bond[header]).toBe("");
    expect(document.body.textContent).not.toMatch(/NaN/);
  });

  test("a view without SECURITY asks for the user's fields only", async () => {
    await renderAt(
      pageUrl({ fields: "SECURITY_DESCRIPTION", measures: "MARKET_VALUE" }),
      [response([])]
    );
    expect(mocks.sent[0].getFieldsList()).toEqual([
      FieldProto.SECURITY_DESCRIPTION,
    ]);
  });
});
