/**
 * US-446 metric 2: the Google callback sends FINTEKKERS_SIGNUP_CODE to
 * broker's ProvisionApiKey. With it unset or blank the callback fails closed:
 * no ProvisionApiKey call and no API key cookie. There is no default code.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const auth = vi.hoisted(() => ({
  brokerProvisionApiKey: vi.fn(),
  setApiKeyCookie: vi.fn(),
  setUserInfoCookies: vi.fn(),
}));

vi.mock("$lib/grpc-auth", () => auth);
vi.mock("$lib/server/oauth", () => ({
  google: {
    validateAuthorizationCode: vi.fn(async () => ({
      idToken: () => "id-token",
    })),
  },
}));
vi.mock("arctic", () => ({
  decodeIdToken: () => ({
    sub: "google-1",
    name: "Ada Lovelace",
    picture: "https://example.invalid/ada.png",
    email: "ada@example.com",
  }),
}));
vi.mock("$lib/server/user", () => ({
  getUserFromGoogleId: () => ({ id: 1 }),
  createUser: vi.fn(),
}));
vi.mock("$lib/server/session", () => ({
  generateSessionToken: () => "session-token",
  createSession: () => ({ expiresAt: new Date(Date.now() + 60_000) }),
  setSessionTokenCookie: vi.fn(),
}));

import { GET } from "../routes/login/google/callback/+server";

const event = () => {
  const url = new URL(
    "https://www.fintekkers.org/login/google/callback?code=c&state=s"
  );
  const cookies: Record<string, string> = {
    google_oauth_state: "s",
    google_code_verifier: "v",
  };
  return {
    url,
    cookies: {
      get: (name: string) => cookies[name],
      set: vi.fn(),
      delete: vi.fn(),
    },
  } as any;
};

beforeEach(() => {
  auth.brokerProvisionApiKey.mockReset();
  auth.setApiKeyCookie.mockReset();
  auth.brokerProvisionApiKey.mockResolvedValue({
    success: true,
    apiKey: "key-123",
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("Google callback sign-up code", () => {
  test("sends the FINTEKKERS_SIGNUP_CODE value and sets the key cookie", async () => {
    vi.stubEnv("FINTEKKERS_SIGNUP_CODE", " fake-env-signup-code ");
    const res = await GET(event());
    expect(res.status).toBe(302);
    expect(auth.brokerProvisionApiKey).toHaveBeenCalledWith(
      "ada@example.com",
      "Ada Lovelace",
      "fake-env-signup-code"
    );
    expect(auth.setApiKeyCookie).toHaveBeenCalledWith(
      expect.anything(),
      "key-123"
    );
  });

  test.each([
    ["unset", undefined],
    ["blank", "   "],
  ])(
    "with FINTEKKERS_SIGNUP_CODE %s, no key is provisioned",
    async (_label, value) => {
      // stubEnv first so unstubAllEnvs restores the original value.
      vi.stubEnv("FINTEKKERS_SIGNUP_CODE", value ?? "");
      if (value === undefined) delete process.env.FINTEKKERS_SIGNUP_CODE;
      const res = await GET(event());
      // Sign-in still completes; only the API key is withheld.
      expect(res.status).toBe(302);
      expect(auth.brokerProvisionApiKey).not.toHaveBeenCalled();
      expect(auth.setApiKeyCookie).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(
        "FINTEKKERS_SIGNUP_CODE is not set; no API key provisioned"
      );
    }
  );
});
