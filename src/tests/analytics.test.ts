/**
 * US-531: the one client analytics helper. `track` never throws and does
 * nothing without `gtag`; `consumeAuthEvent` deletes the cookie before
 * sending, once; `googleFailureSentence` returns only the three design
 * sentences.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  AUTH_EVENT_COOKIE,
  consumeAuthEvent,
  googleFailureSentence,
  track,
} from "$lib/analytics";

const gtagCalls: unknown[][] = [];

/** Intercepts `document.cookie` writes while keeping jsdom's jar. */
function interceptCookieWrites() {
  const writes: string[] = [];
  const proto = Object.getOwnPropertyDescriptor(
    Document.prototype,
    "cookie"
  ) as PropertyDescriptor;
  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: proto.get!.bind(document),
    set: (value: string) => {
      writes.push(value);
      proto.set!.call(document, value);
    },
  });
  return writes;
}

beforeEach(() => {
  gtagCalls.length = 0;
  (window as any).gtag = (...args: unknown[]) => {
    gtagCalls.push(args);
  };
  document.cookie = `${AUTH_EVENT_COOKIE}=; Max-Age=0; path=/`;
});

afterEach(() => {
  delete (window as any).gtag;
  // Remove the instance override, if a test installed one.
  if (Object.hasOwn(document, "cookie")) {
    delete (document as any).cookie;
  }
  document.cookie = `${AUTH_EVENT_COOKIE}=; Max-Age=0; path=/`;
});

describe("track", () => {
  test("sends the event through window.gtag", () => {
    track("login_start", { method: "google", transport_type: "beacon" });
    expect(gtagCalls).toEqual([
      ["event", "login_start", { method: "google", transport_type: "beacon" }],
    ]);
  });

  test("does nothing when gtag is missing (Analytics blocked)", () => {
    delete (window as any).gtag;
    expect(() => track("login_start", { method: "password" })).not.toThrow();
    expect(gtagCalls).toEqual([]);
  });

  test("never throws when gtag itself throws", () => {
    (window as any).gtag = () => {
      throw new Error("blocked");
    };
    expect(() => track("login", { method: "google" })).not.toThrow();
  });
});

describe("consumeAuthEvent", () => {
  test("login.password sends one login and deletes the cookie", () => {
    document.cookie = `${AUTH_EVENT_COOKIE}=login.password`;
    consumeAuthEvent();
    expect(gtagCalls).toEqual([["event", "login", { method: "password" }]]);
    expect(document.cookie).not.toContain(AUTH_EVENT_COOKIE);
    // A reload sends nothing: the cookie is gone.
    consumeAuthEvent();
    expect(gtagCalls).toHaveLength(1);
  });

  test("sign_up.google sends sign_up then login with the same method", () => {
    document.cookie = `${AUTH_EVENT_COOKIE}=sign_up.google`;
    consumeAuthEvent();
    expect(gtagCalls).toEqual([
      ["event", "sign_up", { method: "google" }],
      ["event", "login", { method: "google" }],
    ]);
  });

  test("an unknown value is deleted and sends nothing", () => {
    document.cookie = `${AUTH_EVENT_COOKIE}=login.evil`;
    consumeAuthEvent();
    expect(gtagCalls).toEqual([]);
    expect(document.cookie).not.toContain(AUTH_EVENT_COOKIE);
  });

  test("a hostile value is deleted without throwing", () => {
    document.cookie = `${AUTH_EVENT_COOKIE}=%`;
    expect(() => consumeAuthEvent()).not.toThrow();
    expect(gtagCalls).toEqual([]);
    expect(document.cookie).not.toContain(AUTH_EVENT_COOKIE);
  });

  test("no cookie sends nothing", () => {
    consumeAuthEvent();
    expect(gtagCalls).toEqual([]);
  });

  test("deletes with path=/ so the server-set cookie is really gone", () => {
    const writes = interceptCookieWrites();
    document.cookie = `${AUTH_EVENT_COOKIE}=login.google`;
    writes.length = 0;
    consumeAuthEvent();
    expect(writes).toEqual([`${AUTH_EVENT_COOKIE}=; Max-Age=0; path=/`]);
  });
});

describe("googleFailureSentence", () => {
  test.each([
    [
      "cancelled",
      "Google sign-in was cancelled. You can try again, or log in with your email and password.",
    ],
    ["expired", "That sign-in took too long and expired. Please try again."],
    [
      "google_error",
      "Google couldn't sign you in just now. Please try again in a moment.",
    ],
  ])("%s returns the design sentence word for word", (reason, sentence) => {
    expect(googleFailureSentence(reason)).toBe(sentence);
  });

  test.each([[null], [""], ["evil"], ["<script>x"], ["https://evil"]])(
    "%s returns null",
    (reason) => {
      expect(googleFailureSentence(reason)).toBeNull();
    }
  );
});
