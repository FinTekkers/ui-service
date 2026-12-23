/**
 * US-453: the dividend income and owed-cash broker requests, in one place,
 * after the US-428 pattern (campaign.ts). Every figure is the ledger's:
 *
 *  - income: DIVIDEND_INCOME (LM-676) with no status filter;
 *  - owed / settled: the same measure filtered on SETTLEMENT_STATUS EQUALS
 *    PENDING / SETTLED (LS-319 counts only the matching credits, 0 when
 *    none match);
 *  - owed payments: Transaction/Search for PENDING transactions;
 *  - shares held: one security's DIRECTED_QUANTITY, by its UUID.
 *
 * Each income search groups by portfolio and security: grouping by
 * portfolio alone under a status filter drops the measure (ledger, seen on
 * tenant `test` 23 Dec 2026), and the UI never adds rows up. The status is
 * the credit's current one: as_of is now, with no trade-date filter.
 *
 * Server and tests only: it imports the ledger-models gRPC wrappers, so it
 * lives under src/lib/server/, which SvelteKit keeps out of the client.
 */
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import settlement_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/settlement_status_pb.js";
import { PositionFilterOperator } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { QueryTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types";
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { SettlementStatusProto } = settlement_pkg;

/** A credit's settlement status, as the SettlementStatusProto name. */
export type IncomeStatus = "PENDING" | "SETTLED";

export const INCOME_STATUSES: readonly IncomeStatus[] = ["PENDING", "SETTLED"];

export const INCOME_FIELDS = [
  FieldProto.PORTFOLIO_ID,
  FieldProto.PORTFOLIO_NAME,
  FieldProto.SECURITY,
];
export const INCOME_MEASURES = [MeasureProto.DIVIDEND_INCOME];

/** Transaction/Search's row limit. A longer owed list may be cut off. */
export const OWED_PAYMENTS_LIMIT = 1000;

/**
 * SETTLEMENT_STATUS EQUALS `status`, sent as the enum name string: the
 * ledger turns it into the enum (getPositionFilter). The name is checked
 * against the ledger-models enum, so a renamed value fails here.
 */
export function statusFilter(status: IncomeStatus): PositionFilter {
  if (!Object.hasOwn(SettlementStatusProto, status)) {
    throw new Error(`Unknown settlement status ${status}`);
  }
  return new PositionFilter().addFilter(
    FieldProto.SETTLEMENT_STATUS,
    PositionFilterOperator.EQUALS,
    undefined,
    status
  );
}

/** Position/Search for DIVIDEND_INCOME, all portfolios, by security. */
export function incomeRequest(
  status?: IncomeStatus,
  asOf: ZonedDateTime = ZonedDateTime.now()
) {
  return new QueryPositionRequest(
    status ? statusFilter(status) : new PositionFilter(),
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    INCOME_FIELDS,
    INCOME_MEASURES,
    asOf
  ).toProto();
}

/** Transaction/Search for every PENDING transaction, all portfolios. */
export function owedPaymentsRequest(
  asOf: ZonedDateTime = ZonedDateTime.now()
): QueryTransactionRequestProto {
  const request = new QueryTransactionRequestProto();
  stampOwn(request);
  request.setAsOf(asOf.toProto());
  request.setSearchTransactionInput(statusFilter("PENDING").toProto());
  request.setLimit(OWED_PAYMENTS_LIMIT);
  return request;
}

/** Position/Search for one security's shares held today, by its UUID. */
export function sharesHeldRequest(
  securityId: string,
  asOf: ZonedDateTime = ZonedDateTime.now()
) {
  return new QueryPositionRequest(
    new PositionFilter().addFilter(
      FieldProto.SECURITY_ID,
      PositionFilterOperator.EQUALS,
      new UUID(UUID.fromString(securityId))
    ),
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    [FieldProto.SECURITY_ID],
    [MeasureProto.DIRECTED_QUANTITY],
    asOf
  ).toProto();
}
