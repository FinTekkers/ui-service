/**
 * US-405: /data/positions with live data shows P&L warnings, the price used
 * and realised P&L. Each test streams real ledger-models protos from a
 * stubbed PositionClient through the real load (FetchPosition,
 * searchPositions, elementsToReturn) and renders the real page, so no
 * backend is needed.
 *
 * - Metric 1: a NO_PRICE warning on PROFIT_LOSS is one badge naming
 *   PROFIT_LOSS; the cell is —, absent or an empty decimal, never 0.
 * - Metric 2: Price used on asks for PRICE and AS_OF and shows the price
 *   and its date in the grid's Price used column; off asks for neither.
 *   The PositionSelect control writes ?priceUsed=true.
 * - Metric 3: totals sum returned P&L only and say what they left out;
 *   the duration total stays.
 * - Metric 4: a closed TRANSACTION position shows its Realized P&L, with
 *   Hide zeros on too.
 * - Metric 5: request-level errors_or_warnings show once above the grid.
 * - Guardrails: no derived P&L % total; an all-absent P&L total is —.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  responses: [] as any[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));
vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: vi.fn().mockResolvedValue([]),
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js",
  () => ({
    PositionClient: vi.fn().mockImplementation(() => ({
      search: (request: any) => {
        mocks.sent.push(request);
        const handlers: Record<string, (arg?: any) => void> = {};
        const stream = {
          on(event: string, handler: (arg?: any) => void) {
            handlers[event] = handler;
            if (event === "end") {
              queueMicrotask(() => {
                for (const r of mocks.responses) handlers.data?.(r);
                handlers.end?.();
              });
            }
            return stream;
          },
        };
        return stream;
      },
    })),
  })
);

import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import positionPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import responsePkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import summaryPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/summary_pb.js";
import errorPkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/error_pb.js";
import messagePkg from "@fintekkers/ledger-models/node/fintekkers/requests/util/errors/message_pb.js";
import pricePkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_pb.js";
import priceSourcePkg from "@fintekkers/ledger-models/node/fintekkers/models/price/price_source_pb.js";
import localTimestampPkg from "@fintekkers/ledger-models/node/fintekkers/models/util/local_timestamp_pb.js";
import decimalPkg from "@fintekkers/ledger-models/node/fintekkers/models/util/decimal_value_pb.js";
import { Any } from "google-protobuf/google/protobuf/any_pb";
import { Timestamp } from "google-protobuf/google/protobuf/timestamp_pb";
import { toDecimalProto } from "$lib/decimal";
import { pnlTotals } from "$lib/pnlTotals";
import { resolveBusinessDate } from "$lib/filters/businessDate";
import { load } from "../routes/(authenticated)/data/positions/+page.server";
import PositionsPage from "../routes/(authenticated)/data/positions/+page.svelte";
import PositionSelect from "../components/widgets/PositionSelect.svelte";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const { PositionProto, PositionTypeProto, PositionViewProto } = positionPkg;
const { FieldMapEntry, MeasureMapEntry } = positionUtilPkg;
const { QueryPositionResponseProto } = responsePkg;
const { SummaryProto } = summaryPkg;
const { WarningProto, ErrorProto, ErrorCode } = errorPkg;
const { Message } = messagePkg;
const { PriceProto } = pricePkg;
const { PriceSourceProto } = priceSourcePkg;
const { LocalTimestampProto } = localTimestampPkg;
const { DecimalValueProto } = decimalPkg;

type Measures = Partial<Record<keyof typeof MeasureProto, string | null>>;

/** Midnight UTC of an ISO date. */
function localTimestamp(iso: string) {
  return new LocalTimestampProto()
    .setTimestamp(
      new Timestamp().setSeconds(Date.parse(`${iso}T00:00:00Z`) / 1000)
    )
    .setTimeZone("UTC");
}

function packed(field: number, message: any, typeName: string) {
  const any = new Any();
  any.pack(message.serializeBinary(), typeName);
  return new FieldMapEntry().setField(field).setFieldValuePacked(any);
}

/**
 * A position with a description and measures. A measure set to null is a
 * present but empty decimal; a measure left out is absent.
 */
function position(
  description: string,
  measures: Measures,
  opts: {
    warnings?: Array<[number, number]>;
    price?: { price: string; date: string };
  } = {}
) {
  const proto = new PositionProto()
    .setPositionView(PositionViewProto.DEFAULT_VIEW)
    .setPositionType(PositionTypeProto.TRANSACTION);
  proto.addFields(
    new FieldMapEntry()
      .setField(FieldProto.SECURITY_DESCRIPTION)
      .setStringValue(description)
  );
  for (const [name, value] of Object.entries(measures)) {
    proto.addMeasures(
      new MeasureMapEntry()
        .setMeasure(MeasureProto[name as keyof typeof MeasureProto])
        .setMeasureDecimalValue(
          value === null ? new DecimalValueProto() : toDecimalProto(value!)
        )
    );
  }
  if (opts.price) {
    proto.addFields(
      packed(
        FieldProto.PRICE,
        new PriceProto()
          .setPrice(toDecimalProto(opts.price.price))
          .setAsOf(localTimestamp(opts.price.date))
          .setPriceSource(PriceSourceProto.MARKET),
        "fintekkers.models.price.PriceProto"
      )
    );
    proto.addFields(
      packed(
        FieldProto.AS_OF,
        localTimestamp("2026-12-18"),
        "fintekkers.models.util.LocalTimestampProto"
      )
    );
  }
  for (const [code, measure] of opts.warnings ?? []) {
    proto.addWarnings(
      new WarningProto()
        .setCode(code as any)
        .setMeasure(measure as any)
        .setDetail(
          new Message().setMessageForUser(
            `No price at or before 2026-12-18 for ${description}.`
          )
        )
    );
  }
  return proto;
}

function response(positions: any[], warnings: string[] = []) {
  const r = new QueryPositionResponseProto().setPositionsList(positions);
  if (warnings.length > 0) {
    const summary = new SummaryProto();
    for (const text of warnings) {
      summary.addWarnings(
        new WarningProto()
          .setCode(ErrorCode.WARNING)
          .setDetail(new Message().setMessageForUser(text))
      );
    }
    r.setErrorsOrWarnings(summary);
  }
  return r;
}

function pageUrl(params: Record<string, string>): string {
  const qs = new URLSearchParams({
    fields: "SECURITY_DESCRIPTION",
    measures: "PROFIT_LOSS",
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
    ...params,
  });
  return `/data/positions?${qs}`;
}

/** Streams `responses`, loads `path` and renders the page with its data. */
async function renderAt(path: string, responses: any[]) {
  mocks.responses = responses;
  window.history.replaceState({}, "", path);
  const data: any = await load({
    locals: { user: { apiKey: "key" } },
    request: { url: `http://localhost${path}` },
  } as any);
  render(PositionsPage, { props: { data } });
  return data;
}

function cellText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

function headers(): string[] {
  return Array.from(screen.getByRole("table").querySelectorAll("thead th")).map(
    (th) => cellText(th).replace(/[↑↓]/g, "").trim()
  );
}

/** Body rows keyed by header; the Portfolio Total row included. */
function rowsByHeader(): Record<string, string>[] {
  const names = headers();
  return Array.from(screen.getByRole("table").querySelectorAll("tbody tr")).map(
    (tr) =>
      Object.fromEntries(
        Array.from(tr.querySelectorAll("td")).map((td, i) => [
          names[i],
          cellText(td),
        ])
      )
  );
}

function rowOf(description: string): Record<string, string> {
  const row = rowsByHeader().find(
    (r) => r["Security Description"] === description
  );
  if (!row) throw new Error(`no row ${description}`);
  return row;
}

function totalRow(): Record<string, string> {
  const row = rowsByHeader().find((r) =>
    r["Security Description"].startsWith("Portfolio Total")
  );
  if (!row) throw new Error("no Portfolio Total row");
  return row;
}

const sentFields = () => mocks.sent[0].getFieldsList() as number[];

beforeEach(() => {
  mocks.sent = [];
  mocks.responses = [];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState({}, "", "/");
});

describe("metric 1: warning badges and absent measures", () => {
  test("a NO_PRICE warning on PROFIT_LOSS is one badge naming PROFIT_LOSS; the cell is —", async () => {
    await renderAt(pageUrl({}), [
      response([
        position("UST 4.25% 2034", { PROFIT_LOSS: "6250.00" }),
        position(
          "TIPS 1.875% 2034",
          {},
          { warnings: [[ErrorCode.NO_PRICE, MeasureProto.PROFIT_LOSS]] }
        ),
      ]),
    ]);
    const badges = screen
      .getByRole("table")
      .querySelectorAll('.warning-badge[data-code="NO_PRICE"]');
    expect(badges).toHaveLength(1);
    expect(badges[0].textContent).toContain("PROFIT_LOSS");
    expect(badges[0].getAttribute("title")).toBe(
      "No price at or before 2026-12-18 for TIPS 1.875% 2034."
    );
    const tips = rowOf("TIPS 1.875% 2034");
    expect(tips["Unrealized P&L"]).toBe("—");
    expect(tips["Unrealized P&L"]).not.toMatch(/0/);
    expect(tips.Warnings).toBe(
      "NO_PRICE · PROFIT_LOSS: No price at or before 2026-12-18 for TIPS 1.875% 2034."
    );
    // No warnings panel on this page, so a badge is not a link.
    expect(badges[0].tagName).toBe("SPAN");
    expect(rowOf("UST 4.25% 2034").Warnings).toBe("");
  });

  test("a present but empty PROFIT_LOSS decimal renders —, not 0.00", async () => {
    await renderAt(pageUrl({ measures: "PROFIT_LOSS,MARKET_VALUE" }), [
      response([
        position("UST 4.25% 2034", {
          PROFIT_LOSS: null,
          MARKET_VALUE: null,
        }),
      ]),
    ]);
    const row = rowOf("UST 4.25% 2034");
    expect(row["Unrealized P&L"]).toBe("—");
    expect(row["Market Value"]).toBe("—");
    expect(document.body.textContent).not.toMatch(/\$0\.00|NaN/);
  });
});

describe("metric 2: Price used", () => {
  const book = () => [
    response([
      position(
        "UST 4.25% 2034",
        { PROFIT_LOSS: "6250.00" },
        { price: { price: "99.125", date: "2026-12-09" } }
      ),
    ]),
  ];

  test("on: PRICE and AS_OF are requested; the row shows the price and its date", async () => {
    const data = await renderAt(pageUrl({ priceUsed: "true" }), book());
    expect(sentFields()).toEqual([
      FieldProto.SECURITY_DESCRIPTION,
      FieldProto.PRICE,
      FieldProto.AS_OF,
    ]);
    // The grid's columns stay the user's choice, plus Price used.
    expect(data.requestData.fields).toEqual([FieldProto.SECURITY_DESCRIPTION]);
    expect(headers()).toEqual([
      "Security Description",
      "Unrealized P&L",
      "Price used",
    ]);
    expect(rowOf("UST 4.25% 2034")["Price used"]).toBe(
      "99.125 · 2026-12-09 · MARKET"
    );
  });

  test("off: neither PRICE nor AS_OF is requested, and no Price used column", async () => {
    await renderAt(pageUrl({}), book());
    expect(sentFields()).toEqual([FieldProto.SECURITY_DESCRIPTION]);
    expect(headers()).toEqual(["Security Description", "Unrealized P&L"]);
  });

  test("on with AS_OF already chosen: AS_OF is requested once", async () => {
    await renderAt(
      pageUrl({ priceUsed: "true", fields: "SECURITY_DESCRIPTION,AS_OF" }),
      book()
    );
    expect(sentFields()).toEqual([
      FieldProto.SECURITY_DESCRIPTION,
      FieldProto.AS_OF,
      FieldProto.PRICE,
    ]);
  });
});

describe("metric 2: the Price used control", () => {
  function stubLocation(search: string) {
    let href: string | undefined;
    const stub: any = { search, pathname: "/data/positions" };
    Object.defineProperty(stub, "href", {
      configurable: true,
      get: () => href ?? `http://localhost/data/positions${search}`,
      set: (v: string) => {
        href = v;
      },
    });
    vi.stubGlobal("location", stub);
    return () => new URL(href!, "http://localhost").searchParams;
  }

  const props = {
    businessDate: resolveBusinessDate(new URLSearchParams(), "2026-12-18"),
  };

  test("checking Price used and fetching writes priceUsed=true", async () => {
    const navigated = stubLocation("?fields=SECURITY_DESCRIPTION");
    render(PositionSelect, { props });
    const toggle = screen.getByLabelText("Price used") as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    await fireEvent.click(toggle);
    await fireEvent.click(screen.getByRole("button", { name: /Fetch/ }));
    expect(navigated().get("priceUsed")).toBe("true");
  });

  test("with it off, the URL has no priceUsed", async () => {
    const navigated = stubLocation("?fields=SECURITY_DESCRIPTION");
    render(PositionSelect, { props });
    await fireEvent.click(screen.getByRole("button", { name: /Fetch/ }));
    expect(navigated().has("priceUsed")).toBe(false);
  });
});

describe("metric 3: totals", () => {
  test("the P&L total sums the two returned values and names the one left out", async () => {
    await renderAt(pageUrl({}), [
      response([
        position("UST 4.25% 2034", { PROFIT_LOSS: "6250.00" }),
        position(
          "TIPS 1.875% 2034",
          {},
          { warnings: [[ErrorCode.NO_PRICE, MeasureProto.PROFIT_LOSS]] }
        ),
        position("FRN 2027", { PROFIT_LOSS: "225.00" }),
      ]),
    ]);
    const total = totalRow();
    expect(total["Unrealized P&L"]).toBe("$6,475.00");
    expect(total["Security Description"]).toContain("excludes 1");
    expect(total["Security Description"]).toContain("TIPS 1.875% 2034");
  });

  test("PROFIT_LOSS with MODIFIED_DURATION and MARKET_VALUE keeps the weighted duration total", async () => {
    await renderAt(
      pageUrl({ measures: "MARKET_VALUE,PROFIT_LOSS,MODIFIED_DURATION" }),
      [
        response([
          position("UST 2034", {
            MARKET_VALUE: "1000",
            PROFIT_LOSS: "10",
            MODIFIED_DURATION: "8",
          }),
          position("FRN 2027", {
            MARKET_VALUE: "3000",
            PROFIT_LOSS: "-5",
            MODIFIED_DURATION: "0.5",
          }),
        ]),
      ]
    );
    const total = totalRow();
    // (1000 × 8 + 3000 × 0.5) ÷ 4000
    expect(total["Modified Duration"]).toBe("2.3750");
    expect(total["Market Value"]).toBe("$4,000.00");
    expect(total["Unrealized P&L"]).toBe("$5.00");
  });

  test("a row with a market value but no P&L stays in the market value total, not the P&L total", async () => {
    await renderAt(pageUrl({ measures: "MARKET_VALUE,PROFIT_LOSS" }), [
      response([
        position("UST 2034", { MARKET_VALUE: "1000", PROFIT_LOSS: "10" }),
        position("SPY", { MARKET_VALUE: "-3000" }),
        position("TIPS 2034", {}),
      ]),
    ]);
    const total = totalRow();
    // The same market value total as the grid shows with look-through on.
    expect(total["Market Value"]).toBe("-$2,000.00");
    expect(total["Unrealized P&L"]).toBe("$10.00");
    expect(total["Security Description"]).toContain("excludes 2");
  });

  test("no row returned a market value: its total is —, not 0", async () => {
    await renderAt(pageUrl({ measures: "MARKET_VALUE,PROFIT_LOSS" }), [
      response([position("UST 2034", { PROFIT_LOSS: "10" })]),
    ]);
    expect(totalRow()["Market Value"]).toBe("—");
    expect(totalRow()["Unrealized P&L"]).toBe("$10.00");
  });

  test("pnlTotals: requireMarketValue true excludes a row missing only market value; false includes it", () => {
    const rows = [
      { label: "A", marketValue: "100", unrealised: "10", realised: null },
      { label: "B", marketValue: undefined, unrealised: "5", realised: null },
    ];
    const strict = pnlTotals(rows);
    expect(strict.unrealised).toBe(10);
    expect(strict.excludedLabels).toEqual(["B"]);
    const loose = pnlTotals(rows, { requireMarketValue: false });
    expect(loose.unrealised).toBe(15);
    expect(loose.excluded).toBe(0);
  });

  test("a PROFIT_LOSS-only request includes every row with a P&L, and shows no market value total", async () => {
    await renderAt(pageUrl({ measures: "PROFIT_LOSS,DIRECTED_QUANTITY" }), [
      response([
        position("UST 2034", { PROFIT_LOSS: "10", DIRECTED_QUANTITY: "5" }),
        position("FRN 2027", { PROFIT_LOSS: "-4", DIRECTED_QUANTITY: "2" }),
      ]),
    ]);
    const total = totalRow();
    expect(total["Unrealized P&L"]).toBe("$6.00");
    expect(total["Security Description"]).not.toContain("excludes");
    expect(headers()).not.toContain("Market Value");
  });
});

describe("metric 4: Realized P&L in the TRANSACTION view", () => {
  const book = () => [
    response([
      position("UST 4.25% 2034", {
        DIRECTED_QUANTITY: "1000000",
        PROFIT_LOSS: "6250.00",
        REALIZED_PROFIT_LOSS: "1875.00",
      }),
      position("UST 3.875% 2033", {
        DIRECTED_QUANTITY: "0",
        PROFIT_LOSS: "0",
        REALIZED_PROFIT_LOSS: "4312.50",
      }),
      position("USD cash", {
        DIRECTED_QUANTITY: "0",
        PROFIT_LOSS: "0",
        REALIZED_PROFIT_LOSS: "0",
      }),
    ]),
  ];
  const measures = "DIRECTED_QUANTITY,PROFIT_LOSS,REALIZED_PROFIT_LOSS";

  test("a closed position shows its returned value under Realized P&L", async () => {
    const data = await renderAt(pageUrl({ measures }), book());
    expect(headers()).toContain("Realized P&L");
    expect(rowOf("UST 3.875% 2033")["Realized P&L"]).toBe("$4,312.50");
    expect(data.error).toBeNull();
    expect(totalRow()["Realized P&L"]).toBe("$6,187.50");
  });

  test("with Hide zeros on, the closed row still shows; an all-zero row hides; absent never counts as zero", async () => {
    await renderAt(pageUrl({ measures, hideZeros: "true" }), [
      ...book(),
      response([
        position("GEHC", { DIRECTED_QUANTITY: "0", PROFIT_LOSS: "0" }),
      ]),
    ]);
    const shown = rowsByHeader().map((r) => r["Security Description"]);
    expect(shown).toContain("UST 3.875% 2033");
    expect(shown).not.toContain("USD cash");
    // GEHC's REALIZED_PROFIT_LOSS is absent: not zero, so the row stays.
    expect(shown).toContain("GEHC");
    expect(rowOf("GEHC")["Realized P&L"]).toBe("—");
  });
});

describe("metric 5: request-level warnings", () => {
  const texts = [
    "1 tax lot was skipped: its security has no issue date.",
    "Positions for 2026-12-19 were requested; 2026-12-18 is the latest business date.",
  ];

  test("two streamed responses with the same two warnings show each once, above the grid", async () => {
    await renderAt(pageUrl({}), [
      response([position("UST 2034", { PROFIT_LOSS: "10" })], texts),
      response([position("FRN 2027", { PROFIT_LOSS: "5" })], texts),
    ]);
    const banner = screen.getByRole("status");
    for (const text of texts) {
      expect(banner.textContent).toContain(text);
      expect(screen.getAllByText(text)).toHaveLength(1);
      expect(screen.getByRole("table").textContent).not.toContain(text);
    }
    // Above the grid.
    expect(
      banner.compareDocumentPosition(screen.getByRole("table")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  test("a response-level error text shows in the same banner", async () => {
    const r = response([position("UST 2034", { PROFIT_LOSS: "10" })]);
    const summary = new SummaryProto();
    summary.addErrors(
      new ErrorProto()
        .setCode(ErrorCode.WARNING)
        .setDetail(new Message().setMessageForUser("Partial results."))
    );
    r.setErrorsOrWarnings(summary);
    await renderAt(pageUrl({}), [r]);
    expect(screen.getByRole("status").textContent).toContain(
      "Partial results."
    );
  });

  test("no errors_or_warnings: no banner", async () => {
    await renderAt(pageUrl({}), [
      response([position("UST 2034", { PROFIT_LOSS: "10" })]),
    ]);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("guardrails", () => {
  test("the P&L % total is — and row cells show the returned value as-is", async () => {
    await renderAt(
      pageUrl({ measures: "MARKET_VALUE,PROFIT_LOSS,PROFIT_LOSS_PERCENT" }),
      [
        response([
          position("UST 2034", {
            MARKET_VALUE: "991250",
            PROFIT_LOSS: "6250",
            PROFIT_LOSS_PERCENT: "0.0063",
          }),
          position("FRN 2027", {
            MARKET_VALUE: "250100",
            PROFIT_LOSS: "225",
            PROFIT_LOSS_PERCENT: "0.0009",
          }),
        ]),
      ]
    );
    expect(rowOf("UST 2034")["P&L %"]).toBe("0.63%");
    expect(rowOf("FRN 2027")["P&L %"]).toBe("0.09%");
    expect(totalRow()["P&L %"]).toBe("—");
  });

  test("when all three positions lack PROFIT_LOSS the total is —, not 0, and excludes 3", async () => {
    await renderAt(pageUrl({}), [
      response([
        position("A", {}),
        position("B", { PROFIT_LOSS: null }),
        position("C", {}),
      ]),
    ]);
    const total = totalRow();
    expect(total["Unrealized P&L"]).toBe("—");
    expect(total["Security Description"]).toContain("excludes 3");
  });
});
