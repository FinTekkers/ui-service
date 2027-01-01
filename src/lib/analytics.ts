/**
 * US-531: Google Analytics sign-in events. Every auth event goes through
 * `track`, which calls `window.gtag` only if it exists. `src/app.html`
 * defines `gtag` on the production host only, so off that host — or with
 * Analytics blocked — this module does nothing and sign-in works the same.
 *
 * The `params` type allows only fixed keys and fixed values, so no name,
 * email, token, code or state can ever reach an event.
 */

export type AuthMethod = "google" | "password";
export type LoginFailReason =
  | "cancelled"
  | "expired"
  | "google_error"
  | "wrong_details";
export type AuthEventName =
  | "login_start"
  | "login"
  | "sign_up"
  | "login_failed";

export interface TrackParams {
  method: AuthMethod;
  reason?: LoginFailReason;
  transport_type?: "beacon";
}

/**
 * Short-lived cookie the server sets on a successful sign-in. The first
 * page reads it, deletes it and sends the event once. Defined here so the
 * server writer (`$lib/server/authEvent`) and the client reader share one
 * name and one value list. This module has no browser-only imports, so a
 * server import is safe.
 */
export const AUTH_EVENT_COOKIE = "ft_auth_event";

/** The only values the cookie may hold: `<kind>.<method>`. No user data. */
export const AUTH_EVENT_VALUES = [
  "login.google",
  "login.password",
  "sign_up.google",
  "sign_up.password",
] as const;

export type AuthEventValue = (typeof AUTH_EVENT_VALUES)[number];

declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
  }
}

/** Sends one event. Never throws: Analytics must never break sign-in. */
export function track(name: AuthEventName, params: TrackParams): void {
  try {
    if (typeof window === "undefined") return;
    if (typeof window.gtag !== "function") return;
    window.gtag("event", name, params);
  } catch {
    // Analytics blocked or failing: the sign-in goes ahead unchanged.
  }
}

/**
 * Reads `ft_auth_event`, deletes it, then sends the event. A `sign_up`
 * value sends `sign_up` followed by `login`, so `login` counts everyone
 * who got in. Unknown values are deleted and send nothing. Deleting first
 * means a reload or the next page sends nothing.
 */
export function consumeAuthEvent(): void {
  if (typeof document === "undefined") return;
  const found = document.cookie
    .split("; ")
    .find((part) => part.startsWith(`${AUTH_EVENT_COOKIE}=`));
  // No decoding: the value is one of four fixed words, and anything else
  // (including hostile %-runs, which decodeURIComponent would throw on)
  // is deleted below without sending.
  const value = found ? found.slice(AUTH_EVENT_COOKIE.length + 1) : null;
  document.cookie = `${AUTH_EVENT_COOKIE}=; Max-Age=0; path=/`;
  if (value === null) return;
  if (!(AUTH_EVENT_VALUES as readonly string[]).includes(value)) return;
  const dot = value.indexOf(".");
  const method = value.slice(dot + 1) as AuthMethod;
  if (value.startsWith("sign_up.")) {
    track("sign_up", { method });
  }
  track("login", { method });
}

/**
 * Fixed sentence for a Google failure reason, word for word from the
 * US-531 design canvas. Anything else returns null: unknown values show
 * nothing, and no URL value is ever printed.
 */
export function googleFailureSentence(reason: string | null): string | null {
  switch (reason) {
    case "cancelled":
      return "Google sign-in was cancelled. You can try again, or log in with your email and password.";
    case "expired":
      return "That sign-in took too long and expired. Please try again.";
    case "google_error":
      return "Google couldn't sign you in just now. Please try again in a moment.";
    default:
      return null;
  }
}
