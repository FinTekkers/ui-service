import { SecurityService } from '@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService';
import { SecurityMetricService } from '@fintekkers/ledger-models/node/wrappers/services/security-metric-service/SecurityMetricService';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { Identifier } from '@fintekkers/ledger-models/node/wrappers/models/security/identifier';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { isoDate } from '@fintekkers/ledger-models/node/wrappers/models/security/security_metric';
import { IdentifierProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb';
import { IdentifierTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
const { FieldProto } = field_pkg;

// Your free API key (Pro register/login).
const { env } = process;
const apiKey = env.FINTEKKERS_API_KEY;
if (!apiKey) throw new Error('Set FINTEKKERS_API_KEY to your API key');

// TQQQ, found by its exchange ticker.
const ticker = new IdentifierProto()
  .setIdentifierType(IdentifierTypeProto.EXCH_TICKER).setIdentifierValue('TQQQ');
const [tqqq] = await new SecurityService(apiKey).searchSecurity(
  ZonedDateTime.now().toProto(),
  new PositionFilter().addObjectFilter(FieldProto.IDENTIFIER, new Identifier(ticker)));
const id = tqqq.getID();

// Each daily series from TQQQ's launch to today (UTC), as [date, value].
const metrics = new SecurityMetricService({ apiKey });
const today = new Date().toISOString().slice(0, 10);
export const points: Record<string, [string, string][]> = {};
async function history(metric: string, from: string) {
  const series = await metrics.getHistory(metric, id, from, today);
  points[metric] = series.points.map((p) => [isoDate(p.date), p.value.toString()]);
}
await history('SHARES_OUTSTANDING', '2010-02-09');
await history('NAV_PER_SHARE', '2010-02-09');
await history('TOTAL_NET_ASSETS', '2010-02-09');

// EXPENSE_RATIO from the first TOTAL_NET_ASSETS day, plus the ratio in force
// that day: the latest point on or before it.
const [aumStart] = points.TOTAL_NET_ASSETS[0] ?? [];
if (aumStart) {
  await history('EXPENSE_RATIO', aumStart);
  const inForce = (await metrics.get('EXPENSE_RATIO', [id], aumStart)).get(id.toString());
  if (inForce && isoDate(inForce.date) < aumStart) {
    points.EXPENSE_RATIO.unshift([isoDate(inForce.date), inForce.value.toString()]);
  }
}

for (const [metric, series] of Object.entries(points)) {
  for (const [date, value] of series) console.log(metric, date, value);
}
