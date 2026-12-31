/**
 * US-394: the Bond Pricer's MBS inputs and outputs (LM-597, LM-595).
 *
 *   - metric 2: a model price is labelled "Model price (derived PSA x)",
 *     x the response's psa_speed_used; without it there is no such label.
 *   - metric 3: an MBS with no price and no model yield shows an error, and
 *     no number for price or WAL; a service INVALID_ARGUMENT is shown with
 *     its status, and no number.
 *   - metric 5: through the page load, a speed override and a model yield
 *     reach the request's MbsInput, and the response's WAL is shown as sent.
 *   - guardrail 4: blank inputs are not sent; an empty price stays unset.
 *   - guardrail 2: no new pricer page or route.
 *
 * The CUSIP lookup and the valuation client are stubbed.
 */
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  FetchSecurityProtoByCusip: vi.fn(),
  requests: [] as any[],
  /** What the valuation client answers: a response, or an error. */
  answer: { error: null as any, psaSpeedUsed: null as string | null },
  values: new Map<number, string>(),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: vi
    .fn()
    .mockReturnValue({ url: "localhost:80", credentials: {} }),
}));
vi.mock("$lib/security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/security")>()),
  FetchSecurity: vi.fn().mockResolvedValue([]),
  FetchSecurityProtoByCusip: mocks.FetchSecurityProtoByCusip,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/valuation-service/valuation_service_grpc_pb.js",
  async () => {
    const { toDecimalProto } = await import("$lib/decimal");
    const { ValuationResponseProto } = await import(
      "@fintekkers/ledger-models/node/fintekkers/requests/valuation/valuation_response_pb.js"
    );
    const { MeasureMapEntry } = await import(
      "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js"
    );
    return {
      ValuationClient: vi.fn().mockImplementation(() => ({
        runValuation: (request: any, callback: Function) => {
          mocks.requests.push(request);
          if (mocks.answer.error) return callback(mocks.answer.error, null);
          const response = new ValuationResponseProto().setMeasureResultsList(
            request
              .getMeasuresList()
              .filter((m: number) => mocks.values.has(m))
              .map((m: number) =>
                new MeasureMapEntry()
                  .setMeasure(m)
                  .setMeasureDecimalValue(toDecimalProto(mocks.values.get(m)!))
              )
          );
          if (mocks.answer.psaSpeedUsed) {
            response.setPsaSpeedUsed(toDecimalProto(mocks.answer.psaSpeedUsed));
          }
          callback(null, response);
        },
      })),
    };
  }
);

import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import {
  PrepaymentConventionProto,
  PrepaymentSourceProto,
} from "@fintekkers/ledger-models/node/fintekkers/requests/valuation/product_inputs_pb.js";
import { MbsExtensionProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { fromDecimalProto, toDecimalProto } from "$lib/decimal";
import { load } from "../routes/(authenticated)/data/calculators/+page.server";
import BondCalculator from "../components/widgets/BondCalculator.svelte";
import { lookedUp } from "./fixtures/pricer-securities";

const { MeasureProto } = measure_pkg;

const CUSIP = "3140XA0Q1";
/** WAL as the service sends it: shown exactly, never rounded here. */
const WAL = "7.6137";
const MARKET_VALUE = "1003.18";

async function loadBond(query: string) {
  const data: any = await (load as any)({
    locals: { user: { apiKey: "test-key" } },
    request: { url: `http://localhost/data/calculators?${query}` },
  });
  return data.result;
}

function mbsOf(request: any) {
  return request.getProductInput().getMbs();
}

/** The MBS the lookup returns: its own speed is 175 PSA. */
function mbsSecurity() {
  return lookedUp("MBS").setMbsExtension(
    new MbsExtensionProto()
      .setCurrentFactor(toDecimalProto("0.8123"))
      .setPsaSpeed(toDecimalProto("175"))
  );
}

/** The results panel's text: the Price and WAL cells live here. */
function resultsText(container: HTMLElement): string {
  return container.querySelector(".results-panel")?.textContent ?? "";
}

beforeEach(() => {
  mocks.requests.length = 0;
  mocks.answer.error = null;
  mocks.answer.psaSpeedUsed = null;
  mocks.values = new Map([
    [MeasureProto.MARKET_VALUE, MARKET_VALUE],
    [MeasureProto.YIELD_TO_MATURITY, "0.054"],
    [MeasureProto.WEIGHTED_AVERAGE_LIFE, WAL],
  ]);
  mocks.FetchSecurityProtoByCusip.mockReset().mockResolvedValue(mbsSecurity());
});

describe("metric 5: the speed override and model yield reach the request; WAL is shown", () => {
  test("?psaSpeed=150&modelYield=5.10 with no price: MbsInput carries both, and WAL renders as sent", async () => {
    const result = await loadBond(
      `mode=cusip&cusip=${CUSIP}&price=&psaSpeed=150&modelYield=5.10`
    );

    expect(mocks.requests).toHaveLength(1);
    const mbs = mbsOf(mocks.requests[0]);
    const prepayment = mbs.getPrepayment();
    expect(prepayment.getConvention()).toBe(PrepaymentConventionProto.PSA);
    expect(prepayment.getSource()).toBe(PrepaymentSourceProto.USER);
    expect(fromDecimalProto(prepayment.getSpeed())).toBe("150");
    expect(Number(fromDecimalProto(mbs.getModelYield()))).toBe(5.1);
    // The empty price reaches the request unset: the service decides.
    expect(mbs.hasCleanPrice()).toBe(false);
    expect(mocks.requests[0].getMeasuresList()).toContain(
      MeasureProto.WEIGHTED_AVERAGE_LIFE
    );

    expect(result.error).toBeUndefined();
    expect(result.wal).toBe(WAL);
    const { container } = render(BondCalculator, { props: { result } });
    const label = within(container).getByText("Weighted average life (WAL)");
    expect(label.nextElementSibling?.textContent).toBe(`${WAL} yrs`);
  });

  test("guardrail 4: blank psaSpeed and modelYield are not sent; the security's own speed stays", async () => {
    await loadBond(
      `mode=cusip&cusip=${CUSIP}&price=99.5&psaSpeed=&modelYield=`
    );

    const mbs = mbsOf(mocks.requests[0]);
    expect(mbs.hasModelYield()).toBe(false);
    expect(fromDecimalProto(mbs.getPrepayment().getSpeed())).toBe("175");
    expect(fromDecimalProto(mbs.getCleanPrice())).toBe("99.5");
  });

  test("a non-MBS ignores psaSpeed and modelYield and sends no MBS measure", async () => {
    mocks.FetchSecurityProtoByCusip.mockResolvedValue(lookedUp("TBILL"));
    await loadBond(`mode=cusip&cusip=${CUSIP}&price=99.5&psaSpeed=150`);

    const input = mocks.requests[0].getProductInput();
    expect(input.getMbs()).toBeUndefined();
    expect(input.getBond()).toBeDefined();
    expect(mocks.requests[0].getMeasuresList()).not.toContain(
      MeasureProto.WEIGHTED_AVERAGE_LIFE
    );
  });
});

describe("metric 2: a model price is labelled with the speed used", () => {
  test('psa_speed_used 150 labels the model price "Model price (derived PSA 150)"', async () => {
    mocks.answer.psaSpeedUsed = "150";
    const result = await loadBond(
      `mode=cusip&cusip=${CUSIP}&price=&psaSpeed=150&modelYield=5.10`
    );
    expect(result.psaSpeedUsed).toBe("150");

    render(BondCalculator, { props: { result } });
    const label = screen.getByText("Model price (derived PSA 150)");
    expect(label.nextElementSibling?.textContent).toMatch(/1003\.18/);
    expect(screen.getByText("Speed used: PSA 150")).toBeInTheDocument();
  });

  test("a price with no psa_speed_used is never labelled a model price", async () => {
    const result = await loadBond(`mode=cusip&cusip=${CUSIP}&price=99.5`);
    expect(result.psaSpeedUsed).toBeUndefined();

    const { container } = render(BondCalculator, { props: { result } });
    expect(container.textContent).not.toContain("Model price (derived PSA");
    expect(screen.getByText("Market value")).toBeInTheDocument();
  });
});

describe("metric 3: missing inputs show the error, never a number", () => {
  test("no price and no model yield: ledger-models' field error, no request, no price or WAL", async () => {
    const result = await loadBond(`mode=cusip&cusip=${CUSIP}&price=`);

    expect(mocks.requests).toHaveLength(0);
    expect(result.error).toContain(
      "mbs.model_yield: a clean_price or a model_yield is required"
    );
    const { container } = render(BondCalculator, { props: { result } });
    expect(screen.getByText(result.error)).toBeInTheDocument();
    expect(container.querySelector(".results-table")).toBeNull();
    expect(resultsText(container)).not.toContain("WAL");
    expect(resultsText(container).replace(result.error, "")).not.toMatch(/\d/);
  });

  test("the service's INVALID_ARGUMENT is shown with its status, and no number", async () => {
    mocks.answer.error = Object.assign(new Error("3 INVALID_ARGUMENT"), {
      code: 3,
      details: "mbs.prepayment.speed: speed is required",
    });
    const result = await loadBond(
      `mode=cusip&cusip=${CUSIP}&price=&modelYield=5.10`
    );

    expect(mocks.requests).toHaveLength(1);
    expect(result.error).toBe(
      "INVALID_ARGUMENT: mbs.prepayment.speed: speed is required"
    );
    const { container } = render(BondCalculator, { props: { result } });
    expect(screen.getByText(result.error)).toBeInTheDocument();
    expect(container.querySelector(".results-table")).toBeNull();
    expect(resultsText(container)).not.toMatch(/\d{2,}|\d\.\d/);
  });
});

describe("guardrail 2: the MBS inputs live in the existing calculator", () => {
  test("no route is an MBS pricer or tie-out page; each page is the one it was", () => {
    const routes: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else routes.push(path.relative("src/routes", full));
      }
    };
    walk(path.resolve("src/routes"));
    expect(routes.filter((r) => /mbs|pricer|tie-?out/i.test(r))).toEqual([]);
    expect(routes).toContain(
      path.join("(authenticated)", "data", "calculators", "+page.svelte")
    );
    expect(routes).toContain(path.join("free", "soma", "+page.svelte"));
  });
});
