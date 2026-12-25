import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import { allowedKinds, BOOK_KINDS, type BookKind } from "$lib/optionExpiry";
import {
  businessDateOf,
  fetchExpiredOptions,
  reviewExpiredOption,
} from "$lib/server/expiredOptions";
import { NO_REPLY } from "$lib/server/optionEvents";

/**
 * US-474: the review row's preview. GET
 * `?portfolioId=&securityId=&kind=&businessDate=` reads the listed row
 * again and answers `{ rows }`, what US-473's builder makes for it, or
 * `{ error }` with a 4xx/5xx status. Read-only: it never sends a
 * transaction to be validated or booked.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
  const apiKey = locals.user?.apiKey;
  if (!apiKey) {
    return json({ error: "Sign in to review option events" }, { status: 401 });
  }
  const params = url.searchParams;
  const kind = params.get("kind") ?? "";
  const businessDate = businessDateOf(params.get("businessDate") ?? "");
  if (!(BOOK_KINDS as readonly string[]).includes(kind) || !businessDate) {
    return json(
      { error: "Choose exercise, assignment or expiry" },
      { status: 400 }
    );
  }
  const positionKey = `${params.get("portfolioId") ?? ""}:${
    params.get("securityId") ?? ""
  }`;
  try {
    const { rows } = await fetchExpiredOptions(businessDate, apiKey);
    const row = rows.find((r) => r.positionKey === positionKey);
    if (!row) {
      return json(
        { error: "This position is no longer awaiting exercise." },
        { status: 409 }
      );
    }
    if (!allowedKinds(row.side).includes(kind as BookKind)) {
      return json(
        { error: "That event does not fit this side" },
        { status: 400 }
      );
    }
    return json({
      rows: await reviewExpiredOption(row, kind as BookKind, apiKey),
    });
  } catch (e: any) {
    const noReply = e?.code === 4 || e?.code === 14;
    return json(
      { error: noReply ? NO_REPLY : String(e?.details || e?.message || e) },
      { status: 502 }
    );
  }
};
