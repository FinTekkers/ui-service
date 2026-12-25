/**
 * US-473: the option event form actions on /data/transactions, over the
 * wire to an in-process mock broker (tests/e2e/fixtures/mock-option-broker),
 * never the live broker, ledger or production tenant. Each case posts form
 * fields to the real action and checks what the broker received.
 *
 * The ledger URL variables point at a closed port, so a call that skipped
 * the broker could not succeed.
 *
 * @vitest-environment node
 */
import { readdirSync, readFileSync, statSync } from "fs";
import { join, resolve } from "path";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from "vitest";
import { Decimal } from "decimal.js";
import transaction_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb.js";
import transaction_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_type_pb.js";
import position_effect_pkg from "@fintekkers/ledger-models/node/fintekkers/models/transaction/position_effect_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import price_type_pkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_type_pb.js";
import create_request_pkg from "@fintekkers/ledger-models/node/fintekkers/requests/transaction/create_transaction_request_pb.js";
import { TransactionClient } from "@fintekkers/ledger-models/node/fintekkers/services/transaction-service/transaction_service_grpc_pb.js";
import grpc from "@grpc/grpc-js";
import position_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import type { TransactionProto as TransactionProtoType } from "@fintekkers/ledger-models/node/fintekkers/models/transaction/transaction_pb";
import Transaction from "@fintekkers/ledger-models/node/wrappers/models/transaction/transaction";
import Security from "@fintekkers/ledger-models/node/wrappers/models/security/security";
import { buildExerciseChildren } from "@fintekkers/ledger-models/node/wrappers/models/transaction/exercise_children";
import { premiumBasisAdjustment } from "@fintekkers/ledger-models/node/wrappers/models/transaction/premium_basis_adjustment";
import {
  decodeDecimal,
  encodeDecimal,
  parseDecimalString,
  toDecimalJs,
} from "@fintekkers/ledger-models/node/wrappers/models/utils/decimal";
import {
  AMZN_ID,
  OPTION_ID,
  OPTION_OSI,
  OPTION_MIX_ID,
  OPTION_X10_ID,
  PORTFOLIO_ID,
  USD_ID,
  startMockOptionBroker,
  type MockOptionBroker,
  NO_PRICE,
} from "../../tests/e2e/fixtures/mock-option-broker";

const { TransactionProto } = transaction_pkg;
const { TransactionTypeProto } = transaction_type_pkg;
const { PositionEffectProto } = position_effect_pkg;
const { FieldProto } = field_pkg;
const { PriceTypeProto } = price_type_pkg;
const { CreateTransactionRequestProto } = create_request_pkg;
const { PositionTypeProto } = position_pkg;

const CLOSED_PORT = "127.0.0.1:1";

let broker: MockOptionBroker;
let actions: Record<string, (event: any) => Promise<any>>;
let choicesGet: (event: any) => Promise<Response>;
let brokerUrl: string;
let NO_REPLY_TO_RECORD: string;

beforeAll(async () => {
  broker = await startMockOptionBroker();
  process.env.BROKER_HOST = broker.address;
  process.env.LEDGER_SERVICE_HOST = "127.0.0.1";
  process.env.LEDGER_SERVICE_PORT = "1";
  process.env.API_URL = `http://${CLOSED_PORT}`;
  // After the env: $lib/grpc-auth reads BROKER_HOST when it loads.
  ({ actions } = await import(
    "../routes/(authenticated)/data/transactions/+page.server"
  ));
  ({ GET: choicesGet } = (await import(
    "../routes/(authenticated)/data/transactions/option-choices/+server"
  )) as any);
  ({ NO_REPLY_TO_RECORD } = await import("$lib/server/optionEvents"));
  brokerUrl = (await import("$lib/grpc-auth")).getBrokerURL();
});

afterAll(async () => {
  await broker?.close();
});

beforeEach(() => {
  broker.reset();
});

type Fields = Record<string, string>;

const BASE: Fields = {
  portfolioId: PORTFOLIO_ID,
  optionSecurityId: OPTION_ID,
  tradeDate: "2026-10-15",
  settlementDate: "2026-10-16",
};

async function post(
  action: "previewOptionEvent" | "recordOptionEvent",
  fields: Fields
) {
  const body = new FormData();
  for (const [k, v] of Object.entries({ ...BASE, ...fields })) body.set(k, v);
  const request = new Request(`http://localhost/data/transactions?/${action}`, {
    method: "POST",
    body,
  });
  const result = await actions[action]({
    request,
    locals: { user: { apiKey: "test-key" }, session: null },
  });
  // fail() gives an ActionFailure ({ status, data }); success the data.
  return "status" in result && "data" in result
    ? { status: result.status, ...result.data }
    : { status: 200, ...result };
}

/** The transaction the broker booked, from the one CreateOrUpdate. */
async function recorded(fields: Fields): Promise<TransactionProtoType> {
  const result = await post("recordOptionEvent", fields);
  expect(result.status, JSON.stringify(result)).toBe(200);
  expect(result.optionEvent.ok).toBe(true);
  const created = broker.created();
  expect(created).toHaveLength(1);
  return created[0];
}

const rpcs = () => broker.log.map((r) => r.rpc);
const children = (tx: TransactionProtoType) => tx.getChildtransactionsList();
const qty = (tx: TransactionProtoType) =>
  toDecimalJs(decodeDecimal(tx.getQuantity()!));

describe("write and buy-back (metrics 1 and 5)", () => {
  test("write: SELL, position_effect OPEN, one cash child of 142 for 1 contract at 1.42", async () => {
    const tx = await recorded({
      kind: "WRITE",
      contracts: "1",
      premium: "1.42",
    });
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.SELL);
    expect(tx.getPositionEffect()).toBe(PositionEffectProto.OPEN);
    expect(qty(tx).eq(1)).toBe(true);
    expect(children(tx)).toHaveLength(1);
    const cash = new Transaction(children(tx)[0]);
    expect(cash.isCashSecurity()).toBe(true);
    expect(cash.getSecurity().getID().toString()).toBe(USD_ID);
    expect(cash.getQuantity().eq(142)).toBe(true);
  });

  test("the multiplier comes from the option: 1 contract at 1.42 with multiplier 10 is 14.2", async () => {
    const tx = await recorded({
      kind: "WRITE",
      contracts: "1",
      premium: "1.42",
      optionSecurityId: OPTION_X10_ID,
    });
    const cash = new Transaction(children(tx)[0]);
    expect(cash.getQuantity().eq("14.2")).toBe(true);
  });

  test("buy-back: BUY with position_effect CLOSE", async () => {
    const tx = await recorded({
      kind: "BUY_BACK",
      contracts: "1",
      premium: "0.55",
    });
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.BUY);
    expect(tx.getPositionEffect()).toBe(PositionEffectProto.CLOSE);
    expect(children(tx)).toHaveLength(1);
    expect(new Transaction(children(tx)[0]).getQuantity().eq(55)).toBe(true);
  });

  test("expiry: OPTION_EXPIRY with no children", async () => {
    const tx = await recorded({
      kind: "EXPIRY",
      contracts: "1",
      tradeDate: "2026-10-16",
    });
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.OPTION_EXPIRY);
    expect(children(tx)).toHaveLength(0);
  });
});

/**
 * The premium the page must use: premiumBasisAdjustment's absolute amount
 * for each opening trade closed, as [the trade's full premium (price x 100
 * x its contracts), its contracts, those closed before, those closed now].
 */
function premiumOf(...trades: [number, number, number, number][]): Decimal {
  return trades.reduce(
    (total, [premium, contracts, closedBefore, closing]) =>
      total.plus(
        premiumBasisAdjustment(
          true,
          new Decimal(premium),
          contracts,
          closedBefore,
          closing
        ).abs()
      ),
    new Decimal(0)
  );
}

/** OPTION_ID's written calls closed oldest first, 1 contract each. */
const WRITTEN: [number, number, number, number][] = [
  [100, 1, 0, 1],
  [120, 1, 0, 1],
  [142, 1, 0, 1],
  [150, 1, 0, 1],
];

/**
 * The LM-690 builder's children for the captured parent's own input: the
 * parent without children and with `contracts`, the mock's AMZN and USD.
 */
async function builderChildren(
  captured: TransactionProtoType,
  contracts: number,
  premium: Decimal
): Promise<TransactionProtoType[]> {
  const parent = TransactionProto.deserializeBinary(captured.serializeBinary());
  parent.setChildtransactionsList([]);
  parent.setQuantity(encodeDecimal(parseDecimalString(String(contracts))));
  const wrapped = new Transaction(parent);
  const [amzn, usd] = await securities([AMZN_ID, USD_ID]);
  buildExerciseChildren(wrapped, amzn, premium, contracts, 0, usd);
  return wrapped.proto.getChildtransactionsList();
}

/** The securities as the mock serves them, through the page's own lookup. */
async function securities(ids: string[]): Promise<Security[]> {
  const { fetchSecurityVersion } = await import("$lib/security");
  return Promise.all(
    ids.map(async (id) =>
      Security.create((await fetchSecurityVersion(id, "test-key"))!.proto)
    )
  );
}

/** A child without the fields the builder fills at random (uuids). */
function normalised(child: TransactionProtoType) {
  const copy = TransactionProto.deserializeBinary(child.serializeBinary());
  copy.clearUuid();
  copy.getPrice()?.clearUuid();
  copy.clearAsOf();
  copy.getPrice()?.clearAsOf();
  return copy.toObject();
}

describe("exercise and assignment (metrics 2 and 4)", () => {
  // An exercise closes a held lot: OPTION_MIX_ID's 2 bought at 3.00.
  for (const [kind, optionSecurityId, premium] of [
    ["EXERCISE", OPTION_MIX_ID, premiumOf([600, 2, 0, 1])],
    ["ASSIGNMENT", OPTION_ID, premiumOf(WRITTEN[0])],
  ] as const) {
    test(`${kind.toLowerCase()}: children equal the LM-690 builder's output, stock then cash, none negative`, async () => {
      const tx = await recorded({ kind, contracts: "1", optionSecurityId });
      expect(tx.getTransactionType()).toBe(
        kind === "EXERCISE"
          ? TransactionTypeProto.OPTION_EXERCISE
          : TransactionTypeProto.OPTION_ASSIGNMENT
      );
      const sent = children(tx);
      expect(sent).toHaveLength(2);
      for (const child of sent) expect(qty(child).isNegative()).toBe(false);
      const expected = await builderChildren(tx, 1, premium);
      expect(sent.map(normalised)).toEqual(expected.map(normalised));
    });
  }

  test("a partial assignment of 2 of 3 calls written at 1.00, 1.20 and 1.42 sends quantity 2 and a premium adjustment of 220", async () => {
    const tx = await recorded({ kind: "ASSIGNMENT", contracts: "2" });
    expect(qty(tx).eq(2)).toBe(true);
    const sent = children(tx);
    expect(sent).toHaveLength(2);
    const stock = new Transaction(sent[0]);
    expect(stock.getSecurity().getID().toString()).toBe(AMZN_ID);
    expect(stock.getPremiumBasisAdjustment()!.eq(220)).toBe(true);
    expect(sent.map(normalised)).toEqual(
      (await builderChildren(tx, 2, premiumOf(...WRITTEN.slice(0, 2)))).map(
        normalised
      )
    );
    expect(sent.map(normalised)).not.toEqual(
      (await builderChildren(tx, 3, premiumOf(...WRITTEN.slice(0, 3)))).map(
        normalised
      )
    );
  });

  test("a lot opened after the trade date adds nothing: 3 of the 4 lots are open on 2026-10-15", async () => {
    // The 1.50 lot opened on 2026-10-20: on 2026-10-15 only 3 are open.
    const early = await post("recordOptionEvent", {
      kind: "ASSIGNMENT",
      contracts: "4",
    });
    expect(early.optionEvent).toMatchObject({
      ok: false,
      refusal: "3 contracts open",
    });
    expect(rpcs()).not.toContain("CreateOrUpdate");

    // On 2026-10-21 all 4 are open, and the 1.50 lot's premium counts.
    broker.reset();
    const late = { tradeDate: "2026-10-21", settlementDate: "2026-10-22" };
    const tx = await recorded({ kind: "ASSIGNMENT", contracts: "4", ...late });
    const stock = new Transaction(children(tx)[0]);
    expect(stock.getPremiumBasisAdjustment()!.eq(512)).toBe(true);
    expect(children(tx).map(normalised)).toEqual(
      (await builderChildren(tx, 4, premiumOf(...WRITTEN))).map(normalised)
    );
  });

  test("lot prices come from the opening trades, and the TAX_LOT query asks for no PRICE", async () => {
    await recorded({ kind: "ASSIGNMENT", contracts: "2" });
    const lotQuery = broker.log.find(
      (r) =>
        r.rpc === "Position/Search" &&
        r.request.getPositionType() === PositionTypeProto.TAX_LOT
    );
    expect(lotQuery?.request.getFieldsList()).toEqual([
      FieldProto.TAX_LOT_OPEN_DATE,
    ]);
    expect(rpcs()).toContain("Transaction/Search");
  });

  test("two writes on one date, partly closed: the contracts still open are the later trade's", async () => {
    // 2026-09-10: 2 at 1.10 then 3 at 1.30; a buy-back closed 3, so the 2
    // open are 1.30s with 1 of that trade closed before; then 1 at 1.60.
    const tx = await recorded({
      kind: "ASSIGNMENT",
      contracts: "3",
      optionSecurityId: OPTION_MIX_ID,
    });
    const premium = premiumOf([390, 3, 1, 2], [160, 1, 0, 1]);
    expect(premium.eq(420)).toBe(true);
    const stock = new Transaction(children(tx)[0]);
    expect(stock.getPremiumBasisAdjustment()!.eq(420)).toBe(true);
    expect(children(tx).map(normalised)).toEqual(
      (await builderChildren(tx, 3, premium)).map(normalised)
    );
  });

  test("a long and a short lot open together: an exercise closes only the long, an assignment only the short", async () => {
    const mix = { optionSecurityId: OPTION_MIX_ID };
    const tx = await recorded({ kind: "EXERCISE", contracts: "2", ...mix });
    const stock = new Transaction(children(tx)[0]);
    expect(stock.getPremiumBasisAdjustment()!.eq(600)).toBe(true);
    expect(children(tx).map(normalised)).toEqual(
      (await builderChildren(tx, 2, premiumOf([600, 2, 0, 2]))).map(normalised)
    );

    broker.reset();
    const exercise = await post("recordOptionEvent", {
      kind: "EXERCISE",
      contracts: "3",
      ...mix,
    });
    expect(exercise.optionEvent).toMatchObject({
      ok: false,
      source: "input",
      refusal: "2 contracts open",
    });
    const assignment = await post("recordOptionEvent", {
      kind: "ASSIGNMENT",
      contracts: "4",
      ...mix,
    });
    expect(assignment.optionEvent).toMatchObject({
      ok: false,
      source: "input",
      refusal: "3 contracts open",
    });
    expect(rpcs()).not.toContain("CreateOrUpdate");
  });

  test("closing more contracts than are open sends nothing and says how many are open", async () => {
    const result = await post("recordOptionEvent", {
      kind: "ASSIGNMENT",
      contracts: "4",
    });
    expect(result.status).toBe(400);
    expect(result.optionEvent).toMatchObject({
      ok: false,
      source: "input",
      refusal: "3 contracts open",
    });
    expect(rpcs()).not.toContain("Validate");
    expect(rpcs()).not.toContain("CreateOrUpdate");
  });
});

describe("a broker refusal (metric 3)", () => {
  const MESSAGE =
    'Uncovered call: 1 contract(s) <AMZN>  needs 100 shares & none held "now".';

  test("the preview fails with the server's message word for word, after one request", async () => {
    broker.refusal = MESSAGE;
    const result = await post("previewOptionEvent", {
      kind: "WRITE",
      contracts: "1",
      premium: "1.42",
    });
    expect(result.status).toBe(422);
    expect(result.optionEvent).toMatchObject({
      ok: false,
      source: "server",
      refusal: MESSAGE,
    });
    expect(rpcs().filter((r) => r === "Validate")).toHaveLength(1);
    expect(rpcs()).not.toContain("CreateOrUpdate");
  });

  test("a clean preview shows the built rows and books nothing", async () => {
    const result = await post("previewOptionEvent", {
      kind: "WRITE",
      contracts: "1",
      premium: "1.42",
    });
    expect(result.status).toBe(200);
    expect(result.optionEvent.rows).toMatchObject([
      {
        role: "PARENT",
        transactionType: "SELL",
        positionEffect: "OPEN",
        quantity: "1",
      },
      { role: "CASH", transactionType: "DEPOSIT", security: "USD" },
    ]);
    expect(new Decimal(result.optionEvent.rows[1].cashAmount).eq(142)).toBe(
      true
    );
    expect(rpcs()).toContain("Validate");
    expect(rpcs()).not.toContain("CreateOrUpdate");
  });
});

describe("no reply to Record", () => {
  for (const [name, code] of [
    ["UNAVAILABLE", 14],
    ["DEADLINE_EXCEEDED", 4],
  ] as const) {
    test(`${name}: says the event may have been recorded, never a refusal`, async () => {
      broker.createError = { code, details: "Connection dropped" };
      const result = await post("recordOptionEvent", {
        kind: "WRITE",
        contracts: "1",
        premium: "1.42",
      });
      expect(result.status).toBe(502);
      expect(result.optionEvent).toEqual({
        mode: "record",
        ok: false,
        source: "no-reply",
        refusal:
          "No reply from the server. This event may have been recorded: check the transactions list before trying again.",
        status: 502,
      });
      expect(result.optionEvent.refusal).toBe(NO_REPLY_TO_RECORD);
      expect(rpcs().filter((r) => r === "CreateOrUpdate")).toHaveLength(1);
    });
  }

  test("a refusal from Record is still the server's message as sent", async () => {
    broker.createError = { code: 9, details: "Lot mismatch: 2 open" };
    const result = await post("recordOptionEvent", {
      kind: "WRITE",
      contracts: "1",
      premium: "1.42",
    });
    expect(result.status).toBe(422);
    expect(result.optionEvent).toMatchObject({
      source: "server",
      refusal: "Lot mismatch: 2 open",
    });
  });
});

describe("the option pickers (./option-choices)", () => {
  async function choices(query: string, apiKey: string | null = "test-key") {
    const response = await choicesGet({
      url: new URL(
        `http://localhost/data/transactions/option-choices?${query}`
      ),
      locals: { user: apiKey ? { apiKey } : null, session: null },
    });
    return { status: response.status, body: await response.json() };
  }

  test("a portfolio lists its open option positions, side and count as held, no stock", async () => {
    const { status, body } = await choices(`portfolioId=${PORTFOLIO_ID}`);
    expect(status).toBe(200);
    expect(body.choices).toEqual([
      {
        id: OPTION_ID,
        label: `${OPTION_OSI} · Call 265 · 2026-10-16`,
        strike: "265",
        side: "short",
        open: "4",
      },
    ]);
    expect(rpcs()).toEqual(["Position/Search"]);
  });

  test("an OSI symbol finds the option by US-471's OSI search", async () => {
    const { status, body } = await choices(
      `osi=${encodeURIComponent(OPTION_OSI)}`
    );
    expect(status).toBe(200);
    expect(body.choices).toEqual([
      {
        id: OPTION_ID,
        label: `${OPTION_OSI} · Call 265 · 2026-10-16`,
        strike: "265",
        side: null,
        open: "",
      },
    ]);
  });

  test("an unknown OSI symbol finds nothing; no key is a 401", async () => {
    expect((await choices("osi=NOPE")).body.choices).toEqual([]);
    expect((await choices(`portfolioId=${PORTFOLIO_ID}`, null)).status).toBe(
      401
    );
  });
});

describe("US-484: the event parent's price", () => {
  for (const [kind, fields] of [
    ["EXERCISE", { optionSecurityId: OPTION_MIX_ID }],
    ["ASSIGNMENT", {}],
    ["EXPIRY", { tradeDate: "2026-10-16" }],
  ] as const) {
    test(`${kind.toLowerCase()}: the parent carries price 0, ABSOLUTE, the option as its security`, async () => {
      const tx = await recorded({ kind, contracts: "1", ...fields });
      expect(tx.hasPrice()).toBe(true);
      const price = tx.getPrice()!;
      expect(toDecimalJs(decodeDecimal(price.getPrice()!)).eq(0)).toBe(true);
      expect(price.getPriceType()).toBe(PriceTypeProto.ABSOLUTE);
      expect(price.getIsLink()).toBe(false);
      expect(new Security(price.getSecurity()!).getID().toString()).toBe(
        fields.optionSecurityId ?? OPTION_ID
      );
      for (const child of children(tx)) expect(child.hasPrice()).toBe(true);
    });
  }

  test("the preview shows the parent's price as blank (rendered —), not 0", async () => {
    const result = await post("previewOptionEvent", {
      kind: "EXPIRY",
      contracts: "1",
      tradeDate: "2026-10-16",
    });
    expect(result.status).toBe(200);
    expect(result.optionEvent.rows).toMatchObject([
      { role: "PARENT", transactionType: "OPTION_EXPIRY", price: "" },
    ]);
  });
});

describe("US-484: an expiry dated before the option's expiry date", () => {
  test("dated the day before, it is refused naming the date, and nothing is sent", async () => {
    for (const action of ["previewOptionEvent", "recordOptionEvent"] as const) {
      broker.reset();
      const result = await post(action, {
        kind: "EXPIRY",
        contracts: "1",
        tradeDate: "2026-10-15",
      });
      expect(result.status).toBe(400);
      expect(result.optionEvent.ok).toBe(false);
      expect(result.optionEvent.refusal).toBe(
        "An expiry can't be dated before the option's expiry date, 2026-10-16"
      );
      expect(rpcs()).not.toContain("Validate");
      expect(rpcs()).not.toContain("CreateOrUpdate");
    }
  });

  test("dated on the expiry date, it is accepted", async () => {
    const tx = await recorded({
      kind: "EXPIRY",
      contracts: "1",
      tradeDate: "2026-10-16",
    });
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.OPTION_EXPIRY);
  });
});

describe("US-484: the mock broker refuses a transaction with no price, as the ledger does", () => {
  const client = () =>
    new TransactionClient(broker.address, grpc.credentials.createInsecure());
  const request = (tx: TransactionProtoType) =>
    new CreateTransactionRequestProto().setCreateTransactionInput(tx);
  const unpricedParent = () =>
    new TransactionProto()
      .setTransactionType(TransactionTypeProto.OPTION_EXPIRY)
      .setQuantity(encodeDecimal(parseDecimalString("1")));

  test("Validate answers with the ledger's message", async () => {
    const summary: any = await new Promise((done, fail) =>
      client().validateCreateOrUpdate(request(unpricedParent()), (e, r) =>
        e ? fail(e) : done(r)
      )
    );
    expect(
      summary
        .getErrorsList()
        .map((e: any) => e.getDetail()?.getMessageForUser())
    ).toEqual([NO_PRICE]);
    expect(NO_PRICE).toBe("price is required for transaction creation");
  });

  test("CreateOrUpdate fails INVALID_ARGUMENT, for an unpriced parent or child", async () => {
    const priced = (
      await recorded({
        kind: "WRITE",
        contracts: "1",
        premium: "1.42",
      })
    ).cloneMessage() as TransactionProtoType;
    priced.getChildtransactionsList()[0].clearPrice();
    for (const tx of [unpricedParent(), priced]) {
      const error: any = await new Promise((done) =>
        client().createOrUpdate(request(tx), (e) => done(e))
      );
      expect(error?.code).toBe(grpc.status.INVALID_ARGUMENT);
      expect(error?.details).toBe(NO_PRICE);
    }
  });
});

describe("guardrails", () => {
  test("every call goes to the broker: the client target is BROKER_HOST", async () => {
    expect(brokerUrl).toBe(broker.address);
    await recorded({ kind: "WRITE", contracts: "1", premium: "1.42" });
  });

  test("only write and buy-back set position_effect; the others send what the builder made", async () => {
    const effects: Record<string, number> = {};
    for (const kind of [
      "WRITE",
      "BUY_BACK",
      "EXERCISE",
      "ASSIGNMENT",
      "EXPIRY",
    ]) {
      broker.reset();
      const tx = await recorded({
        kind,
        contracts: "1",
        premium: "1.00",
        // An exercise needs a held lot.
        ...(kind === "EXERCISE" ? { optionSecurityId: OPTION_MIX_ID } : {}),
        ...(kind === "EXPIRY" ? { tradeDate: "2026-10-16" } : {}),
      });
      effects[kind] = tx.getPositionEffect();
      for (const child of children(tx)) {
        expect(child.getPositionEffect()).toBe(
          PositionEffectProto.POSITION_EFFECT_UNSPECIFIED
        );
      }
    }
    expect(effects).toEqual({
      WRITE: PositionEffectProto.OPEN,
      BUY_BACK: PositionEffectProto.CLOSE,
      EXERCISE: PositionEffectProto.POSITION_EFFECT_UNSPECIFIED,
      ASSIGNMENT: PositionEffectProto.POSITION_EFFECT_UNSPECIFIED,
      EXPIRY: PositionEffectProto.POSITION_EFFECT_UNSPECIFIED,
    });
  });

  test("position_effect is set nowhere else in src/", () => {
    const root = resolve(__dirname, "..");
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) {
          if (path !== join(root, "tests")) walk(path);
        } else if (
          /PositionEffect|position_effect/.test(readFileSync(path, "utf8"))
        ) {
          hits.push(path.slice(root.length + 1));
        }
      }
    };
    walk(root);
    expect(hits).toEqual(["lib/server/optionEvents.ts"]);
  });
});
