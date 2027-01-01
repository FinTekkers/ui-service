/**
 * US-472 metrics 2 and 3 on /data/positions: the catalog's option measures
 * (the greeks and DELTA_SHARES) as columns, from the position response
 * (ledger-service LS-330).
 *
 * The broker is mocked at PositionClient, so the page's load runs the real
 * FetchPosition and the request it sends is read back; the rows are the
 * options-us472 fixtures. No test reaches 127.0.0.1:8082 or 8085.
 *
 * - The short call's DELTA_SHARES is negative and the short put's positive,
 *   exactly as returned (metric 2).
 * - An absent measure shows the reason its warning names, never 0 or a
 *   blank (metric 3); an absent one with no warning, a fixed label.
 * - Each option header carries its catalog units; values print verbatim.
 * - "Option measures" adds every catalog option measure to the selection.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  sent: [] as any[],
  rows: [] as any[],
}));

vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: () => ({ url: "localhost:80", credentials: {} }),
}));

vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: async () => [],
}));

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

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
              queueMicrotask(async () => {
                const { QueryPositionResponseProto } = await import(
                  "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_response_pb.js"
                );
                const { LM } = await import("./helpers/us472LedgerModels");
                const { buildUs472Positions } = await import(
                  "./fixtures/options-us472"
                );
                handlers.data?.(
                  new QueryPositionResponseProto().setPositionsList(
                    buildUs472Positions(
                      mocks.rows,
                      request.getMeasuresList(),
                      LM
                    )
                  )
                );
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

import { load } from "../routes/(authenticated)/data/positions/+page.server";
import PositionsPage from "../routes/(authenticated)/data/positions/+page.svelte";
import { measureByName, optionMeasures } from "$lib/measureCatalog";
import { US472_LONG_DECIMAL, US472_POSITIONS } from "./fixtures/options-us472";

const OPTION_NAMES = optionMeasures().map((m) => m.name);

function pageUrl(): string {
  const qs = new URLSearchParams({
    fields: "SECURITY_DESCRIPTION",
    measures: ["DIRECTED_QUANTITY", ...OPTION_NAMES].join(","),
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
  });
  return `/data/positions?${qs}`;
}

async function renderPage() {
  const path = pageUrl();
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

function table(): HTMLTableElement {
  return screen.getByRole("table") as HTMLTableElement;
}

/** The column index of a measure's header, by its catalog label. */
function columnOf(measure: string): number {
  const label = measureByName(measure)!.display_name;
  const index = Array.from(table().querySelectorAll("thead th")).findIndex(
    (th) => cellText(th).startsWith(label)
  );
  if (index < 0) throw new Error(`no column ${label}`);
  return index;
}

function cell(description: string, measure: string): HTMLTableCellElement {
  const row = Array.from(table().querySelectorAll("tbody tr")).find((tr) =>
    cellText(tr.querySelector("td")!).startsWith(description)
  );
  if (!row) throw new Error(`no row ${description}`);
  return row.querySelectorAll("td")[columnOf(measure)] as HTMLTableCellElement;
}

const [SHORT_CALL, SHORT_PUT, NO_VOL] = US472_POSITIONS;

beforeEach(() => {
  mocks.sent.length = 0;
  mocks.rows = US472_POSITIONS;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState({}, "", "/");
});

describe("US-472: the catalog's option measures", () => {
  test("are the seven greeks and model figures plus DELTA_SHARES, from the catalog", () => {
    expect(OPTION_NAMES).toContain("DELTA_SHARES");
    for (const name of OPTION_NAMES) {
      expect(measureByName(name)!.applies_to).not.toContain("BOND");
    }
    expect(OPTION_NAMES).not.toContain("MARKET_VALUE");
  });

  test("the request carries every option measure", async () => {
    await renderPage();
    expect(mocks.sent.at(-1).getMeasuresList()).toEqual(
      expect.arrayContaining(
        OPTION_NAMES.map((n) => measureByName(n)!.enum_value)
      )
    );
  });

  test("each option header shows its catalog units", async () => {
    await renderPage();
    const headers = Array.from(table().querySelectorAll("thead th"));
    for (const name of OPTION_NAMES) {
      const entry = measureByName(name)!;
      const th = headers[columnOf(name)];
      expect(th.querySelector(".header-unit")?.textContent?.trim()).toBe(
        entry.units
      );
    }
    // Other headers are unchanged: no units line.
    expect(
      headers[columnOf("DIRECTED_QUANTITY")].querySelector(".header-unit")
    ).toBeNull();
  });
});

describe("US-472 metric 2: DELTA_SHARES as returned", () => {
  test("negative for the short call, positive for the short put", async () => {
    await renderPage();
    const call = cellText(cell(SHORT_CALL.description, "DELTA_SHARES"));
    const put = cellText(cell(SHORT_PUT.description, "DELTA_SHARES"));
    expect(call).toBe(SHORT_CALL.values.DELTA_SHARES);
    expect(call.startsWith("-")).toBe(true);
    expect(put).toBe(SHORT_PUT.values.DELTA_SHARES);
    expect(put).not.toContain("-");
  });

  test(`US-487: a long decimal (${US472_LONG_DECIMAL}) prints at most 4 decimals`, async () => {
    await renderPage();
    expect(cellText(cell(SHORT_CALL.description, "DELTA"))).toBe("0.1235");
  });
});

describe("US-472 metric 3: an absent measure shows its reason", () => {
  test("each greek and DELTA_SHARES of the no-volatility row names its reason", async () => {
    await renderPage();
    for (const warning of NO_VOL.warnings) {
      const td = cell(NO_VOL.description, warning.measure!);
      expect(td.querySelector(".absence-reason")).not.toBeNull();
      expect(cellText(td)).toBe(`${warning.message} ${warning.code}`);
      expect(cellText(td)).not.toBe("0");
      expect(cellText(td)).not.toBe("");
    }
  });

  test("an absent measure with no warning shows a fixed label, not a code", async () => {
    mocks.rows = [
      { ...SHORT_CALL, values: { DIRECTED_QUANTITY: "-5" }, warnings: [] },
    ];
    await renderPage();
    const td = cell(SHORT_CALL.description, "GAMMA");
    expect(cellText(td)).toBe("No reason returned");
    expect(td.querySelector("code")).toBeNull();
  });
});

describe("US-472: the Option measures button", () => {
  test("adds every catalog option measure to the selection, once", async () => {
    window.history.replaceState({}, "", "/data/positions");
    const data = await load({
      locals: { user: { apiKey: "key" } },
      request: { url: "http://localhost/data/positions" },
    } as any);
    // US-522: SvelteKit merges the layout load ({ user, navName })
    // into page data at runtime; the hand-rolled load() above omits it.
    render(PositionsPage, { props: { data: { ...data, navName: null } } });
    const button = screen.getByRole("button", { name: "Option measures" });
    await fireEvent.click(button);
    await fireEvent.click(button);
    const selected = Array.from(
      document.querySelectorAll("#measures-multiselect ~ * li, ul.selected li")
    ).map(cellText);
    for (const name of OPTION_NAMES) {
      const label = measureByName(name)!.display_name;
      expect(selected.filter((s) => s === label)).toHaveLength(1);
    }
  });
});
