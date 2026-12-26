// TEMPORARY US-488 probe, not committed: old (23:59:59Z) vs new (end of day
// New York) SOMA Position.Search as-ofs, read-only through the broker.
import { test } from "vitest";
import { writeFileSync } from "node:fs";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { searchPositions } from "$lib/positions";
import { somaRequestOf, somaSearches } from "$lib/server/requests/soma";
import { somaPnlDates, somaPnlRequest } from "$lib/server/requests/somaPnl";

const KEY = process.env.FT_HOMEPAGE_API_KEY as string;
const WEEK = "2026-12-23";

function rows(positions: any[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const p of positions) {
    const o = p.proto.toObject();
    const key = JSON.stringify(o.fieldsList);
    out.set(key + "#" + out.size, JSON.stringify(o.measuresList));
  }
  return out;
}

async function compare(label: string, build: () => any, date: string, lines: string[]) {
  const req = build();
  const proto = req.toProto();
  const newer = await searchPositions(proto, KEY);
  const oldProto = build().toProto();
  oldProto.setAsOf(ZonedDateTime.from(new Date(`${date}T23:59:59Z`)).toProto());
  const older = await searchPositions(oldProto, KEY);
  const a = [...rows(older).entries()].map(([k, v]) => k.replace(/#\d+$/, "") + "=" + v).sort();
  const b = [...rows(newer).entries()].map(([k, v]) => k.replace(/#\d+$/, "") + "=" + v).sort();
  const onlyOld = a.filter((x) => !b.includes(x));
  const onlyNew = b.filter((x) => !a.includes(x));
  lines.push(`${label} ${date}: old ${older.length} rows, new ${newer.length} rows, differing ${onlyOld.length}/${onlyNew.length}`);
  for (const x of onlyOld.slice(0, 20)) lines.push(`  old: ${x}`);
  for (const x of onlyNew.slice(0, 20)) lines.push(`  new: ${x}`);
}

test("probe", async () => {
  const lines: string[] = [];
  const s = somaSearches(WEEK, WEEK);
  for (const name of ["holdings", "priorWeek", "history", "mix"] as const) {
    await compare(`soma ${name}`, () => somaRequestOf(s[name]), s[name].asOf, lines);
    writeFileSync("/tmp/us488/soma-probe.txt", lines.join("\n") + "\n");
  }
  for (const d of somaPnlDates(WEEK)) {
    await compare("soma-pnl", () => somaPnlRequest(d), d, lines);
    writeFileSync("/tmp/us488/soma-probe.txt", lines.join("\n") + "\n");
  }
}, 1_800_000);
