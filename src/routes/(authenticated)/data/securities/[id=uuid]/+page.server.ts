import { error } from "@sveltejs/kit";
import { fetchSecurityDetail } from "$lib/security";
import { securityDeleteActions } from "$lib/server/securityDeleteActions";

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
    return { security: null, user: locals.user };
  }
  if (!security) throw error(404, "Security not found");
  return { security, user: locals.user };
}

export const actions = securityDeleteActions;
