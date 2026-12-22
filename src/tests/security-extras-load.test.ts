/**
 * US-418: every load that renders one security's detail returns its extra
 * sections. Users reach AAPL by ticker search (?identifier=…), not by
 * /data/securities/<uuid>, so the list load must add them too when the
 * search finds exactly one security.
 *
 * @vitest-environment node
 */
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  matches: [] as unknown[],
  extrasCalls: [] as unknown[][],
}));

vi.mock("$lib/security", async (importOriginal) => {
  const actual = await importOriginal<typeof import("$lib/security")>();
  return {
    ...actual,
    FetchSecurity: async () => mocks.matches,
    // US-419: the detail load reads the display row and its proto at once.
    fetchSecurityVersion: async () => ({
      security: mocks.matches[0],
      proto: {},
    }),
  };
});
vi.mock("$lib/server/cashflow-schedule", () => ({
  cashflowScheduleFor: async () => ({ state: "not-applicable" }),
}));
vi.mock("$lib/security-delete", () => ({ deleteSecurity: vi.fn() }));
vi.mock("$lib/server/security-extras", () => ({
  securityExtras: async (...args: unknown[]) => {
    mocks.extrasCalls.push(args);
    return { priceHistory: { status: "unavailable" } };
  },
}));

import { load as listLoad } from "../routes/(authenticated)/data/securities/+page.server";
import { load as detailLoad } from "../routes/(authenticated)/data/securities/[id=uuid]/+page.server";

const user = { id: "u", name: "User", email: "", apiKey: "key" };
const AAPL = {
  uuidStr: "41800000-0000-4000-8000-000000000418",
  productType: "COMMON_STOCK",
  identifier: "AAPL",
};
const EXTRAS = { priceHistory: { status: "unavailable" } };

const listEvent = (query: string) =>
  ({
    locals: { user },
    request: { url: `http://localhost/data/securities?${query}` },
  } as any); // eslint-disable-line @typescript-eslint/no-explicit-any

describe("US-418: extras on every single-security load", () => {
  test("a ticker search with one match returns its extras", async () => {
    mocks.matches = [AAPL];
    mocks.extrasCalls = [];
    const data = await listLoad(
      listEvent("identifier=AAPL&identifierType=EXCH_TICKER&issuerName=")
    );
    expect(data.extras).toEqual(EXTRAS);
    expect(mocks.extrasCalls).toEqual([[AAPL, "key"]]);
  });

  test("a search with several matches renders the grid: no extras read", async () => {
    mocks.matches = [AAPL, { ...AAPL, identifier: "AAPL.L" }];
    mocks.extrasCalls = [];
    const data = await listLoad(listEvent("issuerName=Apple"));
    expect(data.extras).toEqual({});
    expect(mocks.extrasCalls).toHaveLength(0);
  });

  test("/data/securities/<uuid> returns its extras", async () => {
    mocks.matches = [AAPL];
    mocks.extrasCalls = [];
    const data = await detailLoad({
      params: { id: AAPL.uuidStr },
      locals: { user },
    } as any); // eslint-disable-line @typescript-eslint/no-explicit-any
    expect(data.extras).toEqual(EXTRAS);
    expect(mocks.extrasCalls).toEqual([[AAPL, "key"]]);
  });
});
