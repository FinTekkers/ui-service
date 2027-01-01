/**
 * US-531: server side of the sign-in success handoff. Sets the short-lived
 * `ft_auth_event` cookie the first page consumes (see `$lib/analytics`),
 * and builds the redirect for failed Google sign-ins. The cookie value is
 * always one of four fixed word pairs — never user data.
 */
import { AUTH_EVENT_COOKIE, type AuthMethod } from "$lib/analytics";
import type { Cookies } from "@sveltejs/kit";

export type AuthEventKind = "login" | "sign_up";
export type GoogleFailReason = "cancelled" | "expired" | "google_error";

/** Sets `ft_auth_event=<kind>.<method>` for 60 seconds. Not httpOnly: the client must read it. */
export function setAuthEvent(
  cookies: Cookies,
  kind: AuthEventKind,
  method: AuthMethod
): void {
  cookies.set(AUTH_EVENT_COOKIE, `${kind}.${method}`, {
    httpOnly: false,
    maxAge: 60,
    path: "/",
    sameSite: "lax",
    secure: import.meta.env.PROD,
  });
}

/** A failed Google sign-in lands on /login with a fixed reason. */
export function googleFailureRedirect(reason: GoogleFailReason): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/login?error=${reason}`,
    },
  });
}
