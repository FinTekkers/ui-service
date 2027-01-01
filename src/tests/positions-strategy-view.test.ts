/**
 * US-428: the /data/positions strategy view (?view=strategy).
 *
 * The broker is mocked at PositionClient, so the page's load runs the real
 * FetchPosition and the request it sends is read back. No test reaches
 * 127.0.0.1:8082 or 8085.
 *
 * - Choosing Strategy in the View control reloads with view=strategy;
 *   choosing Security removes it (metric 4, R9).
 * - In the strategy view the rows sit under one heading per strategy, plus
 *   one "Unassigned" for blank and missing values, and each position
 *   appears exactly once, non-adjacent rows included (metric 4, R10).
 * - With no view, or any other value, the request has no STRATEGY, no group
 *   headings render, and the columns are the same (guardrail 3, R11).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  responses: [] as any[],
  goto: vi.fn(),
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));

vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: async () => [],
}));

vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/position-service/position_service_grpc_pb.js",
  () => ({
    PositionClient: class {
      search(request: any) {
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
      }
    },
  })
);

import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import positionPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_pb.js";
import positionUtilPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/position_util_pb.js";
import responsePkg from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js";
import { toDecimalProto } from "$lib/decimal";
import { groupByStrategy } from "$lib/strategyView";
import { load } from "../routes/(authenticated)/data/positions/+page.server";
import PositionsPage from "../routes/(authenticated)/data/positions/+page.svelte";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const { PositionProto } = positionPkg;
const { FieldMapEntry, MeasureMapEntry } = positionUtilPkg;
const { QueryPositionResponseProto } = responsePkg;

// Alpha's rows are not next to each other; "Cash" has a blank strategy and
// "TBIL" none at all.
const BOOK: [string, string | null][] = [
  ["AAPL", "Alpha"],
  ["UST 2Y", "Beta"],
  ["MSFT", "Alpha"],
  ["GLD", "Gamma"],
  ["Cash", ""],
  ["TBIL", null],
];

function position(description: string, strategy: string | null, qty: string) {
  const fields = [
    new FieldMapEntry()
      .setField(FieldProto.SECURITY_DESCRIPTION)
      .setStringValue(description),
  ];
  if (strategy !== null) {
    fields.push(
      new FieldMapEntry().setField(FieldProto.STRATEGY).setStringValue(strategy)
    );
  }
  return new PositionProto()
    .setFieldsList(fields)
    .setMeasuresList([
      new MeasureMapEntry()
        .setMeasure(MeasureProto.DIRECTED_QUANTITY)
        .setMeasureDecimalValue(toDecimalProto(qty)),
    ]);
}

function pageUrl(params: Record<string, string> = {}): string {
  const qs = new URLSearchParams({
    fields: "SECURITY_DESCRIPTION",
    measures: "DIRECTED_QUANTITY",
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
    ...params,
  });
  return `/data/positions?${qs}`;
}

async function renderAt(path: string) {
  window.history.replaceState({}, "", path);
  const data = await load({
    locals: { user: { apiKey: "key" } },
    request: { url: `http://localhost${path}` },
  } as any);
  // US-522: SvelteKit merges the layout load ({ user, navName })
  // into page data at runtime; the hand-rolled load() above omits it.
  render(PositionsPage, { props: { data: { ...data, navName: null } } });
  return data;
}

function cellText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Each table's body rows' first cells, without the total row. */
function descriptionsByTable(): string[][] {
  return screen.getAllByRole("table").map((table) =>
    Array.from(table.querySelectorAll("tbody tr"))
      .map((tr) => cellText(tr.querySelector("td")!))
      .filter((text) => text !== "Portfolio Total")
  );
}

function headers(table: HTMLElement): string[] {
  return Array.from(table.querySelectorAll("thead th")).map(cellText);
}

/** The cards' titles with their counts: "Results N positions" in the
 * default view, each strategy's in the strategy view. The count sits beside
 * the heading, not inside it, so the head is read whole. */
function gridTitles(): string[] {
  return Array.from(document.querySelectorAll(".pro-card-head")).map((head) => {
    const title = cellText(head.querySelector("h2")!);
    const count = head.querySelector(".pro-card-count");
    return count ? `${title} ${cellText(count)}` : title;
  });
}

/** The FieldProto values of the request sent. */
const sentFields = () => mocks.sent.at(-1).getFieldsList();

beforeEach(() => {
  mocks.sent.length = 0;
  mocks.goto.mockReset();
  mocks.responses = [
    new QueryPositionResponseProto().setPositionsList(
      BOOK.map(([d, s], i) => position(d, s, `${i + 1}.50`))
    ),
  ];
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("choosing the view (metric 4)", () => {
  test("Security is pressed by default; choosing Strategy reloads with view=strategy", async () => {
    await renderAt(pageUrl());
    const security = screen.getByRole("button", { name: "Security" });
    const strategy = screen.getByRole("button", { name: "Strategy" });
    expect(security.getAttribute("aria-pressed")).toBe("true");
    expect(strategy.getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("group", { name: "View" }).contains(strategy)).toBe(
      true
    );

    await fireEvent.click(strategy);

    expect(mocks.goto).toHaveBeenCalledTimes(1);
    const [target, opts] = mocks.goto.mock.calls[0];
    const params = new URL(target, "http://localhost").searchParams;
    expect(params.get("view")).toBe("strategy");
    expect(params.get("fields")).toBe("SECURITY_DESCRIPTION");
    expect(opts).toEqual({ invalidateAll: true });
  });

  test("choosing Security in the strategy view removes the param", async () => {
    await renderAt(pageUrl({ view: "strategy" }));
    expect(
      screen
        .getByRole("button", { name: "Strategy" })
        .getAttribute("aria-pressed")
    ).toBe("true");

    await fireEvent.click(screen.getByRole("button", { name: "Security" }));

    const params = new URL(mocks.goto.mock.calls[0][0], "http://localhost")
      .searchParams;
    expect(params.has("view")).toBe(false);
    expect(params.get("measures")).toBe("DIRECTED_QUANTITY");
  });

  test("choosing the view already shown does nothing", async () => {
    await renderAt(pageUrl());
    await fireEvent.click(screen.getByRole("button", { name: "Security" }));
    expect(mocks.goto).not.toHaveBeenCalled();
  });
});

describe("the strategy view (metric 4)", () => {
  test("the request also asks for STRATEGY", async () => {
    await renderAt(pageUrl({ view: "strategy" }));
    expect(sentFields()).toEqual([
      FieldProto.SECURITY_DESCRIPTION,
      FieldProto.STRATEGY,
    ]);
  });

  test("one titled grid per strategy plus Unassigned; every position exactly once", async () => {
    await renderAt(pageUrl({ view: "strategy" }));
    expect(gridTitles()).toEqual([
      "Alpha 2 positions",
      "Beta 1 position",
      "Gamma 1 position",
      "Unassigned 2 positions",
    ]);
    const groups = descriptionsByTable();
    expect(groups).toEqual([
      ["AAPL", "MSFT"],
      ["UST 2Y"],
      ["GLD"],
      ["Cash", "TBIL"],
    ]);
    const all = groups.flat();
    expect(all).toHaveLength(BOOK.length);
    expect(new Set(all)).toEqual(new Set(BOOK.map(([d]) => d)));
  });

  test("the groups have today's columns: STRATEGY is requested, not shown", async () => {
    await renderAt(pageUrl());
    const today = headers(screen.getByRole("table"));
    cleanup();
    await renderAt(pageUrl({ view: "strategy" }));
    for (const table of screen.getAllByRole("table")) {
      expect(headers(table)).toEqual(today);
    }
  });

  test("STRATEGY already among the fields is not sent twice", async () => {
    await renderAt(
      pageUrl({ fields: "STRATEGY,SECURITY_DESCRIPTION", view: "strategy" })
    );
    expect(sentFields()).toEqual([
      FieldProto.STRATEGY,
      FieldProto.SECURITY_DESCRIPTION,
    ]);
  });
});

describe("the default view is unchanged (guardrail 3)", () => {
  test.each([
    ["no view param", {}],
    ["view=foo", { view: "foo" }],
  ])(
    "%s: no STRATEGY requested, no group headings, one table",
    async (_n, extra) => {
      const data = await renderAt(pageUrl(extra));
      expect(sentFields()).toEqual([FieldProto.SECURITY_DESCRIPTION]);
      expect(data.view).toBeNull();
      // US-523: the results card reads "Results N positions".
      expect(gridTitles()).toEqual(["Results 6 positions"]);
      expect(screen.getAllByRole("table")).toHaveLength(1);
      expect(descriptionsByTable()[0]).toEqual(BOOK.map(([d]) => d));
    }
  );
});

describe("groupByStrategy", () => {
  test("first-seen order, one group per value, blank and missing values Unassigned", () => {
    const rows = [
      { id: 1, s: "Beta" },
      { id: 2, s: null },
      { id: 3, s: "Alpha" },
      { id: 4, s: "  " },
      { id: 5, s: "Beta" },
      { id: 6 },
      { id: 7, s: "Alpha" },
    ];
    const groups = groupByStrategy(rows, "s");
    expect(groups.map((g) => [g.strategy, g.rows.map((r) => r.id)])).toEqual([
      ["Beta", [1, 5]],
      ["Unassigned", [2, 4, 6]],
      ["Alpha", [3, 7]],
    ]);
    expect(groups.flatMap((g) => g.rows)).toHaveLength(rows.length);
  });

  test("reads own keys only", () => {
    const row = Object.create({ s: "Inherited" });
    expect(groupByStrategy([row], "s")).toEqual([
      { strategy: "Unassigned", rows: [row] },
    ]);
  });
});
