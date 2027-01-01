/**
 * US-393: the /data/positions page with look-through.
 *
 * - Toggle off: the positions table renders exactly as before US-393 (the
 *   snapshot was taken from the page on main), with Hide zeros on and off,
 *   and there is no combine control or warning banner (metric 1).
 * - ?lookthrough=1: the load sends the flag on every path, the switch is on,
 *   DERIVED rows show "via SPY", and the cash & other and premium/discount
 *   lines render with the server's values (metric 2).
 * - The Market value total is the same on and off; the P&L total reads
 *   "n/a with look-through" (metric 3).
 * - Combine is off by default; clicking it shows one Apple row whose
 *   quantity is direct + via SPY, with no reload or new request (metric 4,
 *   guardrail 1). It needs the Security field.
 * - The server's warning text shows on the page (metric 5).
 * - Nothing shows NaN; absent measures show — (guardrail 2).
 * - package.json asks for ledger-models >= the LM-587 release (guardrail 4).
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  FetchPosition: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ FetchPosition: mocks.FetchPosition }));
vi.mock("$lib/portfolios", () => ({
  FetchPortfolioUniverse: vi.fn().mockResolvedValue([]),
}));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import fieldPkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measurePkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { load } from "../routes/(authenticated)/data/positions/+page.server";
import PositionsPage from "../routes/(authenticated)/data/positions/+page.svelte";
import { combineRows } from "$lib/positionLookthrough";

const { FieldProto } = fieldPkg;
const { MeasureProto } = measurePkg;
const DESC = FieldProto.SECURITY_DESCRIPTION;
const QTY = MeasureProto.DIRECTED_QUANTITY;
const MV = MeasureProto.MARKET_VALUE;
const PL = MeasureProto.PROFIT_LOSS;
const SEC = FieldProto.SECURITY;
const PORTFOLIO = FieldProto.PORTFOLIO_NAME;

const TODAY_FIELDS = "SECURITY_DESCRIPTION";
const MEASURES = "DIRECTED_QUANTITY,MARKET_VALUE,PROFIT_LOSS";

// Today's rows, as FetchPosition returns them with look-through off.
const OFF_ROWS = [
  { [DESC]: "AAPL", [QTY]: "50", [MV]: "12500.00", [PL]: "2100.00" },
  { [DESC]: "SPY", [QTY]: "100", [MV]: "60000.00", [PL]: "6300.00" },
  { [DESC]: "MSFT", [QTY]: "0", [MV]: "0", [PL]: "0" },
];

function pageUrl(params: Record<string, string>): string {
  const qs = new URLSearchParams({
    fields: TODAY_FIELDS,
    measures: MEASURES,
    positionView: "DEFAULT_VIEW",
    positionType: "TRANSACTION",
    ...params,
  });
  return `/data/positions?${qs}`;
}

// The same book with look-through on, as LS-261 returns it. SPY's
// 60,000.00 is its DERIVED lines plus cash & other plus premium/discount:
// 4,200.45 + 55,697.04 + 84.20 + 18.31. Look-through lines have no P&L.
const AAPL_KEY = "1b4e28ba-2fa1-41d2-883f-0016d3cca427";
const NVDA_KEY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const MSFT_KEY = "16fd2706-8baf-433b-82eb-8c7fada847da";
const ON_ROWS = [
  {
    [SEC]: "AAPL",
    [DESC]: "Apple Inc.",
    [QTY]: "50",
    [MV]: "12500.00",
    [PL]: "2100.00",
    _securityKey: AAPL_KEY,
    _lineKind: "DIRECT",
  },
  {
    [SEC]: "AAPL",
    [DESC]: "Apple Inc.",
    [QTY]: "16.80",
    [MV]: "4200.45",
    _securityKey: AAPL_KEY,
    _lineKind: "DERIVED",
    _via: "SPY",
  },
  {
    [SEC]: "NVDA",
    [DESC]: "NVIDIA Corp.",
    [QTY]: "301.07",
    [MV]: "55697.04",
    _securityKey: NVDA_KEY,
    _lineKind: "DERIVED",
    _via: "SPY",
  },
  { [MV]: "84.20", _lineKind: "CASH_AND_OTHER", _via: "SPY" },
  { [MV]: "18.31", _lineKind: "PREMIUM_DISCOUNT", _via: "SPY" },
  {
    [SEC]: "MSFT",
    [DESC]: "Microsoft Corp.",
    [QTY]: "0",
    [MV]: "0",
    [PL]: "0",
    _securityKey: MSFT_KEY,
  },
];
const ON_FIELDS = "SECURITY,SECURITY_DESCRIPTION";

function onUrl(extra: Record<string, string> = {}): string {
  return pageUrl({ fields: ON_FIELDS, lookthrough: "1", ...extra });
}

async function loadAt(path: string): Promise<any> {
  return load({
    locals: { user: { apiKey: "key" } },
    request: { url: `http://localhost${path}` },
  } as any);
}

/** Renders the page at `path` the way SvelteKit would: load, then page. */
async function renderAt(path: string, rows: any[]) {
  window.history.replaceState({}, "", path);
  mocks.FetchPosition.mockResolvedValue(rows);
  const data = await loadAt(path);
  render(PositionsPage, { props: { data } });
  return data;
}

/**
 * The table's markup without Svelte's style-hash classes (they change with
 * any CSS edit) and with whitespace collapsed: whitespace-only text between
 * tags is not rendered in a table.
 */
function tableMarkup(): string {
  return screen
    .getByRole("table")
    .outerHTML.replace(/\b(?:svelte|s)-[A-Za-z0-9_]{6,}\b/g, "")
    .replace(/\s+/g, " ")
    .replace(/> </g, "><")
    .replace(/ class="([^"]*)"/g, (_m, c: string) =>
      c.trim() ? ` class="${c.trim().replace(/ +/g, " ")}"` : ""
    );
}

function cellText(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

/** Body rows as cell texts; the Portfolio Total row last. */
function rows(): string[][] {
  return Array.from(screen.getByRole("table").querySelectorAll("tbody tr")).map(
    (tr) => Array.from(tr.querySelectorAll("td")).map(cellText)
  );
}

function rowsStarting(text: string): string[][] {
  return rows().filter((r) => r[0].startsWith(text));
}

function totalRow(): string[] {
  const total = rows().find((r) => r[0] === "Portfolio Total");
  if (!total) throw new Error("no Portfolio Total row");
  return total;
}

beforeEach(() => {
  mocks.FetchPosition.mockReset();
  mocks.goto.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  window.history.replaceState({}, "", "/");
});

describe("toggle off: the page as before US-393", () => {
  test.each([
    ["Hide zeros off", {}],
    ["Hide zeros on", { hideZeros: "true" }],
  ])("%s: the positions table matches the snapshot", async (_name, extra) => {
    await renderAt(pageUrl(extra), OFF_ROWS);
    expect(tableMarkup()).toMatchSnapshot();
    // US-523: the results table takes the card's pro-table type, with no
    // inner bordered scroll box of its own.
    const table = screen.getByRole("table");
    expect(table.classList.contains("pro-table")).toBe(true);
    expect(table.closest(".pro-results")).not.toBeNull();
    expect(table.closest(".ft-table-scroll")).toBeNull();
    expect(screen.queryByRole("checkbox", { name: /Combine/ })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("the load", () => {
  // FetchPosition's look-through options are its 13th argument.
  const optionsSent = () => mocks.FetchPosition.mock.calls[0][12];

  test("?lookthrough=1 sends lookthrough: true and returns it", async () => {
    mocks.FetchPosition.mockResolvedValue([]);
    const data = await loadAt(onUrl());
    expect(optionsSent()).toMatchObject({ lookthrough: true });
    expect(data.lookthrough).toBe(true);
    expect(data.warnings).toEqual([]);
  });

  test("the server's warnings come back in the page data", async () => {
    mocks.FetchPosition.mockImplementation(async (...args: any[]) => {
      args[12].warnings.push("no holdings for SPY on or before 2026-12-18");
      return [];
    });
    const data = await loadAt(onUrl());
    expect(data.warnings).toEqual([
      "no holdings for SPY on or before 2026-12-18",
    ]);
  });

  test.each([
    ["no lookthrough param", {}],
    ["lookthrough=0", { lookthrough: "0" }],
    ["lookthrough=true", { lookthrough: "true" }],
  ])("%s: off, and no flag is sent", async (_name, extra) => {
    mocks.FetchPosition.mockResolvedValue([]);
    const data = await loadAt(pageUrl(extra));
    // US-405: request-level warnings are collected with look-through off too.
    expect(optionsSent()).toEqual({ warnings: [] });
    expect(data.lookthrough).toBe(false);
    expect(data.warnings).toEqual([]);
  });

  test.each([
    ["a bare URL", "/data/positions?lookthrough=1"],
    [
      "no fields or measures",
      "/data/positions?positionView=DEFAULT_VIEW&positionType=TRANSACTION&lookthrough=1",
    ],
  ])("%s: returns lookthrough: true with no request", async (_name, path) => {
    const data = await loadAt(path);
    expect(mocks.FetchPosition).not.toHaveBeenCalled();
    expect(data.lookthrough).toBe(true);
    expect(data.warnings).toEqual([]);
  });

  test("a bare URL with ?lookthrough=1 renders the box ticked", async () => {
    await renderAt("/data/positions?lookthrough=1", []);
    expect(
      (
        screen.getByRole("checkbox", {
          name: "Look through ETFs",
        }) as HTMLInputElement
      ).checked
    ).toBe(true);
  });
});

describe("the Look through ETFs box", () => {
  test("off by default, and turning it on reloads with lookthrough=1", async () => {
    await renderAt(pageUrl({}), OFF_ROWS);
    // US-523: a tick box in the filters' row, not a switch; the handler
    // is unchanged.
    const toggle = screen.getByRole("checkbox", {
      name: "Look through ETFs",
    }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);

    await fireEvent.click(toggle);

    expect(mocks.goto).toHaveBeenCalledTimes(1);
    const [target, opts] = mocks.goto.mock.calls[0];
    expect(
      new URL(target, "http://localhost").searchParams.get("lookthrough")
    ).toBe("1");
    expect(opts).toEqual({ invalidateAll: true });
  });

  test("turning it off drops lookthrough and combine from the URL", async () => {
    await renderAt(onUrl({ combine: "1" }), ON_ROWS);
    const toggle = screen.getByRole("checkbox", {
      name: "Look through ETFs",
    });
    expect((toggle as HTMLInputElement).checked).toBe(true);

    await fireEvent.click(toggle);

    const params = new URL(mocks.goto.mock.calls[0][0], "http://localhost")
      .searchParams;
    expect(params.has("lookthrough")).toBe(false);
    expect(params.has("combine")).toBe(false);
    expect(params.get("fields")).toBe(ON_FIELDS);
  });
});

describe("look-through rows", () => {
  test("DERIVED rows show via SPY; direct rows have no badge", async () => {
    await renderAt(onUrl(), ON_ROWS);
    const apple = rowsStarting("AAPL");
    expect(apple.map((r) => r[0])).toEqual(["AAPL", "AAPL via SPY"]);
    expect(rowsStarting("NVDA")[0][0]).toBe("NVDA via SPY");
    expect(rowsStarting("MSFT")[0][0]).toBe("MSFT");
  });

  test("cash & other and premium/discount lines render, labelled", async () => {
    await renderAt(onUrl(), ON_ROWS);
    expect(rowsStarting("Cash & other")).toEqual([
      ["Cash & other via SPY", "—", "—", "$84.20", "—"],
    ]);
    expect(rowsStarting("ETF premium/discount")).toEqual([
      ["ETF premium/discount via SPY", "—", "—", "$18.31", "—"],
    ]);
  });

  test("the label goes in the security column, not the portfolio's", async () => {
    const withPortfolio = ON_ROWS.map((r) => ({
      ...r,
      [PORTFOLIO]: "Test Portfolio",
    }));
    await renderAt(
      onUrl({ fields: `PORTFOLIO_NAME,${ON_FIELDS}` }),
      withPortfolio
    );
    const cash = rows().find((r) => r[1].startsWith("Cash & other"));
    expect(cash?.slice(0, 2)).toEqual([
      "Test Portfolio",
      "Cash & other via SPY",
    ]);
  });

  test("the server's values show as sent, and nothing shows NaN", async () => {
    await renderAt(onUrl(), ON_ROWS);
    expect(rowsStarting("AAPL")[1]).toEqual([
      "AAPL via SPY",
      "Apple Inc.",
      // US-487: a quantity has no $; market value keeps its $.
      "16.8",
      "$4,200.45",
      "—",
    ]);
    expect(rowsStarting("NVDA")[0].slice(2)).toEqual([
      "301.07",
      "$55,697.04",
      "—",
    ]);
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });

  test("Hide zeros keeps the cash and premium/discount lines", async () => {
    await renderAt(onUrl({ hideZeros: "true" }), ON_ROWS);
    expect(rowsStarting("MSFT")).toEqual([]);
    expect(rowsStarting("Cash & other")).toHaveLength(1);
    expect(rowsStarting("ETF premium/discount")).toHaveLength(1);
  });
});

describe("totals", () => {
  test("Market value total is the same on and off; P&L total reads n/a", async () => {
    await renderAt(
      pageUrl({ fields: ON_FIELDS }),
      OFF_ROWS.map((r) => ({ ...r, [SEC]: r[DESC] }))
    );
    const off = totalRow();
    cleanup();
    await renderAt(onUrl(), ON_ROWS);
    const on = totalRow();

    // 12,500.00 + 60,000.00 off; the plain sum of the server's rows on.
    expect(off[3]).toBe("$72,500.00");
    expect(on[3]).toBe(off[3]);
    expect(off[4]).toBe("$8,400.00");
    expect(on[4]).toBe("n/a with look-through");
  });
});

describe("combine", () => {
  test("off by default; clicking it shows one Apple row, direct + via SPY", async () => {
    const pushState = vi.spyOn(window.history, "pushState");
    await renderAt(onUrl(), ON_ROWS);
    const box = screen.getByRole("checkbox", {
      name: "Combine direct and via-ETF holdings",
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    expect(box.disabled).toBe(false);
    expect(rowsStarting("AAPL")).toHaveLength(2);
    const totalBefore = totalRow();

    await fireEvent.click(box);

    const apple = rowsStarting("AAPL");
    expect(apple).toHaveLength(1);
    // 50 + 16.80; the other measures are not summed.
    expect(apple[0]).toEqual([
      "AAPL direct + via SPY",
      "Apple Inc.",
      "66.8",
      "—",
      "—",
    ]);
    // Rows held one way, and the cash and premium/discount lines, stay.
    expect(rowsStarting("NVDA")[0][0]).toBe("NVDA via SPY");
    expect(rowsStarting("Cash & other")).toHaveLength(1);
    expect(rowsStarting("ETF premium/discount")).toHaveLength(1);
    expect(totalRow()).toEqual(totalBefore);

    const url = new URL(pushState.mock.calls.at(-1)![2] as string);
    expect(url.searchParams.get("combine")).toBe("1");
    expect(url.searchParams.get("lookthrough")).toBe("1");
    expect(mocks.goto).not.toHaveBeenCalled();
    expect(mocks.FetchPosition).toHaveBeenCalledTimes(1);

    await fireEvent.click(box);
    expect(rowsStarting("AAPL")).toHaveLength(2);
    const off = new URL(pushState.mock.calls.at(-1)![2] as string);
    expect(off.searchParams.has("combine")).toBe(false);
  });

  test("?combine=1 opens combined", async () => {
    await renderAt(onUrl({ combine: "1" }), ON_ROWS);
    expect(
      (screen.getByRole("checkbox", { name: /Combine/ }) as HTMLInputElement)
        .checked
    ).toBe(true);
    expect(rowsStarting("AAPL")).toHaveLength(1);
  });

  test("?combine=1 without look-through shows today's view", async () => {
    await renderAt(pageUrl({}), OFF_ROWS);
    const today = tableMarkup();
    cleanup();
    await renderAt(pageUrl({ combine: "1" }), OFF_ROWS);
    expect(screen.queryByRole("checkbox", { name: /Combine/ })).toBeNull();
    expect(tableMarkup()).toBe(today);
  });

  test("without the Security field it is disabled, and the hint names the field", async () => {
    const byDescription = ON_ROWS.map(
      ({ [SEC]: _sec, _securityKey, ...r }) => r
    );
    await renderAt(onUrl({ fields: "SECURITY_DESCRIPTION" }), byDescription);
    const box = screen.getByRole("checkbox", {
      name: /Combine/,
    }) as HTMLInputElement;
    expect(box.disabled).toBe(true);
    expect(box.getAttribute("aria-describedby")).toBe("combine-hint");
    expect(document.getElementById("combine-hint")?.textContent).toMatch(
      /Security field/
    );
    await fireEvent.click(box);
    expect(rowsStarting("Apple Inc.")).toHaveLength(2);
  });
});

describe("warnings", () => {
  test("the server's warning text shows on the page", async () => {
    const text = "no holdings for SPY on or before 2026-11-20";
    mocks.FetchPosition.mockImplementation(async (...args: any[]) => {
      args[12].warnings.push(text);
      return OFF_ROWS.map((r) => ({ ...r, [SEC]: r[DESC] }));
    });
    window.history.replaceState({}, "", onUrl());
    const data = await loadAt(onUrl());
    render(PositionsPage, { props: { data } });
    expect(screen.getByRole("status").textContent?.trim()).toBe(text);
    // The SPY row is the server's, unchanged, with no badge.
    expect(rowsStarting("SPY")[0][0]).toBe("SPY");
  });
});

describe("many warnings", () => {
  test("the first three show; the rest fold into one disclosure, all on the page", async () => {
    const texts = Array.from(
      { length: 5 },
      (_, i) => `MARKET_VALUE for 91282CJG${i} uses the 2026-12-18 price`
    );
    mocks.FetchPosition.mockImplementation(async (...args: any[]) => {
      args[12].warnings.push(...texts);
      return ON_ROWS;
    });
    window.history.replaceState({}, "", onUrl());
    render(PositionsPage, { props: { data: await loadAt(onUrl()) } });
    const banner = screen.getByRole("status");
    const shown = Array.from(
      banner.querySelectorAll(":scope .warning-texts > p")
    );
    expect(shown.map(cellText)).toEqual(texts.slice(0, 3));
    const more = banner.querySelector("details")!;
    expect(more.open).toBe(false);
    expect(cellText(more.querySelector("summary")!)).toBe("2 more warnings");
    expect(Array.from(more.querySelectorAll("p")).map(cellText)).toEqual(
      texts.slice(3)
    );
  });
});

describe("combineRows", () => {
  const match = [PORTFOLIO];
  const measures = [QTY, MV, PL];

  test("sums the server's direct and via-SPY quantity exactly", () => {
    const out = combineRows(ON_ROWS, QTY, measures, []);
    const apple = out.filter((r) => r._securityKey === AAPL_KEY);
    expect(apple).toHaveLength(1);
    expect(apple[0][QTY]).toBe("66.8");
    expect(apple[0][MV]).toBeUndefined();
    expect(apple[0]).toMatchObject({
      _combined: true,
      _combinedDirect: true,
      _via: "SPY",
    });
    expect(out).toHaveLength(ON_ROWS.length - 1);
  });

  test("the same security in two portfolios stays two rows", () => {
    const rows = [
      { ...ON_ROWS[0], [PORTFOLIO]: "A" },
      { ...ON_ROWS[1], [PORTFOLIO]: "B" },
    ];
    expect(combineRows(rows, QTY, measures, match)).toEqual(rows);
  });

  test("cash, premium/discount and single DERIVED rows pass through unchanged", () => {
    const rows = ON_ROWS.slice(2, 5);
    const out = combineRows(rows, QTY, measures, []);
    expect(out).toEqual(rows);
    expect(out[0]).toBe(rows[0]);
  });

  test("two direct rows of one security are not combined", () => {
    const rows = [ON_ROWS[0], { ...ON_ROWS[0] }];
    expect(combineRows(rows, QTY, measures, [])).toEqual(rows);
  });

  test("a group with a missing quantity stays as it is", () => {
    const rows = [ON_ROWS[0], { ...ON_ROWS[1], [QTY]: undefined }];
    expect(combineRows(rows, QTY, measures, [])).toEqual(rows);
  });

  test("it never touches the input rows", () => {
    const copy = JSON.parse(JSON.stringify(ON_ROWS));
    combineRows(ON_ROWS, QTY, measures, []);
    expect(JSON.parse(JSON.stringify(ON_ROWS))).toEqual(copy);
  });
});

describe("package.json", () => {
  test("asks for ledger-models >= the LM-587 release (1.1.102), no upper bound", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    const spec: string = pkg.dependencies["@fintekkers/ledger-models"];
    const m = /^>=(\d+)\.(\d+)\.(\d+)$/.exec(spec);
    expect(m, spec).not.toBeNull();
    const [major, minor, patch] = m!.slice(1).map(Number);
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(1_001_102);
  });
});
