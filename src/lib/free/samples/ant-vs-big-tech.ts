import { SecurityService } from '@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService';
import { Identifier } from '@fintekkers/ledger-models/node/wrappers/models/security/identifier';
import { PositionFilter } from '@fintekkers/ledger-models/node/wrappers/models/position/positionfilter';
import { ZonedDateTime } from '@fintekkers/ledger-models/node/wrappers/models/utils/datetime';
import { decodeDecimal, toCanonicalString } from '@fintekkers/ledger-models/node/wrappers/models/utils/decimal';
import { IdentifierProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js';
import { IdentifierTypeProto } from '@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js';
import type { PriceSeriesPointProto } from '@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js';
import field_pkg from '@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js';
import price_series_pkg from '@fintekkers/ledger-models/node/fintekkers/models/price/price_series_pb.js';
const { FieldProto } = field_pkg;
const { PriceSeriesBasisProto } = price_series_pkg;

// Your free API key (Pro register/login).
const { env } = process;
const apiKey = env.FINTEKKERS_API_KEY;
if (!apiKey) throw new Error('Set FINTEKKERS_API_KEY to your API key');

// Anthropic, the ten biggest US tech companies and the S&P 500 ETF, by
// exchange ticker.
export const TICKERS = ['ANT', 'AAPL', 'GOOGL', 'MSFT', 'NVDA', 'AMZN', 'SPCX',
  'AVGO', 'META', 'TSLA', 'MU', 'SPY'];
// Split-adjusted closes, one call per ticker.
export const BASES = ['PRICE_RETURN'] as const;
// The page's longest timeframe: five years back to today (UTC).
const DAY_MS = 24 * 60 * 60 * 1000;
export const END = new Date().toISOString().slice(0, 10);
export const START = new Date(Date.parse(END) - (5 * 365 + 1) * DAY_MS).toISOString().slice(0, 10);

type Basis = (typeof BASES)[number];
type Point = [date: string, value: number];

const securities = new SecurityService(apiKey);

// A point as [YYYY-MM-DD, value].
const pad = (n: number, width = 2) => String(n).padStart(width, '0');
function pointOf(p: PriceSeriesPointProto): Point {
  const d = p.getDate();
  const value = p.getValue();
  if (!d || !value) throw new Error('A price series point has no date or value');
  return [`${pad(d.getYear(), 4)}-${pad(d.getMonth())}-${pad(d.getDay())}`,
    Number(toCanonicalString(decodeDecimal(value)))];
}

// Each ticker's closes by basis, oldest first.
export const results: Record<string, Record<Basis, Point[]>> = {};
for (const ticker of TICKERS) {
  // 1. The security, from the security master by exchange ticker.
  const id = new IdentifierProto()
    .setIdentifierType(IdentifierTypeProto.EXCH_TICKER)
    .setIdentifierValue(ticker);
  const [security] = await securities.searchSecurity(ZonedDateTime.now().toProto(),
    new PositionFilter().addObjectFilter(FieldProto.IDENTIFIER, new Identifier(id)));
  if (!security) throw new Error(`No security for ticker ${ticker}`);

  // 2. Security.GetPriceSeries: the split-adjusted closes.
  const response = await securities.getPriceSeries(security.getID(),
    BASES.map((b) => PriceSeriesBasisProto[b]), START, END);
  const points = (basis: Basis) => (response.getSeriesList()
    .find((s) => s.getBasis() === PriceSeriesBasisProto[basis])
    ?.getPointsList() ?? [])
    .map(pointOf)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  results[ticker] = { PRICE_RETURN: points('PRICE_RETURN') };
}

for (const ticker of TICKERS) {
  for (const basis of BASES) {
    const points = results[ticker][basis];
    console.log(ticker, basis, points.length, 'points', points[0], points[points.length - 1]);
  }
}
