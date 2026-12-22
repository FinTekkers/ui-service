import { error } from "@sveltejs/kit";
import { fetchSecurityDetail } from "$lib/security";
import { securityDeleteActions } from "$lib/server/securityDeleteActions";
import { securityExtras } from "$lib/server/security-extras";

// US-417: one security's page. The [id=uuid] matcher (src/params/uuid.ts)
// already 404s any id that isn't a UUID. An unknown UUID is a 404 here; a
// failed broker call renders the page's "unavailable" state, never stale or
// default fields.
/** @type {import('./$types').PageServerLoad} */
export async function load({ params, locals }) {
  let security;
  try {
    security = await fetchSecurityDetail(params.id, locals.user?.apiKey);
  } catch (e: any) {
    console.error(
      `Error fetching security ${params.id}:`,
      e?.details ?? e?.message ?? e
    );
    return { security: null, user: locals.user, extras: {} };
  }
  if (!security) throw error(404, "Security not found");
  // US-418: dividends and splits, and price history. Each section fails
  // on its own, so this never rejects.
  const extras = await securityExtras(security, locals.user?.apiKey);
  return { security, user: locals.user, extras };
}

export const actions = securityDeleteActions;
