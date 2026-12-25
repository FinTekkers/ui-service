/**
 * US-453 probe, read only, tenant `test` only: the JEPI golden fixture
 * through the broker on the page's own readers, nothing mocked.
 *  - Metric 1: each golden portfolio's JEPI DIVIDEND_INCOME is 409.06.
 *  - Metric 2: "JEPI golden owed" (PENDING credit) is 409.06 owed and 0
 *    settled; "JEPI golden settled" (SETTLED credit) the reverse. The owed
 *    portfolio's credit is in the owed payments list.
 *  - JEPI's 1 Dec 2026 dividend has a stored tax split.
 * Only searches: Position/Search, Transaction/Search and
 * SearchCorporateActions.
 *
 * Run against the host broker, e.g.
 *   BROKER_HOST=127.0.0.1:8085 FT_E2E_API_KEY=… npx vitest run \
 *     --config vitest.integration.config.js src/tests/dividend-income-e2e.test.ts
 * Skips without FT_E2E_API_KEY; a skip is not a pass. A missing fixture
 * fails with "fixture missing", never a skip.
 */
import { describe, expect, test } from "vitest";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import identifier_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import { PositionFilter } from "@fintekkers/ledger-models/node/wrappers/models/position/positionfilter";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import { QueryPositionRequest } from "@fintekkers/ledger-models/node/wrappers/requests/position/QueryPositionRequest";
import { searchPositions } from "$lib/positions";
import { loadIncome } from "$lib/server/income";
import { fetchCorporateActions } from "$lib/server/corporate-actions";

// The probe never reaches the production tenant: every call it makes goes
// through getServiceConnection, which reads this at call time.
process.env.FINTEKKERS_TENANT = "test";

const { FieldProto } = field_pkg;
const { PositionTypeProto, PositionViewProto } = position_pkg;
const { IdentifierTypeProto } = identifier_type_pkg;

const API_KEY = process.env.FT_E2E_API_KEY;
const OWED = "JEPI golden owed";
const SETTLED = "JEPI golden settled";

/** JEPI's security UUID, found by its ticker among the tenant's holdings. */
async function jepiId(apiKey: string): Promise<string | null> {
  const request = new QueryPositionRequest(
    new PositionFilter(),
    PositionTypeProto.TRANSACTION,
    PositionViewProto.DEFAULT_VIEW,
    [FieldProto.SECURITY],
    [],
    ZonedDateTime.now()
  ).toProto();
  for (const p of await searchPositions(request, apiKey)) {
    try {
      const security: any = p.getFieldValue(FieldProto.SECURITY);
      const ticker = security.proto
        .getIdentifiersList()
        .find(
          (id: any) =>
            id.getIdentifierType() === IdentifierTypeProto.EXCH_TICKER
        )
        ?.getIdentifierValue();
      if (ticker === "JEPI") return security.getID().toString();
    } catch {
      // Not a readable security row.
    }
  }
  return null;
}

describe.skipIf(!API_KEY)("US-453: JEPI golden fixture on tenant test", () => {
  test("owed and settled follow each credit's status (metrics 1 and 2)", async () => {
    const section = await loadIncome(API_KEY as string);
    expect(section?.status, "income unavailable").toBe("ok");
    if (section?.status !== "ok") return;
    const { rows, owedPayments } = section.data;
    const row = (name: string) =>
      rows.find((r) => r.portfolioName === name && r.security === "JEPI");
    console.log(
      `US-453 probe: ${JSON.stringify(
        [OWED, SETTLED].map((name) => ({ name, ...row(name) }))
      )}`
    );
    expect(row(OWED), `fixture missing: ${OWED} JEPI`).toBeTruthy();
    expect(row(SETTLED), `fixture missing: ${SETTLED} JEPI`).toBeTruthy();
    expect(row(OWED)).toMatchObject({
      income: "409.06",
      owed: "409.06",
      settled: "0",
    });
    expect(row(SETTLED)).toMatchObject({
      income: "409.06",
      owed: "0",
      settled: "409.06",
    });
    expect(owedPayments.status).toBe("ok");
    if (owedPayments.status !== "ok") return;
    const owedId = row(OWED)!.portfolioId;
    expect(
      owedPayments.data.payments.filter((p) => p.portfolioId === owedId),
      `fixture missing: ${OWED}'s PENDING credit`
    ).toEqual([
      {
        portfolioId: owedId,
        securityId: expect.anything(),
        dividendId: expect.anything(),
        security: null,
        amount: "409.06",
        payDate: expect.anything(),
      },
    ]);
    expect(
      owedPayments.data.payments.some(
        (p) => p.portfolioId === row(SETTLED)!.portfolioId
      )
    ).toBe(false);
  }, 120_000);

  test("JEPI's 1 Dec 2026 dividend has its tax split stored", async () => {
    const id = await jepiId(API_KEY as string);
    expect(id, "fixture missing: no JEPI holding").toBeTruthy();
    const { dividends } = await fetchCorporateActions(
      id as string,
      API_KEY as string
    );
    const december = dividends.find((d) => d.exDate === "2026-12-01");
    console.log(`US-453 probe: JEPI 2026-12-01 ${JSON.stringify(december)}`);
    expect(december, "fixture missing: JEPI 2026-12-01 dividend").toBeTruthy();
    expect(
      december!.taxSplits.map((t) => [t.taxType, t.perShare]),
      "fixture missing: the dividend's tax split"
    ).toEqual(
      expect.arrayContaining([
        ["QUALIFIED", expect.any(String)],
        ["ORDINARY", expect.any(String)],
      ])
    );
  }, 120_000);
});
