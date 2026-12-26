// TEMPORARY US-488 probe, deleted before finishing. Read-only Position/Search.
import { test } from "vitest";
import { writeFileSync } from "node:fs";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { fromInstant } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";
import { searchPositions } from "$lib/positions";
import { somaPnlRequest } from "$lib/server/requests/somaPnl";

const KEY = process.env.FT_HOMEPAGE_API_KEY as string;
const DATES = (process.env.PROBE_DATES ?? "2022-12-31").split(",");
test("zone probe", async () => {
  const lines: string[] = [];
  for (const D of DATES) {
  const next = new Date(Date.parse(D) + 86400000).toISOString().slice(0, 10);
  const variants: [string, any][] = [
    ["old 23:59:59Z UTC", ZonedDateTime.from(new Date(`${D}T23:59:59Z`)).toProto()],
    ["new NY eod", somaPnlRequest(D).toProto().getAsOf()],
    //["same instant, UTC label", fromInstant(new Date(`${next}T04:59:59.999Z`), "UTC")],
    //["NY 18:59 (23:59Z) NY label", fromInstant(new Date(`${D}T23:59:59Z`), "America/New_York")],
    //["NY 19:30 (00:30Z next) NY label", fromInstant(new Date(`${next}T00:30:00Z`), "America/New_York")],
  ];
  for (const [label, asOf] of variants) {
    const p = somaPnlRequest(D).toProto();
    p.setAsOf(asOf);
    const rows = await searchPositions(p, KEY);
    for (const r of rows) {
      const o = (r as any).proto.toObject();
      const f = o.fieldsList.map((x: any) => Buffer.from(x.fieldValuePacked?.value ?? "", "base64").toString().slice(2)).join(",");
      lines.push(`${label} | ${f} | measures ${o.measuresList.map((m: any) => m.measure).join(",")}`);
    }
    writeFileSync(`/tmp/us488/zone-probe-late.txt`, lines.join("\n") + "\n");
  }
  }
}, 1_800_000);
