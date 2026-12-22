/**
 * US-417: /data/securities/<uuid>'s load. A found security is returned, an
 * unknown UUID is a 404, and a failed broker call gives the "unavailable"
 * state (security: null), never stale or default fields.
 *
 * @vitest-environment node
 */
import { describe, expect, test, vi } from "vitest";

// A plain function, not vi.fn(): Vitest 0.34's spy reports a rejection it
// passes through as a test failure even when the caller catches it.
const lookup = vi.hoisted(() => ({
  calls: [] as unknown[][],
  impl: (async () => undefined) as (...args: unknown[]) => Promise<unknown>,
}));
vi.mock("$lib/security", () => ({
  fetchSecurityVersion: (...args: unknown[]) => {
    lookup.calls.push(args);
    return lookup.impl(...args);
  },
}));
// US-419: the Cashflows card has its own tests (security-cashflows-load).
const cashflows = { state: "not-applicable" };
vi.mock("$lib/server/cashflow-schedule", () => ({
  cashflowScheduleFor: async () => cashflows,
}));
vi.mock("$lib/security-delete", () => ({ deleteSecurity: vi.fn() }));

import { load } from "../routes/(authenticated)/data/securities/[id=uuid]/+page.server";

const ID = "41700000-0000-4000-8000-000000000001";
const user = { id: "u", name: "User", email: "", apiKey: "key" };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const event = () => ({ params: { id: ID }, locals: { user } } as any);

describe("US-417: /data/securities/<uuid> load", () => {
  test("returns the security, looked up by the id and the user's key", async () => {
    const security = { identifier: "91282CJL6" };
    lookup.impl = async () => ({ security, proto: {} });
    lookup.calls = [];
    // US-418: no uuidStr here, so securityExtras makes no calls.
    await expect(load(event())).resolves.toEqual({
      security,
      cashflows,
      user,
      extras: {},
    });
    expect(lookup.calls).toEqual([[ID, "key"]]);
  });

  test("an unknown UUID is a 404", async () => {
    lookup.impl = async () => undefined;
    await expect(load(event())).rejects.toMatchObject({
      status: 404,
      body: { message: "Security not found" },
    });
  });

  test("a failed broker call is the unavailable state, not an error page", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    lookup.impl = async () => {
      throw new Error("UNAVAILABLE");
    };
    await expect(load(event())).resolves.toEqual({
      security: null,
      user,
      extras: {},
    });
  });
});
