import { loadSomaCouponPage } from "$lib/server/free-soma-coupon";
import type { SomaCouponPageData } from "$lib/free/soma";

// US-507: the SOMA book yield for /free/treasury-book-yield, for the H.4.1 week
// of ?asOf= (the Business date picker). A server-held key, read at call
// time (never $env/static/private, which bakes it into the build), as
// /free/soma does, so logged-out visitors see it. No `locals`: it never
// uses a visitor's key. An unset key or a failed search makes the card
// unavailable; nothing falls back to a mock. The search is cached for
// the week and streamed (data.streamed.bookYield).
export function load({ url }: { url: URL }): SomaCouponPageData {
  return loadSomaCouponPage(
    process.env.FT_HOMEPAGE_API_KEY?.trim(),
    url.searchParams.get("asOf"),
    new Date()
  );
}

export const trailingSlash = "never";
