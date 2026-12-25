import { json } from "@sveltejs/kit";
import type { RequestHandler } from "./$types";
import {
  findOptionsByOsi,
  NO_REPLY,
  openOptionPositions,
} from "$lib/server/optionEvents";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * US-473: the option event form's pickers, read through broker-service.
 * `?osi=<symbol>` finds options by OSI symbol (a write);
 * `?portfolioId=<uuid>` lists the option positions open in that portfolio
 * (buy-back, exercise, assignment, expiry). Read-only: nothing is booked
 * here. Answers `{ choices }`, or `{ error }` with a 4xx/5xx status.
 */
export const GET: RequestHandler = async ({ url, locals }) => {
  const apiKey = locals.user?.apiKey;
  if (!apiKey) {
    return json({ error: "Sign in to see options" }, { status: 401 });
  }
  const osi = url.searchParams.get("osi");
  const portfolioId = url.searchParams.get("portfolioId") ?? "";
  if (osi === null && !UUID_RE.test(portfolioId)) {
    return json({ error: "Choose a portfolio" }, { status: 400 });
  }
  try {
    const choices =
      osi !== null
        ? await findOptionsByOsi(osi, apiKey)
        : await openOptionPositions(portfolioId, apiKey);
    return json({ choices });
  } catch (e: any) {
    const noReply = e?.code === 4 || e?.code === 14;
    return json(
      { error: noReply ? NO_REPLY : String(e?.details || e?.message || e) },
      { status: 502 }
    );
  }
};
