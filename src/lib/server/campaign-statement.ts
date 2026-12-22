/**
 * US-428: a campaign's statement. Its flows come from Transaction/Search and
 * its totals from Position/Search, both through the broker with the
 * campaign's PORTFOLIO_ID, STRATEGY and TRADE_NAME filters
 * (requests/campaign.ts). Nothing here filters, sorts or sums: rows show in
 * the broker's order, amounts and totals are the decimal strings as
 * received, and each role label is the flow's LM-652 strategy role.
 */
import { TransactionService } from "@fintekkers/ledger-models/node/wrappers/services/transaction-service/TransactionService";
import LinkResolver from "@fintekkers/ledger-models/node/wrappers/util/link-resolver";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import type Transaction from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction";
import type { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import strategy_pkg from "@fintekkers/ledger-models/node/fintekkers/models/strategy/strategy_pb.js";
import type { StrategyRoleProto as StrategyRole } from "@fintekkers/ledger-models/node/fintekkers/models/strategy/strategy_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { searchPositions } from "$lib/positions";
import { fromDecimalProto } from "$lib/decimal";
import {
  CAMPAIGN_FLOW_LIMIT,
  campaignFilter,
  campaignTotalsRequest,
  type CampaignKey,
} from "$lib/server/requests/campaign";

const { StrategyRoleProto } = strategy_pkg;
const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

export type StatementRow = {
  date: string;
  /** The TransactionTypeProto name, as received. */
  type: string;
  role: string;
  /** TransactionProto.quantity, the exact decimal string. */
  amount: string;
};

export type StatementTotal = {
  /** The row's strategy, or null when the wrapper can't show it. */
  strategy: string | null;
  label: string;
  directedQuantity: string;
};

export type CampaignStatement = {
  rows: StatementRow[];
  totals: StatementTotal[];
  /** True when the search hit its row limit, so flows may be missing. */
  truncated: boolean;
  error: string | null;
};

const ROLE_LABELS: Record<number, string> = {
  [StrategyRoleProto.UNKNOWN_STRATEGY_ROLE]: "Role not set",
  [StrategyRoleProto.CUSTOMER_PRINCIPAL]: "Customer principal",
  [StrategyRoleProto.BUSINESS_INCOME]: "Business income",
};

/** Display text for a strategy role; a role this version doesn't know shows its number. */
export function roleLabel(role: StrategyRole): string {
  return Object.hasOwn(ROLE_LABELS, role) ? ROLE_LABELS[role] : `Role ${role}`;
}

/**
 * The role of the flow's allocation entry for the campaign strategy (by
 * name, or by id when the campaign names it by UUID). This only picks which
 * entry's label to show; it never drops a flow.
 */
function campaignRole(t: Transaction, strategy: string): string {
  const entries = t.proto.getStrategyAllocation()?.getAllocationsList() ?? [];
  const id = strategy.toLowerCase();
  for (const entry of entries) {
    const s = entry.getKey();
    if (!s) continue;
    const raw = s.getUuid()?.getRawUuid_asU8();
    const sId = raw?.length ? UUID.fromU8Array(raw).toString() : null;
    if (s.getStrategyName() === strategy || sId === id) {
      return roleLabel(s.getRole());
    }
  }
  return ROLE_LABELS[StrategyRoleProto.UNKNOWN_STRATEGY_ROLE];
}

/** The trade date as YYYY-MM-DD, read off the LocalDateProto, so no time
 * zone can move it. */
function tradeDate(t: Transaction): string {
  const d = t.proto.getTradeDate();
  if (!d) return "";
  const pad = (n: number, width: number) => String(n).padStart(width, "0");
  return `${pad(d.getYear(), 4)}-${pad(d.getMonth(), 2)}-${pad(d.getDay(), 2)}`;
}

export function toStatementRow(t: Transaction, strategy: string): StatementRow {
  return {
    date: tradeDate(t),
    type: t.getTransactionType().toString(),
    role: campaignRole(t, strategy),
    amount: fromDecimalProto(t.proto.getQuantity()) ?? "",
  };
}

function display(p: Position, field: number): string | null {
  const entry = p.getFields().find((f) => f.getField() === field);
  if (!entry) return null;
  try {
    return p.getFieldDisplay(entry) || null;
  } catch {
    return null;
  }
}

function toTotal(p: Position, index: number): StatementTotal {
  const quantity = p
    .getMeasures()
    .find((m) => m.getMeasure() === MeasureProto.DIRECTED_QUANTITY);
  return {
    strategy: display(p, FieldProto.STRATEGY),
    label:
      display(p, FieldProto.SECURITY_DESCRIPTION) ?? `Position ${index + 1}`,
    directedQuantity:
      fromDecimalProto(quantity?.getMeasureDecimalValue()) ?? "",
  };
}

export async function loadCampaignStatement(
  c: CampaignKey,
  apiKey?: string
): Promise<CampaignStatement> {
  try {
    const [transactions, positions] = await Promise.all([
      new TransactionService(apiKey).searchWithSecurityAndPortfolio(
        ZonedDateTime.now().toProto(),
        campaignFilter(c),
        CAMPAIGN_FLOW_LIMIT,
        // The default resolver has no API key, and the broker rejects
        // keyless calls (see $lib/transactions).
        new LinkResolver({ apiKey })
      ),
      searchPositions(campaignTotalsRequest(c), apiKey),
    ]);
    return {
      rows: transactions.map((t) => toStatementRow(t, c.strategy)),
      totals: positions.map(toTotal),
      truncated: transactions.length >= CAMPAIGN_FLOW_LIMIT,
      error: null,
    };
  } catch (e: any) {
    const detail = e?.details || e?.message || String(e);
    console.error("Error loading campaign statement:", detail);
    return {
      rows: [],
      totals: [],
      truncated: false,
      error: `Could not load statement: ${detail}`,
    };
  }
}
