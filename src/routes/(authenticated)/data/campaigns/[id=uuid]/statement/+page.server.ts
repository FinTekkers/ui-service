import { error } from "@sveltejs/kit";
import { loadCampaignStatement } from "$lib/server/campaign-statement";

// US-428: /data/campaigns/<portfolio uuid>/statement?strategy=…&tradeName=…
// The [id=uuid] matcher (src/params/uuid.ts) 404s any other id, page and
// __data.json alike. A broker error still renders the page, with a banner.
/** @type {import('./$types').PageServerLoad} */
export async function load({ params, url, locals }) {
  const strategy = url.searchParams.get("strategy")?.trim() ?? "";
  const tradeName = url.searchParams.get("tradeName")?.trim() ?? "";
  if (!strategy || !tradeName) {
    throw error(400, "strategy and tradeName are required");
  }
  const campaign = { portfolioId: params.id, strategy, tradeName };
  const statement = await loadCampaignStatement(campaign, locals.user?.apiKey);
  return {
    campaign,
    asOf: new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC",
    ...statement,
    user: locals.user,
  };
}
