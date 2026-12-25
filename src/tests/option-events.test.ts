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
  OPTION_LOTS,
  OPTION_X10_ID,
  PORTFOLIO_ID,
  USD_ID,
  startMockOptionBroker,
  type MockOptionBroker,
} from "../../tests/e2e/fixtures/mock-option-broker";

const { TransactionProto } = transaction_pkg;
const { TransactionTypeProto } = transaction_type_pkg;
const { PositionEffectProto } = position_effect_pkg;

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
    const tx = await recorded({ kind: "EXPIRY", contracts: "1" });
    expect(tx.getTransactionType()).toBe(TransactionTypeProto.OPTION_EXPIRY);
    expect(children(tx)).toHaveLength(0);
  });
});

/**
 * The lots' premiums the page must use: price x multiplier x contracts, for
 * the lots open on the trade date, oldest first.
 */
function expectedPremium(closing: number, tradeDate = BASE.tradeDate): Decimal {
  const lots = OPTION_LOTS[OPTION_ID].filter(
    ([openDate]) => openDate <= tradeDate
  ).sort(([a], [b]) => a.localeCompare(b));
  let total = new Decimal(0);
  for (const [, price, quantity] of lots) {
    if (closing === 0) break;
    const open = Math.abs(Number(quantity));
    const take = Math.min(open, closing);
    const lotPremium = new Decimal(price).times(100).times(open);
    total = total.plus(
      premiumBasisAdjustment(true, lotPremium, open, 0, take).abs()
    );
    closing -= take;
  }
  return total;
}

/**
 * The LM-690 builder's children for the captured parent's own input: the
 * parent without children and with `contracts`, the mock's AMZN and USD.
 */
async function builderChildren(
  captured: TransactionProtoType,
  contracts: number,
  tradeDate = BASE.tradeDate
): Promise<TransactionProtoType[]> {
  const parent = TransactionProto.deserializeBinary(captured.serializeBinary());
  parent.setChildtransactionsList([]);
  parent.setQuantity(encodeDecimal(parseDecimalString(String(contracts))));
  const wrapped = new Transaction(parent);
  const [amzn, usd] = await securities([AMZN_ID, USD_ID]);
  buildExerciseChildren(
    wrapped,
    amzn,
    expectedPremium(contracts, tradeDate),
    contracts,
    0,
    usd
  );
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
  for (const kind of ["EXERCISE", "ASSIGNMENT"] as const) {
    test(`${kind.toLowerCase()}: children equal the LM-690 builder's output, stock then cash, none negative`, async () => {
      const tx = await recorded({ kind, contracts: "1" });
      expect(tx.getTransactionType()).toBe(
        kind === "EXERCISE"
          ? TransactionTypeProto.OPTION_EXERCISE
          : TransactionTypeProto.OPTION_ASSIGNMENT
      );
      const sent = children(tx);
      expect(sent).toHaveLength(2);
      for (const child of sent) expect(qty(child).isNegative()).toBe(false);
      const expected = await builderChildren(tx, 1);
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
      (await builderChildren(tx, 2)).map(normalised)
    );
    expect(sent.map(normalised)).not.toEqual(
      (await builderChildren(tx, 3)).map(normalised)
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
      (await builderChildren(tx, 4, late.tradeDate)).map(normalised)
    );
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
      const tx = await recorded({ kind, contracts: "1", premium: "1.00" });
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
