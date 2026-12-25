/**
 * US-471 metric 1: /data/securities searched by identifierType OSI for
 * `AMZN  261016C00265000` sends the value with both inner spaces and
 * returns the option. The single hit runs securityExtras for an OPTION
 * without throwing, and its row carries the option's terms as sent.
 *
 * The SecurityClient is stubbed; no backend is reached.
 *
 * @vitest-environment node
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requests: [] as any[],
  results: [] as unknown[],
  priceSeriesCalls: 0,
}));

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    return {
      SecurityClient: vi.fn().mockImplementation(() => ({
        search: (request: any) => {
          mocks.requests.push(request);
          const stream = new EventEmitter();
          setTimeout(() => {
            stream.emit("data", {
              getSecurityResponseList: () => mocks.results,
            });
            stream.emit("end");
          }, 0);
          return stream;
        },
        // No stored closes: ledger-service answers NOT_FOUND (LS-266).
        getPriceSeries: (_request: any, callback: any) => {
          mocks.priceSeriesCalls += 1;
          callback({ code: 5, details: "no closes" });
        },
      })),
    };
  }
);
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: vi
    .fn()
    .mockReturnValue({ url: "localhost:80", credentials: {} }),
}));
vi.mock("$lib/security-delete", () => ({ deleteSecurity: vi.fn() }));

import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import {
  US471_OPTIONS,
  buildUs471Option,
  type Us471Models,
} from "./fixtures/option-us471";
import { load } from "../routes/(authenticated)/data/securities/+page.server";

const LM: Us471Models = {
  SecurityProto: security_pkg.SecurityProto,
  OptionDetailsProto: security_pkg.OptionDetailsProto,
  IdentifierProto: identifier_pkg.IdentifierProto,
  LocalDateProto: local_date_pkg.LocalDateProto,
  ProductTypeProto: ProductTypeProto as unknown as Record<string, number>,
  IdentifierTypeProto: IdentifierTypeProto as unknown as Record<string, number>,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

const OSI = "AMZN  261016C00265000";
const user = { id: "u", name: "User", email: "", apiKey: "key" };

function event(query: string) {
  return {
    locals: { user },
    request: { url: `http://localhost/data/securities?${query}` },
  } as any;
}

/** The IdentifierProto the search filters on. */
function filteredIdentifier() {
  const entry = mocks.requests[0].getSearchSecurityInput().getFiltersList()[0];
  return identifier_pkg.IdentifierProto.deserializeBinary(
    entry.getFieldValuePacked().getValue_asU8()
  );
}

beforeEach(() => {
  mocks.requests = [];
  mocks.results = [buildUs471Option(US471_OPTIONS.call, LM)];
  mocks.priceSeriesCalls = 0;
});

describe("US-471: search by OSI", () => {
  test("sends the OSI value with both inner spaces and returns the option", async () => {
    const query = new URLSearchParams({
      identifierType: "OSI",
      identifier: OSI,
    }).toString();
    const data: any = await load(event(query));

    expect(mocks.requests).toHaveLength(1);
    const sent = filteredIdentifier();
    expect(sent.getIdentifierType()).toBe(IdentifierTypeProto.OSI);
    expect(sent.getIdentifierValue()).toBe(OSI);

    expect(data.security).toHaveLength(1);
    expect(data.security[0]).toMatchObject({
      identifier: OSI,
      identifierType: "OSI",
      productType: "EQUITY_VANILLA",
      uuidStr: US471_OPTIONS.call.uuid,
      option: { strike: "265", expiry: "2026-10-16", putCall: "Call" },
    });
  });

  test("the single OPTION hit runs securityExtras without throwing", async () => {
    const data: any = await load(
      event(`identifierType=OSI&identifier=${encodeURIComponent(OSI)}`)
    );
    // Price history was asked for; NOT_FOUND means no section. Dividends
    // and splits are for equities and ETFs only.
    expect(mocks.priceSeriesCalls).toBe(1);
    expect(data.extras).toEqual({});
  });
});
