import type { LayoutServerLoad } from "./$types";

/**
 * US-526: one boolean for every route, with no outside call. The root
 * +error.svelte reads it as $page.data.signedIn to link a lost visitor
 * home; an unknown URL never runs (authenticated)/+layout.server.ts, so
 * this is the only load that runs there. Do not add more to this load.
 */
export const load: LayoutServerLoad = ({ locals }) => ({
  signedIn: Boolean(locals.user),
});
