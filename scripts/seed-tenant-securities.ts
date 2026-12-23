/**
 * US-447: copies named securities from `production` into a customer
 * tenant, create-only; see scripts/lib/seed-tenant-securities.ts. Run it
 * through scripts/seed-tenant.sh, which starts the seed proxy for the
 * tenant and checks its log:
 *
 *   FT_SEED_API_KEY=… bash scripts/seed-tenant.sh --tenant giftgrove \
 *     --securities TBIL,USD
 */
import { tenantSecurityDeps } from "./lib/seed-broker";
import { main } from "./lib/seed-tenant-securities";

process.exit(
  await main(process.argv.slice(2), process.env, tenantSecurityDeps)
);
