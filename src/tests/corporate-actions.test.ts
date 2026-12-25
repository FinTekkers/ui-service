/**
 * US-418: the SearchCorporateActions reader ($lib/server/corporate-actions).
 * It follows every page (guardrail 3), sends the hyphenated security UUID,
 * maps an unset date or amount to null, never a default (guardrail 4), and
 * never calls CreateOrUpdateCorporateActions (guardrail 1).
 *
 * US-453: each dividend's stored tax split (LM-676) is read as sent, and
 * the Dividends table shows it: "not known yet" for an empty split, never 0
 * or $0.00 (metric 3), and per share times the shares held today for a
 * split (metric 4).
 */
import fs from "fs";
import path from "path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/svelte";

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
import {
  DividendProto,
  DividendTaxSplitProto,
  DividendTaxSplitStatusProto,
  DividendTaxTypeProto,
} from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/dividend_pb.js";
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
import { splitAmount, type Dividend } from "$lib/securityExtras";
import CorporateActionsSection from "../components/widgets/CorporateActionsSection.svelte";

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
      {
        uuid: null,
        exDate: "2020-08-07",
        amount: "0.82",
        currency: "USD",
        taxSplits: [],
      },
    ]);
  });

  test("a dividend's uuid is read hyphenated, the id a deposit's dividend_id names (US-477)", async () => {
    const DIVIDEND_ID = "47700000-0000-4000-8000-0000000002a1";
    const { call } = pagedCall({
      "": page("", [
        dividend("2026-12-19", "1.9").setUuid(
          new UUID(UUID.fromString(DIVIDEND_ID)).toUUIDProto()
        ),
      ]),
    });
    const { dividends } = await fetchCorporateActions(AAPL_ID, KEY, call);
    expect(dividends.map((d) => d.uuid)).toEqual([DIVIDEND_ID]);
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
      {
        uuid: null,
        exDate: "2024-11-08",
        amount: null,
        currency: "USD",
        taxSplits: [],
      },
      {
        uuid: null,
        exDate: null,
        amount: "0.25",
        currency: "USD",
        taxSplits: [],
      },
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

describe("fetchCorporateActions: tax splits (US-453)", () => {
  test("each stored split is read with its type, per-share amount and status", async () => {
    const d = dividend("2026-12-01", "0.40906");
    d.setTaxSplitsList([
      new DividendTaxSplitProto()
        .setTaxType(DividendTaxTypeProto.QUALIFIED)
        .setAmountPerShare(toDecimalProto("0.066227"))
        .setStatus(DividendTaxSplitStatusProto.FINAL),
      new DividendTaxSplitProto()
        .setTaxType(DividendTaxTypeProto.ORDINARY)
        .setAmountPerShare(toDecimalProto("0.342833"))
        .setStatus(DividendTaxSplitStatusProto.ESTIMATED),
      new DividendTaxSplitProto().setTaxType(
        DividendTaxTypeProto.RETURN_OF_CAPITAL
      ),
    ]);
    const { call } = pagedCall({ "": page("", [d]) });
    const { dividends, sharesHeld } = await fetchCorporateActions(
      AAPL_ID,
      KEY,
      call
    );
    expect(dividends[0].taxSplits).toEqual([
      { taxType: "QUALIFIED", perShare: "0.066227", status: "FINAL" },
      { taxType: "ORDINARY", perShare: "0.342833", status: "ESTIMATED" },
      { taxType: "RETURN_OF_CAPITAL", perShare: null, status: null },
    ]);
    // The reader never reads holdings: securityExtras fills sharesHeld.
    expect(sharesHeld).toBeNull();
  });
});

describe("splitAmount: per share times shares, to cents (display only)", () => {
  test.each([
    ["0.066227", "1000", "66.23"],
    ["0.342833", "1000", "342.83"],
    ["0.40906", "1000", "409.06"],
    ["0", "1000", "0.00"],
    ["0.005", "1", "0.01"],
    ["0.004999999", "1", "0.00"],
    ["-0.066227", "1000", "-66.23"],
    ["0.0662271234", "1000.5", "66.26"],
    ["1.5", "3", "4.50"],
  ])("%s on %s shares is %s", (perShare, shares, expected) => {
    expect(splitAmount(perShare, shares)).toBe(expected);
  });

  test("a value that is not a plain decimal is null, never a guess", () => {
    expect(splitAmount("", "1000")).toBeNull();
    expect(splitAmount("0.06", "1e3")).toBeNull();
  });
});

describe("CorporateActionsSection: tax split columns (US-453)", () => {
  afterEach(() => cleanup());

  const JEPI_DEC: Dividend = {
    uuid: null,
    exDate: "2026-12-01",
    amount: "0.40906",
    currency: "USD",
    taxSplits: [
      { taxType: "QUALIFIED", perShare: "0.066227", status: "FINAL" },
      { taxType: "ORDINARY", perShare: "0.342833", status: "FINAL" },
    ],
  };
  const JEPI_OCT: Dividend = {
    uuid: null,
    exDate: "2026-10-01",
    amount: "0.388",
    currency: "USD",
    taxSplits: [],
  };

  function renderDividends(dividends: Dividend[], sharesHeld: string | null) {
    render(CorporateActionsSection, {
      props: {
        section: { status: "ok", data: { dividends, splits: [], sharesHeld } },
      },
    });
    const table = screen.getByRole("table", { name: "Dividends" });
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((th) => (th.textContent ?? "").trim());
    return within(table)
      .getAllByRole("row")
      .slice(1)
      .map((tr) => {
        const cells = Array.from(tr.querySelectorAll("td")).map((td) =>
          (td.textContent ?? "").trim()
        );
        return Object.fromEntries(headers.map((h, i) => [h, cells[i]]));
      });
  }

  test("a record with no tax split shows not known yet, never 0 or $0.00 (metric 3)", () => {
    const [row] = renderDividends([JEPI_OCT], "1000");
    expect(row.Qualified).toBe("not known yet");
    expect(row.Ordinary).toBe("not known yet");
    for (const cell of [row.Qualified, row.Ordinary]) {
      expect(cell).not.toMatch(/\$|^0/);
    }
  });

  test("0.066227 and 0.342833 on 1,000 shares show $66.23 and $342.83 (metric 4)", () => {
    const rows = renderDividends([JEPI_DEC, JEPI_OCT], "1000");
    expect(rows[0].Qualified).toBe("$66.23");
    expect(rows[0].Ordinary).toBe("$342.83");
    expect(
      screen.getByText("Tax split on 1,000 shares held today")
    ).toBeTruthy();
  });

  test("with no shares held, the split shows per share with no dollar sign", () => {
    const [row] = renderDividends([JEPI_DEC], null);
    expect(row.Qualified).toBe("0.066227/sh");
    expect(row.Ordinary).toBe("0.342833/sh");
    expect(screen.getByText("Tax split per share")).toBeTruthy();
    cleanup();
    const [zero] = renderDividends([JEPI_DEC], "0.0000");
    expect(zero.Qualified).toBe("0.066227/sh");
  });

  test("an estimated split says est.; Other shows only when a record has one", () => {
    const rows = renderDividends(
      [
        {
          ...JEPI_DEC,
          taxSplits: [
            { taxType: "QUALIFIED", perShare: "0.066227", status: "ESTIMATED" },
          ],
        },
      ],
      "1000"
    );
    expect(rows[0].Qualified).toBe("$66.23 est.");
    // A split with no ordinary part: that cell is missing, not 0.
    expect(rows[0].Ordinary).toBe("—");
    expect(rows[0]).not.toHaveProperty("Other");
    cleanup();
    const [other] = renderDividends(
      [
        {
          ...JEPI_DEC,
          taxSplits: [
            {
              taxType: "RETURN_OF_CAPITAL",
              perShare: "0.01",
              status: "FINAL",
            },
          ],
        },
      ],
      "1000"
    );
    expect(other.Other).toBe("Return of capital $10.00");
  });
});
