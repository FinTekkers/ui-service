/**
 * US-436: seeds tenant `test` for the e2e run; see
 * scripts/lib/seed-e2e-tenant.ts. scripts/checks/e2e.sh runs it through its
 * seed proxy, twice, then with --verify, which writes nothing and fails
 * unless the run before left nothing to write.
 *
 *   FINTEKKERS_TENANT=test FT_SEED_BROKER_URL=127.0.0.1:<seed proxy port> \
 *     FT_SEED_API_KEY=… npm run seed:e2e [-- --verify]
 *
 * Every call carries its tenant explicitly: `production` for the live
 * Security/Search read only, `test` for everything else. It never reads
 * FINTEKKERS_TENANT or BROKER_HOST for its calls (src/lib/grpc-auth.ts
 * does), and it prints counts only, never the key.
 */
import grpc from "@grpc/grpc-js";
import { SecurityClient } from "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js";
import { PortfolioClient } from "@fintekkers/ledger-models/node/fintekkers/services/portfolio-service/portfolio_service_grpc_pb.js";
import { TransactionClient } from "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js";
import { QuerySecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/query_security_request_pb.js";
import { CreateSecurityRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/security/create_security_request_pb.js";
import { QueryPortfolioRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/portfolio/query_portfolio_request_pb.js";
import { CreatePortfolioRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/portfolio/create_portfolio_request_pb.js";
import { QueryTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/query_transaction_request_pb.js";
import { CreateTransactionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/create_transaction_request_pb.js";
import delete_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/delete_request_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import type { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import type { PortfolioProto } from "@fintekkers/ledger-models/node/fintekkers/models/portfolio/portfolio_pb.js";
import type { TransactionProto } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter.js";
import { allAssetClasses } from "@fintekkers/ledger-models/node/wrappers/models/security/product_hierarchy.js";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime.js";
import { stampOwn } from "@fintekkers/ledger-models/node/wrappers/util/object-types.js";
import {
  main,
  uuidProtoOf,
  type SeedConfig,
  type SeedDeps,
} from "./lib/seed-e2e-tenant";

const { DeleteRequestProto, EntityTypeProto } = delete_pkg;
const { FieldProto } = field_pkg;

// Security/Search rejects an empty filter, so the securities are read one
// asset class at a time: every code, plus the legacy labels some rows
// still carry (the same set as src/lib/security.ts's universe).
const ASSET_CLASSES = [
  ...allAssetClasses(),
  "Fixed Income",
  "Equity",
  "Index",
  "Cash",
  "Currency",
];
// A whole asset class can exceed grpc-js's 4 MB default.
const CHANNEL_OPTIONS = { "grpc.max_receive_message_length": -1 };
const TRANSACTION_SEARCH_LIMIT = 1_000_000;

function metadata(tenant: "test" | "production", apiKey: string) {
  const md = new grpc.Metadata();
  md.add("x-fintekkers-tenant", tenant);
  md.add("x-api-key", apiKey);
  return md;
}

function collect<T, R>(
  stream: grpc.ClientReadableStream<R>,
  rows: (response: R) => T[]
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const out: T[] = [];
    stream.on("data", (response: R) => out.push(...rows(response)));
    stream.on("end", () => resolve(out));
    stream.on("error", reject);
  });
}

function unary(
  call: (done: (error: grpc.ServiceError | null) => void) => void
): Promise<void> {
  return new Promise((resolve, reject) =>
    call((error) => (error ? reject(error) : resolve()))
  );
}

function brokerDeps({ brokerUrl, apiKey }: SeedConfig): SeedDeps {
  /** A Delete, as tenant test; a refusal (success false) rejects. */
  const deleted = (
    client: SecurityClient | PortfolioClient,
    request: InstanceType<typeof DeleteRequestProto>
  ) =>
    new Promise<void>((resolve, reject) =>
      client.delete(request, metadata("test", apiKey), (error, response) => {
        if (error) reject(error);
        else if (!response.getSuccess()) {
          reject(
            new Error(
              `Delete refused: ${response.getWarningsList().join("; ")}`
            )
          );
        } else resolve();
      })
    );

  const credentials = grpc.credentials.createInsecure();
  const securities = new SecurityClient(
    brokerUrl,
    credentials,
    CHANNEL_OPTIONS
  );
  const portfolios = new PortfolioClient(
    brokerUrl,
    credentials,
    CHANNEL_OPTIONS
  );
  const transactions = new TransactionClient(
    brokerUrl,
    credentials,
    CHANNEL_OPTIONS
  );

  const searchSecurities = async (tenant: "test" | "production") => {
    const all: SecurityProto[] = [];
    for (const assetClass of ASSET_CLASSES) {
      const filter = new PositionFilter();
      filter.addEqualsFilter(FieldProto.ASSET_CLASS, assetClass);
      const request = new QuerySecurityRequestProto();
      stampOwn(request);
      request.setAsOf(ZonedDateTime.now().toProto());
      request.setSearchSecurityInput(filter.toProto());
      all.push(
        ...(await collect(
          securities.search(request, metadata(tenant, apiKey)),
          (response) => response.getSecurityResponseList()
        ))
      );
    }
    return all;
  };

  return {
    liveSecurities: () => searchSecurities("production"),
    testSecurities: () => searchSecurities("test"),
    writeSecurity: (security) => {
      const request = new CreateSecurityRequestProto();
      stampOwn(request);
      request.setSecurityInput(security);
      return unary((done) =>
        securities.createOrUpdate(request, metadata("test", apiKey), done)
      );
    },
    deleteSecurity: (uuidHex) => {
      const request = new DeleteRequestProto();
      stampOwn(request);
      request.setUuid(uuidProtoOf(uuidHex));
      request.setEntityType(EntityTypeProto.SECURITY);
      return deleted(securities, request);
    },
    portfolios: () => {
      const request = new QueryPortfolioRequestProto();
      stampOwn(request);
      request.setAsOf(ZonedDateTime.now().toProto());
      request.setSearchPortfolioInput(new PositionFilter().toProto());
      return collect<PortfolioProto, any>(
        portfolios.search(request, metadata("test", apiKey)),
        (response) => response.getPortfolioResponseList()
      );
    },
    writePortfolio: (portfolio) => {
      const request = new CreatePortfolioRequestProto();
      stampOwn(request);
      request.setCreatePortfolioInput(portfolio);
      return unary((done) =>
        portfolios.createOrUpdate(request, metadata("test", apiKey), done)
      );
    },
    deletePortfolio: (uuidHex) => {
      const request = new DeleteRequestProto();
      stampOwn(request);
      request.setUuid(uuidProtoOf(uuidHex));
      request.setEntityType(EntityTypeProto.PORTFOLIO);
      // Junk with transactions goes too: cascade deletes the portfolio's
      // own transactions, nothing else.
      request.setCascade(true);
      return deleted(portfolios, request);
    },
    transactions: (portfolioName) => {
      const filter = new PositionFilter();
      filter.addEqualsFilter(FieldProto.PORTFOLIO_NAME, portfolioName);
      const request = new QueryTransactionRequestProto();
      stampOwn(request);
      request.setAsOf(ZonedDateTime.now().toProto());
      request.setSearchTransactionInput(filter.toProto());
      request.setLimit(TRANSACTION_SEARCH_LIMIT);
      return collect<TransactionProto, any>(
        transactions.search(request, metadata("test", apiKey)),
        (response) => response.getTransactionResponseList()
      );
    },
    writeTransaction: (transaction) => {
      const request = new CreateTransactionRequestProto();
      stampOwn(request);
      request.setCreateTransactionInput(transaction);
      return unary((done) =>
        transactions.createOrUpdate(request, metadata("test", apiKey), done)
      );
    },
    log: (line) => console.log(line),
    error: (line) => console.error(line),
  };
}

process.exit(
  await main(process.env, brokerDeps, {
    verify: process.argv.includes("--verify"),
  })
);
