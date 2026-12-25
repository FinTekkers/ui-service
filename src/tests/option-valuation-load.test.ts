/**
 * US-472: /data/securities/<uuid>'s load and an option's Valuation card.
 * The Security service client is stubbed; ledger-models' protos, armFor and
 * the measure catalog are real. The Cashflows and extras sections are
 * stubbed out: they are not what this item changes.
 *
 * - An option streams data.streamed.option from one Security/GetValuation
 *   call: its id, the date and the catalog's option measures.
 * - A bond gets no streamed key and sends no GetValuation.
 * - A call that never ends does not hold the load.
 * - Every client is built on getServiceConnection (the broker); no
 *   ValuationClient is ever built for an option.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";
import { SecurityValuationRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/security_valuation_request_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { load } from "../routes/(authenticated)/data/securities/[id=uuid]/+page.server";
import { securityOptionMeasures } from "$lib/measureCatalog";
import { LM } from "./helpers/us472LedgerModels";
import { fixtureProto, us417Proto } from "./helpers/us417Securities";
import {
  US472_FULL,
  US472_OPTION,
  buildUs472Response,
} from "./fixtures/options-us472";
import { US417_SECURITIES } from "./fixtures/securities-us417";

// Plain functions, not vi.fn(): Vitest 0.34's spy reports a rejection it
// passes through as a test failure even when the caller catches it.
const mocks = vi.hoisted(() => ({
  security: null as unknown,
  connections: 0,
  clientUrls: [] as string[],
  valuationClients: 0,
  requests: [] as any[],
  deadlines: [] as number[],
  respond: (_cb: Function) => {},
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => {
    mocks.connections += 1;
    return { url: "broker.test:80", credentials: {} };
  },
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({
    SecurityClient: function (url: string) {
      mocks.clientUrls.push(url);
      return {
        getByIds: (_request: unknown, callback: Function) =>
          setTimeout(() =>
            callback(null, { getSecurityResponseList: () => [mocks.security] })
          ),
        getValuation: (
          request: unknown,
          _metadata: unknown,
          options: { deadline: number },
          callback: Function
        ) => {
          mocks.requests.push(request);
          mocks.deadlines.push(options.deadline);
          mocks.respond(callback);
        },
      };
    },
  })
);
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  () => ({
    ValuationClient: function () {
      mocks.valuationClients += 1;
      return {};
    },
  })
);
vi.mock("$lib/server/cashflow-schedule", () => ({
  cashflowScheduleFor: async () => ({ state: "not-applicable" }),
}));
vi.mock("$lib/server/security-extras", () => ({
  securityExtras: async () => ({}),
}));

const user = { id: "u", name: "User", email: "", apiKey: "key" };
const event = (id: string, search = "") =>
  ({
    params: { id },
    locals: { user },
    url: new URL(`http://localhost/data/securities/${id}${search}`),
  } as any);

beforeEach(() => {
  mocks.connections = 0;
  mocks.clientUrls = [];
  mocks.valuationClients = 0;
  mocks.requests = [];
  mocks.deadlines = [];
  mocks.respond = (cb) =>
    setTimeout(() => cb(null, buildUs472Response(US472_FULL, LM)));
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

describe("US-472: an option's page streams its valuation", () => {
  test("one GetValuation with the option's id, the date and the catalog measures", async () => {
    mocks.security = fixtureProto(US472_OPTION);
    const data: any = await load(event(US472_OPTION.uuid, "?asOf=2026-09-30"));
    expect(data.security).toBeTruthy();
    expect(data.streamed.option).toBeInstanceOf(Promise);

    const option = await data.streamed.option;
    expect(option.state).toBe("ok");
    expect(option.securityPrice).toEqual({
      value: "1.42",
      date: "2026-09-30",
    });

    expect(mocks.requests).toHaveLength(1);
    const request = SecurityValuationRequestProto.deserializeBinary(
      mocks.requests[0].serializeBinary()
    );
    expect(
      UUID.fromU8Array(request.getSecurityId()!.getRawUuid_asU8()).toString()
    ).toBe(US472_OPTION.uuid);
    expect(
      new Date(request.getAsofDatetime()!.getTimestamp()!.getSeconds() * 1000)
        .toISOString()
        .slice(0, 10)
    ).toBe("2026-09-30");
    expect(request.getMeasuresList()).toEqual(
      securityOptionMeasures().map((m) => m.enum_value)
    );
    expect(mocks.deadlines[0]).toBeGreaterThan(Date.now());
  });

  test("broker only: every client is built on getServiceConnection, none for valuation", async () => {
    mocks.security = fixtureProto(US472_OPTION);
    const data: any = await load(event(US472_OPTION.uuid));
    await data.streamed.option;
    // GetByIds and GetValuation, each on a broker connection.
    expect(mocks.connections).toBe(2);
    expect(mocks.clientUrls).toEqual(["broker.test:80", "broker.test:80"]);
    expect(mocks.valuationClients).toBe(0);
  });

  test("a call that never ends does not hold the load", async () => {
    mocks.security = fixtureProto(US472_OPTION);
    mocks.respond = () => undefined;
    const data: any = await load(event(US472_OPTION.uuid));
    expect(data.security).toBeTruthy();
    const settled = await Promise.race([
      data.streamed.option.then(() => "settled"),
      new Promise((r) => setTimeout(() => r("pending"), 50)),
    ]);
    expect(settled).toBe("pending");
  });

  test("a failed call is the card's error state; the load still returns", async () => {
    mocks.security = fixtureProto(US472_OPTION);
    mocks.respond = (cb) =>
      setTimeout(() => cb({ code: 14, details: "broker unreachable" }));
    const data: any = await load(event(US472_OPTION.uuid));
    expect(data.security).toBeTruthy();
    await expect(data.streamed.option).resolves.toEqual({
      state: "error",
      message: "UNAVAILABLE: broker unreachable",
    });
  });
});

describe("US-472: other securities send no option call", () => {
  test("a bond gets no streamed key and no GetValuation", async () => {
    mocks.security = us417Proto("bond");
    const data: any = await load(event(US417_SECURITIES.bond.uuid));
    expect(data.security).toBeTruthy();
    expect(data).not.toHaveProperty("streamed");
    expect(mocks.requests).toHaveLength(0);
  });
});
