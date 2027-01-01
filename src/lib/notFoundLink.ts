/**
 * US-526: the not-found page's way home. A signed-in visitor goes back to
 * their portfolios; a signed-out one goes to the Free data explorer. Used
 * by the root +error.svelte and the three nested Pro +error.svelte pages
 * so the label lives in one place.
 */
export function homeLinkFor(signedIn: boolean): {
  href: "/data/portfolios" | "/free";
  label: string;
} {
  return signedIn
    ? { href: "/data/portfolios", label: "Go to your portfolios" }
    : { href: "/free", label: "Go to the Free data explorer" };
}
