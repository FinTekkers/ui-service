import { loadSomaPnlPage } from "$lib/server/free-soma-pnl";

// US-444: the SOMA Treasury portfolio's profit and loss for /free/soma-pnl,
// from 17 ledger position searches (31 December 2010 to 2025 and the latest
// week). A server-held key, read at call time (never $env/static/private,
// which bakes it into the build), as /free/soma does, so logged-out
// visitors see them. No `locals`: it never uses a visitor's key. An unset
// key or a failed search makes those dates unavailable; nothing falls back
// to a mock. The searches are cached for the week and streamed
// (data.streamed.pnl): a cold load takes the ledger about 90 s.
export function load() {
  return loadSomaPnlPage(process.env.FT_HOMEPAGE_API_KEY?.trim(), new Date());
}
