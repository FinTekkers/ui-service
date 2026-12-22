/**
 * US-418: the SearchCorporateActions reader ($lib/server/corporate-actions).
 * It follows every page (guardrail 3), sends the hyphenated security UUID,
 * maps an unset date or amount to null, never a default (guardrail 4), and
 * never calls CreateOrUpdateCorporateActions (guardrail 1).
 */
import fs from "fs";
import path from "path";
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  SecurityClient: vi.fn(),
  getServiceConnection: vi.fn(),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  () => ({ SecurityClient: mocks.SecurityClient })
);

import { QueryCorporateActionsResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_response_pb.js";
import type { QueryCorporateActionsRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_corporate_actions_request_pb.js";
import { DividendProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/dividend_pb.js";
import { SplitProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/split_pb.js";
import {
  CashDetailsProto,
  SecurityProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { toDecimalProto } from "$lib/decimal";
import {
  CorporateActionsError,
  fetchCorporateActions,
  searchCorporateActions,
  type SearchCorporateActions,
} from "$lib/server/corporate-actions";

const KEY = "sentinel-corporate-actions-key";
const AAPL_ID = "41800000-0000-4000-8000-0000000aa9e1";

const date = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new LocalDateProto().setYear(y).setMonth(m).setDay(d);
};

const dividend = (exDate: string | null, amount: string | null) => {
  const d = new DividendProto();
  if (exDate) d.setExDate(date(exDate));
  if (amount) d.setAmount(toDecimalProto(amount));
  d.setSettlementCurrency(
    new SecurityProto().setCashDetails(new CashDetailsProto().setCashId("USD"))
  );
  return d;
};

const split = (exDate: string | null, from: string, to: string) => {
  const s = new SplitProto()
    .setFromQuantity(toDecimalProto(from))
    .setToQuantity(toDecimalProto(to));
  if (exDate) s.setExDate(date(exDate));
  return s;
};

const page = (
  next: string,
  dividends: DividendProto[] = [],
  splits: SplitProto[] = []
) =>
  new QueryCorporateActionsResponseProto()
    .setDividendsList(dividends)
    .setSplitsList(splits)
    .setNextPageToken(next);

/** A SearchCorporateActions that answers each page token from `pages`. */
function pagedCall(pages: Record<string, QueryCorporateActionsResponseProto>) {
  const requests: QueryCorporateActionsRequestProto[] = [];
  const call: SearchCorporateActions = async (request, apiKey) => {
    expect(apiKey).toBe(KEY);
    requests.push(request);
    const response = pages[request.getPageToken()];
    if (!response) throw new Error(`no page ${request.getPageToken()}`);
    return response;
  };
  return { call, requests };
}

describe("fetchCorporateActions: paging (guardrail 3)", () => {
  test("merges two pages; the second request sends page_token p2", async () => {
    const { call, requests } = pagedCall({
      "": page("p2", [dividend("2020-08-07", "0.82")]),
      p2: page(
        "",
        [dividend("2020-11-06", "0.205")],
        [split("2020-08-31", "1.000000", "4.000000")]
      ),
    });
    const actions = await fetchCorporateActions(AAPL_ID, KEY, call);
    expect(requests.map((r) => r.getPageToken())).toEqual(["", "p2"]);
    expect(actions.dividends.map((d) => d.exDate)).toEqual([
      "2020-11-06",
      "2020-08-07",
    ]);
    expect(actions.splits).toEqual([
      { exDate: "2020-08-31", from: "1.000000", to: "4.000000" },
    ]);
  });

  test("a short first page with a token is still followed", async () => {
    // One row on page 1, far under any limit: not the last page (LM-591 ADR).
    const { call, requests } = pagedCall({
      "": page("p2", [dividend("2024-02-09", "0.24")]),
      p2: page("p3"),
      p3: page("", [dividend("2023-02-10", "0.23")]),
    });
    const actions = await fetchCorporateActions(AAPL_ID, KEY, call);
    expect(requests).toHaveLength(3);
    expect(actions.dividends).toHaveLength(2);
  });

  test("a repeated page token throws CorporateActionsError", async () => {
    const { call } = pagedCall({ "": page("p2"), p2: page("p2") });
    await expect(fetchCorporateActions(AAPL_ID, KEY, call)).rejects.toThrow(
      CorporateActionsError
    );
  });
});

describe("fetchCorporateActions: request and fields", () => {
  test("security_ids[0] is the hyphenated UUID; no date bounds", async () => {
    const { call, requests } = pagedCall({ "": page("") });
    await fetchCorporateActions(AAPL_ID, KEY, call);
    const ids = requests[0].getSecurityIdsList();
    expect(ids).toHaveLength(1);
    expect(UUID.fromUUIDProto(ids[0])?.toString()).toBe(AAPL_ID);
    expect(requests[0].hasExDateFrom()).toBe(false);
    expect(requests[0].hasExDateTo()).toBe(false);
  });

  test("dates and amounts pass through as sent, with no timezone shift", async () => {
    const { call } = pagedCall({
      "": page("", [dividend("2020-08-07", "0.82")]),
    });
    const { dividends } = await fetchCorporateActions(AAPL_ID, KEY, call);
    expect(dividends).toEqual([
      { exDate: "2020-08-07", amount: "0.82", currency: "USD" },
    ]);
  });

  test("an unset ex_date or amount is null, never a default (guardrail 4)", async () => {
    const { call } = pagedCall({
      "": page(
        "",
        [dividend("2024-11-08", null), dividend(null, "0.25")],
        [split(null, "1", "4")]
      ),
    });
    const { dividends, splits } = await fetchCorporateActions(
      AAPL_ID,
      KEY,
      call
    );
    expect(dividends).toEqual([
      { exDate: "2024-11-08", amount: null, currency: "USD" },
      { exDate: null, amount: "0.25", currency: "USD" },
    ]);
    expect(splits).toEqual([{ exDate: null, from: "1", to: "4" }]);
  });
});

describe("searchCorporateActions: raw client through the broker", () => {
  test("calls SecurityClient.searchCorporateActions on the broker connection", async () => {
    const BROKER = { url: "broker.sentinel:8085", credentials: { b: true } };
    mocks.getServiceConnection.mockReturnValue(BROKER);
    const response = page("");
    const searchCorporateActionsRpc = vi.fn(
      (_req: unknown, cb: (e: null, r: unknown) => void) => cb(null, response)
    );
    mocks.SecurityClient.mockImplementation(() => ({
      searchCorporateActions: searchCorporateActionsRpc,
    }));
    await expect(
      searchCorporateActions({} as QueryCorporateActionsRequestProto, "the-key")
    ).resolves.toBe(response);
    expect(mocks.getServiceConnection).toHaveBeenCalledWith("the-key");
    expect(mocks.SecurityClient.mock.calls[0].slice(0, 2)).toEqual([
      BROKER.url,
      BROKER.credentials,
    ]);
    expect(searchCorporateActionsRpc).toHaveBeenCalledTimes(1);
  });
});

describe("read only (guardrail 1)", () => {
  test("the reader never names CreateOrUpdateCorporateActions", () => {
    const src = fs.readFileSync(
      path.resolve("src/lib/server/corporate-actions.ts"),
      "utf-8"
    );
    expect(src).not.toContain("createOrUpdateCorporateActions");
  });
});
