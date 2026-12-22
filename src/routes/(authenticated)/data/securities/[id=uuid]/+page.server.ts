import { error } from "@sveltejs/kit";
import { fetchSecurityVersion } from "$lib/security";
import { cashflowScheduleFor } from "$lib/server/cashflow-schedule";
import { securityDeleteActions } from "$lib/server/securityDeleteActions";
import { securityExtras } from "$lib/server/security-extras";

// US-417: one security's page. The [id=uuid] matcher (src/params/uuid.ts)
// already 404s any id that isn't a UUID. An unknown UUID is a 404 here; a
// failed broker call renders the page's "unavailable" state, never stale or
// default fields. US-419: one security search gives the display row and the
// proto its Cashflows card is valued from.
/** @type {import('./$types').PageServerLoad} */
export async function load({ params, locals }) {
  const apiKey = locals.user?.apiKey;
  let found;
  try {
    found = await fetchSecurityVersion(params.id, apiKey);
  } catch (e: any) {
    console.error(
      `Error fetching security ${params.id}:`,
      e?.details ?? e?.message ?? e
    );
    return {
      security: null,
      cashflows: undefined,
      user: locals.user,
      extras: {},
    };
  }
  if (!found) throw error(404, "Security not found");
  // US-418: dividends and splits, and price history. US-419: the Cashflows
  // card. Each section fails on its own, so neither rejects.
  const [cashflows, extras] = await Promise.all([
    cashflowScheduleFor(params.id, found.proto, apiKey),
    securityExtras(found.security, apiKey),
  ]);
  return { security: found.security, cashflows, user: locals.user, extras };
}

export const actions = securityDeleteActions;
