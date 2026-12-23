import { redirect } from "@sveltejs/kit";
import {
  loadFreeAntVsBigTech,
  type AntVsBigTechPage,
} from "$lib/server/free-ant-vs-big-tech";
import { customRangeId } from "$lib/free/antVsBigTech";

// US-458: ANT's, the ten big tech companies' and SPY's daily moves over
// ?range= (1 week by default). A server-held key, read at call time (never
// $env/static/private, which bakes it into the build), as
// /free/tech-vs-sp500 does, so logged-out visitors see it. No `locals`: it
// never uses a visitor's key. An unset key or a failed read makes the page
// unavailable; nothing falls back to a mock.
// The custom timeframe form sends ?n=45&unit=d, without JavaScript too: it
// is redirected to ?range=45d, so a link always carries one `range`.
export async function load({ url }: { url: URL }): Promise<AntVsBigTechPage> {
  const n = url.searchParams.get("n");
  if (n !== null) {
    const id = customRangeId(n, url.searchParams.get("unit"));
    throw redirect(303, `${url.pathname}?range=${id}`);
  }
  return loadFreeAntVsBigTech(
    process.env.FT_HOMEPAGE_API_KEY?.trim(),
    url.searchParams.get("range")
  );
}
