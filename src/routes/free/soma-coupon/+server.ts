import { redirect } from "@sveltejs/kit";

// US-507: /free/soma-coupon moved to /free/treasury-book-yield: the page
// shows the Fed's book yield, not a coupon. A permanent redirect, so
// bookmarks and links keep working, keeping ?asOf=. GET also answers HEAD.
export function GET({ url }: { url: URL }): never {
  throw redirect(301, `/free/treasury-book-yield${url.search}`);
}
