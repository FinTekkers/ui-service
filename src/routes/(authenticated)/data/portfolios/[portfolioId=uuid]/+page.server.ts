import { error, fail } from "@sveltejs/kit";
import { saveElections } from "$lib/portfolioElections";
import {
  ELECTION_KEYS,
  isValidElection,
  type ElectionValues,
} from "$lib/electionValues";
import { loadPortfolioDetail } from "$lib/server/portfolio-detail";

// US-475: one portfolio's page. The [portfolioId=uuid] matcher
// (src/params/uuid.ts) already 404s any id that isn't a UUID. An id the
// caller's key cannot read is "Portfolio not found", the same as an unknown
// one; a failed portfolio lookup is a 502. Each section below it fails on
// its own (see loadPortfolioDetail).
/** @type {import('./$types').PageServerLoad} */
export async function load({ params, locals }) {
  let detail;
  try {
    detail = await loadPortfolioDetail(params.portfolioId, locals.user?.apiKey);
  } catch (e: any) {
    console.error(
      `Error fetching portfolio ${params.portfolioId}:`,
      e?.details ?? e?.message ?? e
    );
    throw error(502, "Portfolio could not be loaded");
  }
  if (!detail) throw error(404, "Portfolio not found");
  return { ...detail, user: locals.user };
}

export const actions = {
  // US-242: posts only after the user confirms. The form carries the as_of
  // the panel loaded and only the changed elections. US-475: it saves only
  // the portfolio in the URL.
  saveElections: async ({ request, locals, params }) => {
    if (!locals.user) {
      return fail(401, { elections: { ok: false, error: "Sign in to save." } });
    }
    const formData = await request.formData();
    const portfolioId = String(formData.get("portfolioId") ?? "").trim();
    const baseAsOf = String(formData.get("baseAsOf") ?? "");
    const wanted: Partial<ElectionValues> = {};
    for (const key of ELECTION_KEYS) {
      const raw = formData.get(key);
      if (raw === null) continue;
      const value = Number(raw);
      if (
        raw === "" ||
        !Number.isInteger(value) ||
        !isValidElection(key, value)
      ) {
        return fail(400, {
          elections: { ok: false, error: `Unknown value for ${key}: ${raw}` },
        });
      }
      wanted[key] = value;
    }
    if (!portfolioId) {
      return fail(400, {
        elections: { ok: false, error: "Missing portfolio." },
      });
    }
    if (portfolioId.toLowerCase() !== params.portfolioId.toLowerCase()) {
      return fail(400, {
        elections: { ok: false, error: "Wrong portfolio for this page." },
      });
    }
    if (Object.keys(wanted).length === 0) {
      return fail(400, {
        elections: { ok: false, error: "No changes to save." },
      });
    }

    const result = await saveElections(
      portfolioId,
      wanted,
      baseAsOf,
      locals.user.apiKey
    );
    if (result.ok) {
      return {
        elections: { ok: true, asOf: result.asOf, changes: result.changes },
      };
    }
    const status = { invalid: 400, not_found: 404, stale: 409, broker: 502 }[
      result.reason
    ];
    return fail(status, { elections: { ok: false, error: result.error } });
  },
};
