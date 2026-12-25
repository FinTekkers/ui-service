/**
 * US-471 metric 2: /data/securities/new builds the OSI symbol with
 * ledger-models' helper (LM-685) and lists the ledger's violations as sent.
 *
 * - The live preview reads `AMZN  261016C00265000` for root AMZN, expiry
 *   2026-10-16, call, strike 265; a spy shows buildOsiSymbol made it.
 * - A refusal from ValidateCreateOrUpdate is fail(422) with each violation's
 *   field and message, and the form shows both pairs as sent.
 * - Guardrail 2: no input checks a rule (no required, min, max, step or
 *   pattern), empty and negative strikes reach the ledger unchanged, and the
 *   created SecurityProto carries the helper's OSI; success is a 303 to the
 *   security's page.
 * - Guardrail 4: no live writes. The SecurityClient is a stub whose
 *   unstubbed RPCs throw, and every broker connection made must be used by
 *   it; the connection points at an address that never answers.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  connections: 0,
  clients: 0,
  searches: [] as any[],
  validated: [] as any[],
  created: [] as any[],
  summary: null as any,
  found: {} as Record<string, unknown>,
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => {
    mocks.connections += 1;
    // Never answers: an unstubbed client fails rather than reach a broker.
    return { url: "unmocked.invalid:1", credentials: {} };
  },
}));

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/security-service/security_service_grpc_pb.js",
  async () => {
    const { EventEmitter } = await import("events");
    const identifier_pkg = await import(
      "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js"
    );
    const stubbed: Record<string, (...args: any[]) => unknown> = {
      search: (request: any) => {
        mocks.searches.push(request);
        const entry = request.getSearchSecurityInput().getFiltersList()[0];
        const id = identifier_pkg.default.IdentifierProto.deserializeBinary(
          entry.getFieldValuePacked().getValue_asU8()
        );
        const key = `${id.getIdentifierType()}:${id.getIdentifierValue()}`;
        const stream = new EventEmitter();
        setTimeout(() => {
          stream.emit("data", {
            getSecurityResponseList: () =>
              Object.prototype.hasOwnProperty.call(mocks.found, key)
                ? [mocks.found[key]]
                : [],
          });
          stream.emit("end");
        }, 0);
        return stream;
      },
      validateCreateOrUpdate: (request: any, callback: any) => {
        mocks.validated.push(request);
        callback(null, mocks.summary);
      },
      createOrUpdate: (request: any, callback: any) => {
        mocks.created.push(request);
        callback(null, {
          getSecurityResponse: () => request.getSecurityInput(),
        });
      },
    };
    return {
      SecurityClient: vi.fn().mockImplementation(() => {
        mocks.clients += 1;
        return new Proxy(stubbed, {
          get(target, name: string) {
            if (Object.prototype.hasOwnProperty.call(target, name)) {
              return target[name];
            }
            throw new Error(`unstubbed SecurityClient.${String(name)}`);
          },
        });
      }),
    };
  }
);

vi.mock(
  "@fintekkers/ledger-models/node/wrappers/models/security/option_rules",
  async (importOriginal) => {
    const actual: any = await importOriginal();
    return { ...actual, buildOsiSymbol: vi.fn(actual.buildOsiSymbol) };
  }
);

import security_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import identifier_pkg from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_pb.js";
import summary_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js";
import error_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import message_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import violation_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/field_violation_pb.js";
import local_date_pkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_date_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb";
import { ProductTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/product_type_pb";
import { buildOsiSymbol } from "@fintekkers/ledger-models/node/wrappers/models/security/option_rules";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { ZonedDateTime } from "@fintekkers/ledger-models/node/wrappers/models/utils/datetime";
import {
  encodeDecimal,
  parseDecimalString,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import { fromDecimalProto } from "$lib/decimal";
import { buildUs471Amzn, type Us471Models } from "./fixtures/option-us471";
import NewSecurityPage from "../routes/(authenticated)/data/securities/new/+page.svelte";
import { actions } from "../routes/(authenticated)/data/securities/new/+page.server";

const { SummaryProto } = summary_pkg;
const { ErrorProto, ErrorCode } = error_pkg;
const { Message } = message_pkg;
const { FieldViolationProto } = violation_pkg;

const LM: Us471Models = {
  SecurityProto: security_pkg.SecurityProto,
  OptionDetailsProto: security_pkg.OptionDetailsProto,
  IdentifierProto: identifier_pkg.IdentifierProto,
  LocalDateProto: local_date_pkg.LocalDateProto,
  ProductTypeProto: ProductTypeProto as unknown as Record<string, number>,
  IdentifierTypeProto: IdentifierTypeProto as unknown as Record<string, number>,
  UUID,
  ZonedDateTime,
  encodeDecimal,
  parseDecimalString,
};

const OSI = "AMZN  261016C00265000";
const AMZN_CALL = {
  productType: "EQUITY_VANILLA",
  underlier: "AMZN",
  root: "AMZN",
  expiry: "2026-10-16",
  putCall: "CALL",
  strike: "265",
  exerciseStyle: "AMERICAN",
  multiplier: "100",
  settlementType: "PHYSICAL",
};

// The ledger's refusal, as ledger-service builds it (LS-327): each error
// carries the ledger-models FieldViolationProto.
const VIOLATIONS = [
  {
    field: "option_details.strike",
    message:
      "strike must be a price per share above 0 and below 100000 with at most 3 decimal places: strike=-1",
  },
  {
    field: "option_details.multiplier",
    message: "multiplier must be 100 shares per contract: multiplier=102",
  },
];

function refusal(violations: { field: string; message: string }[]) {
  const summary = new SummaryProto();
  for (const v of violations) {
    const error = new ErrorProto()
      .setCode(ErrorCode.UNKNOWN_ERROR)
      .setDetail(new Message().setMessageForUser(v.message));
    error.addViolations(
      new FieldViolationProto().setField(v.field).setMessage(v.message)
    );
    summary.addErrors(error);
  }
  return summary;
}

function formData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

function create(values: Record<string, string>) {
  return actions.create({
    request: { formData: async () => formData(values) },
    locals: { user: { apiKey: "key" } },
  } as any);
}

/** The option the action sent to ValidateCreateOrUpdate. */
const validatedSecurity = () => mocks.validated[0].getSecurityInput();

beforeEach(() => {
  mocks.connections = 0;
  mocks.clients = 0;
  mocks.searches = [];
  mocks.validated = [];
  mocks.created = [];
  mocks.summary = new SummaryProto();
  mocks.found = {
    [`${IdentifierTypeProto.EXCH_TICKER}:AMZN`]: buildUs471Amzn(LM),
  };
  vi.mocked(buildOsiSymbol).mockClear();
});

afterEach(() => {
  cleanup();
  // Guardrail 4: every broker connection went to the stubbed client.
  expect(mocks.clients).toBe(mocks.connections);
});

describe("US-471: the option create form", () => {
  test("the live preview is ledger-models' OSI symbol of the fields", async () => {
    render(NewSecurityPage, { props: { form: null } });
    const preview = screen.getByTestId("osi");
    expect(preview.textContent).toBe("—");

    await fireEvent.input(screen.getByLabelText("Underlier"), {
      target: { value: "AMZN" },
    });
    await fireEvent.input(screen.getByLabelText("OSI root"), {
      target: { value: "AMZN" },
    });
    await fireEvent.input(screen.getByLabelText("Expiry"), {
      target: { value: "2026-10-16" },
    });
    await fireEvent.click(screen.getByLabelText("Call"));
    await fireEvent.input(screen.getByLabelText("Strike"), {
      target: { value: "265" },
    });

    expect(preview.textContent).toBe(OSI);
    const made = vi
      .mocked(buildOsiSymbol)
      .mock.results.map((r) => r.value as unknown);
    expect(made[made.length - 1]).toBe(OSI);
  });

  test("no input checks a rule: no required, min, max, step or pattern", () => {
    const { container } = render(NewSecurityPage, { props: { form: null } });
    const controls = container.querySelectorAll("input, select");
    expect(controls.length).toBeGreaterThan(0);
    for (const control of Array.from(controls)) {
      for (const attribute of ["required", "min", "max", "step", "pattern"]) {
        expect(
          control.hasAttribute(attribute),
          `${control.getAttribute("name")} has ${attribute}`
        ).toBe(false);
      }
    }
  });

  test("a refusal lists each violation's field and message as sent", () => {
    render(NewSecurityPage, {
      props: {
        form: {
          violations: VIOLATIONS,
          values: { ...AMZN_CALL, strike: "-1", multiplier: "102" },
        },
      },
    });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("(2 violations)");
    const items = Array.from(alert.querySelectorAll("li")).map((li) =>
      (li.textContent ?? "").replace(/\s+/g, " ").trim()
    );
    expect(items).toEqual(VIOLATIONS.map((v) => `${v.field}: ${v.message}`));
    // The matching inputs are marked, and keep the typed values.
    expect(screen.getByLabelText("Strike").getAttribute("aria-invalid")).toBe(
      "true"
    );
    expect((screen.getByLabelText("Strike") as HTMLInputElement).value).toBe(
      "-1"
    );
    expect(
      screen.getByLabelText("Multiplier").getAttribute("aria-invalid")
    ).toBe("true");
    expect(screen.getByLabelText("OSI root").hasAttribute("aria-invalid")).toBe(
      false
    );
  });
});

describe("US-471: the create action", () => {
  test("a ledger refusal is fail(422) with its violations as sent; nothing is created", async () => {
    mocks.summary = refusal(VIOLATIONS);
    const result: any = await create({
      ...AMZN_CALL,
      strike: "-1",
      multiplier: "102",
    });
    expect(result.status).toBe(422);
    expect(result.data.violations).toEqual(VIOLATIONS);
    expect(result.data.values).toMatchObject({ strike: "-1" });
    expect(mocks.validated).toHaveLength(1);
    expect(mocks.created).toHaveLength(0);
  });

  test("empty and negative strikes reach the ledger unchanged", async () => {
    mocks.summary = refusal([VIOLATIONS[0]]);
    await create({ ...AMZN_CALL, strike: "" });
    await create({ ...AMZN_CALL, strike: "-1" });
    expect(mocks.validated).toHaveLength(2);
    const [empty, negative] = mocks.validated.map((r) =>
      r.getSecurityInput().getOptionDetails()
    );
    // An empty strike is sent unset, for the ledger to name.
    expect(empty.hasStrike()).toBe(false);
    expect(fromDecimalProto(negative.getStrike())).toBe("-1");
  });

  test("an accepted option carries the helper's OSI and redirects 303 to its page", async () => {
    let thrown: any;
    try {
      await create(AMZN_CALL);
    } catch (e) {
      thrown = e;
    }
    expect(mocks.created).toHaveLength(1);
    const security = mocks.created[0].getSecurityInput();
    const osi = security
      .getIdentifiersList()
      .filter((id: any) => id.getIdentifierType() === IdentifierTypeProto.OSI)
      .map((id: any) => id.getIdentifierValue());
    expect(osi).toEqual([OSI]);
    expect(osi[0]).toBe(buildOsiSymbol(security.getOptionDetails()));
    expect(security.getProductType()).toBe(ProductTypeProto.EQUITY_VANILLA);
    // The underlier is linked by its UUID, with its own product type.
    const details = security.getOptionDetails();
    expect(details.getUnderlier().getIsLink()).toBe(true);
    expect(details.getUnderlierProductType()).toBe(
      ProductTypeProto.COMMON_STOCK
    );
    const uuid = UUID.fromU8Array(
      security.getUuid().getRawUuid_asU8()
    ).toString();
    expect(thrown).toMatchObject({
      status: 303,
      location: `/data/securities/${uuid}`,
    });
    // The same request was validated first.
    expect(validatedSecurity().getUuid()).toEqual(security.getUuid());
  });

  test("an unknown underlier is a 404, before the ledger is asked", async () => {
    const result: any = await create({ ...AMZN_CALL, underlier: "NOPE" });
    expect(result.status).toBe(404);
    expect(result.data.error).toBe("Underlier NOPE not found");
    expect(mocks.validated).toHaveLength(0);
  });
});
