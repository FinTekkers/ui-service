/**
 * US-472: Vitest's ledger-models copy, as the options-us472 fixture
 * builders take it.
 */
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb.js";
import { SecurityValuationResponseProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/security_valuation_response_pb.js";
import {
  OptionInputsUsedProto,
  ValuationResponseProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js";
import { OptionDividendInput } from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js";
import { DividendProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/corporate_action/dividend_pb.js";
import { MeasureMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import { SummaryProto } from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import { Message } from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import { PriceProto } from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import { LocalTimestampProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import { LocalDateProto } from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { PositionProto } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import { FieldMapEntry } from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import type { Us472LedgerModels } from "../fixtures/options-us472";

export const LM: Us472LedgerModels = {
  SecurityValuationResponseProto,
  ValuationResponseProto,
  OptionInputsUsedProto,
  OptionDividendInput,
  DividendProto,
  MeasureMapEntry,
  SummaryProto,
  WarningProto: error_pkg.WarningProto,
  Message,
  PriceProto,
  LocalTimestampProto,
  LocalDateProto,
  Timestamp,
  PositionProto,
  FieldMapEntry,
  FieldProto: field_pkg.FieldProto,
  MeasureProto: measure_pkg.MeasureProto,
  ErrorCode: error_pkg.ErrorCode,
  encodeDecimal,
  parseDecimalString,
};
