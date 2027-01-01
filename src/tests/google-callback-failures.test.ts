/**
 * US-531: the Google callback never returns bare error text. Every failure
 * is a 302 to /login?error=<reason> with an empty body and both
 * google_oauth_* cookies deleted; success sets ft_auth_event and keeps the
 * /data/portfolios landing.
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const oauth = vi.hoisted(() => ({
  google: { validateAuthorizationCode: vi.fn() },
}));
const users = vi.hoisted(() => ({
  createUser: vi.fn(),
  getUserFromGoogleId: vi.fn(),
}));
const sessions = vi.hoisted(() => ({
  createSession: vi.fn(),
  generateSessionToken: vi.fn(),
  setSessionTokenCookie: vi.fn(),
}));
const grpc = vi.hoisted(() => ({
  brokerProvisionApiKey: vi.fn(),
  setApiKeyCookie: vi.fn(),
  setUserInfoCookies: vi.fn(),
}));
const arctic = vi.hoisted(() => ({ decodeIdToken: vi.fn() }));

vi.mock("$lib/server/oauth", () => oauth);
vi.mock("$lib/server/user", () => users);
vi.mock("$lib/server/session", () => sessions);
vi.mock("$lib/grpc-auth", () => grpc);
vi.mock("arctic", () => arctic);

import { GET } from "../routes/login/google/callback/+server";

const STATE = "oauth-state-value";
const VERIFIER = "oauth-code-verifier";

function callbackEvent(
  params: Record<string, string> = {},
  cookies: Record<string, string> = {
    google_oauth_state: STATE,
    google_code_verifier: VERIFIER,
  }
) {
  const url = new URL("https://www.fintekkers.org/login/google/callback");
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  return {
    url,
    cookies: {
      get: (name: string) => cookies[name],
      set: vi.fn(),
      delete: vi.fn(),
    },
  } as any;
}

/** Every failure: the redirect, an empty body, both OAuth cookies deleted. */
async function expectFailure(res: Response, event: any, reason: string) {
  expect(res.status).toBe(302);
  expect(res.headers.get("Location")).toBe(`/login?error=${reason}`);
  expect(await res.text()).toBe("");
  const deleted = event.cookies.delete.mock.calls.map(
    (call: unknown[]) => call[0]
  );
  expect(deleted).toContain("google_oauth_state");
  expect(deleted).toContain("google_code_verifier");
  expect(event.cookies.set).not.toHaveBeenCalledWith(
    "ft_auth_event",
    expect.anything(),
    expect.anything()
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  oauth.google.validateAuthorizationCode.mockResolvedValue({
    idToken: () => "fake-id-token",
  });
  arctic.decodeIdToken.mockReturnValue({
    sub: "google-1",
    name: "Ada Lovelace",
    picture: "https://example.invalid/p.png",
    email: "ada@example.com",
  });
  users.getUserFromGoogleId.mockReturnValue({ id: "user-1" });
  users.createUser.mockReturnValue({ id: "user-2" });
  sessions.generateSessionToken.mockReturnValue("session-token");
  sessions.createSession.mockReturnValue({ expiresAt: new Date() });
});

describe("callback reason table", () => {
  test("error=access_denied maps to cancelled", async () => {
    const event = callbackEvent({ error: "access_denied", state: STATE });
    await expectFailure(await GET(event), event, "cancelled");
  });

  test("any other error maps to google_error", async () => {
    const event = callbackEvent({ error: "server_error", state: STATE });
    await expectFailure(await GET(event), event, "google_error");
  });

  test("error wins even without cookies", async () => {
    const event = callbackEvent({ error: "access_denied", state: STATE }, {});
    await expectFailure(await GET(event), event, "cancelled");
  });

  test("missing state with the cookies present maps to google_error", async () => {
    const event = callbackEvent({ code: "auth-code" });
    await expectFailure(await GET(event), event, "google_error");
  });

  test("missing code maps to google_error", async () => {
    const event = callbackEvent({ state: STATE });
    await expectFailure(await GET(event), event, "google_error");
  });

  test("a state mismatch maps to expired", async () => {
    const event = callbackEvent({ code: "auth-code", state: "other-state" });
    await expectFailure(await GET(event), event, "expired");
  });

  test("missing cookies map to expired", async () => {
    const event = callbackEvent({ code: "auth-code", state: STATE }, {});
    await expectFailure(await GET(event), event, "expired");
  });

  test("only one cookie present maps to expired", async () => {
    const event = callbackEvent(
      { code: "auth-code", state: STATE },
      { google_oauth_state: STATE }
    );
    await expectFailure(await GET(event), event, "expired");
  });

  test("validateAuthorizationCode throwing maps to google_error", async () => {
    oauth.google.validateAuthorizationCode.mockRejectedValue(
      new Error("invalid_grant")
    );
    const event = callbackEvent({ code: "auth-code", state: STATE });
    await expectFailure(await GET(event), event, "google_error");
  });
});

describe("callback success", () => {
  const successEvent = () => callbackEvent({ code: "auth-code", state: STATE });

  test("a returning user lands on /data/portfolios with login.google", async () => {
    const event = successEvent();
    const res = await GET(event);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/data/portfolios");
    expect(event.cookies.set).toHaveBeenCalledWith(
      "ft_auth_event",
      "login.google",
      {
        httpOnly: false,
        maxAge: 60,
        path: "/",
        sameSite: "lax",
        secure: false,
      }
    );
  });

  test("a new user lands on /data/portfolios with sign_up.google", async () => {
    users.getUserFromGoogleId.mockReturnValue(null);
    const event = successEvent();
    const res = await GET(event);
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/data/portfolios");
    expect(event.cookies.set).toHaveBeenCalledWith(
      "ft_auth_event",
      "sign_up.google",
      expect.objectContaining({ httpOnly: false, path: "/" })
    );
  });

  test("success also deletes both OAuth cookies", async () => {
    const event = successEvent();
    await GET(event);
    const deleted = event.cookies.delete.mock.calls.map(
      (call: unknown[]) => call[0]
    );
    expect(deleted).toContain("google_oauth_state");
    expect(deleted).toContain("google_code_verifier");
  });
});
