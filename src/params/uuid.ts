// US-417: /data/securities/[id=uuid] matches only a hyphenated UUID, so any
// other id is SvelteKit's 404 for the page and its __data.json alike
// (a load that throws error(404) still answers __data.json with 200).
export function match(param: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    param
  );
}
