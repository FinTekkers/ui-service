/**
 * US-428: the campaign statement's broker requests, in one place, after the
 * US-420 pattern (soma.ts). A campaign is a portfolio, a strategy and a
 * trade name. Both searches filter on all three on the server (LS-298); the
 * UI never filters flows.
 *
 * Server and tests only: it imports the ledger-models gRPC wrappers, so it
 * lives under src/lib/server/, which SvelteKit keeps out of the client.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;

export type CampaignKey = {
  portfolioId: string;
  /** A strategy name or UUID (FieldProto.STRATEGY's matching rule). */
  strategy: string;
  tradeName: string;
};

/** Transaction/Search's row limit. A statement this long may be cut off. */
export const CAMPAIGN_FLOW_LIMIT = 1000;

/** The totals' grouping and measure: one row per strategy and security. */
export const CAMPAIGN_TOTAL_FIELDS = [
  FieldProto.STRATEGY,
  FieldProto.SECURITY_DESCRIPTION,
];
export const CAMPAIGN_TOTAL_MEASURES = [MeasureProto.DIRECTED_QUANTITY];

/**
 * PORTFOLIO_ID EQUALS (packed UUIDProto, as $lib/positions sends it), and
 * STRATEGY and TRADE_NAME EQUALS as string values (LM-654).
 */
export function campaignFilter(c: CampaignKey): PositionFilter {
  return new PositionFilter()
    .addFilter(
      FieldProto.PORTFOLIO_ID,
      PositionFilterOperator.EQUALS,
      new UUID(UUID.fromString(c.portfolioId))
    )
    .addFilter(
      FieldProto.STRATEGY,
      PositionFilterOperator.EQUALS,
      undefined,
      c.strategy
    )
    .addFilter(
      FieldProto.TRADE_NAME,
      PositionFilterOperator.EQUALS,
      undefined,
      c.tradeName
    );
}

/** Position/Search for the campaign's totals, with the same three filters. */
export function campaignTotalsRequest(
  c: CampaignKey,
  asOf: ZonedDateTime = ZonedDateTime.now()
) {
  return new QueryPositionRequest(
    campaignFilter(c),
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    CAMPAIGN_TOTAL_FIELDS,
    CAMPAIGN_TOTAL_MEASURES,
    asOf
  ).toProto();
}
