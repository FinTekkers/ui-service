/**
 * US-307: /free/soma's and /free's server loads
 * (src/routes/free/soma/+page.server.ts, src/routes/free/+page.server.ts).
 * Both read the server-held FT_HOMEPAGE_API_KEY when called, search the
 * ledger's SOMA positions through the broker for the Business date's H.4.1
 * week, and make every section unavailable, naming the week, when the
 * search fails, returns nothing or has no key. No figure from the old SOMA
 * mock ever renders. US-309: the week's search groups by IDENTIFIER too, for
 * Positions by CUSIP, which names the week whether or not it loaded.
 *
 * The position search is stubbed; the e2e spec covers the real backend.
 */
import { fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import measure_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/measure_pb.js";
import { Position } from "@fintekkers/ledger-models/node/wrappers/models/position/position";
import type { Writable } from "svelte/store";
import { page } from "$app/stores";
import type { SomaPageWithHistory } from "$lib/free/soma";
import { load as loadSoma } from "../routes/free/soma/+page.server";
import { load as loadFree } from "../routes/free/+page.server";
import SomaPage from "../routes/free/soma/+page.svelte";
import FreePage from "../routes/free/+page.svelte";
import SomaWeekPicker from "../components/free/soma/SomaWeekPicker.svelte";
import {
  AS_OF,
  PRIOR_ROWS,
  ROWS,
  positionOf,
} from "./fixtures/soma-2026-10-14";
import {
  AS_OF as RECORDED_AS_OF,
  FINE_POSITIONS,
  HISTORY_POSITIONS,
  PRIOR_POSITIONS,
} from "./fixtures/soma-2026-11-04";
import { MIX_POSITIONS } from "./fixtures/soma-2026-11-18";
import nyfedRates from "./fixtures/rates-nyfed-effr.json";
import fiscalRates from "./fixtures/rates-fiscal-notes.json";
import type { SomaNoteTrade } from "./fixtures/soma-notes-data";
import { somaNotesPositionsOf } from "./helpers/somaNotes";
import { loadFreeSoma, resetSomaCaches } from "$lib/server/free-soma";
import {
  resetRatesCaches,
  type FetchImpl,
} from "$lib/server/rates-public";
import { somaNotesUnavailable } from "$lib/free/soma";
import {
  SOMA_FIELDS,
  SOMA_HISTORY_FIELDS,
  SOMA_MIX_FIELDS,
  SOMA_NOTES_FIELDS,
  SOMA_POSITION_FIELDS,
  SOMA_PROBE_FIELDS,
} from "$lib/server/requests/soma";
import { dateIn } from "@fintekkers/ledger-models/node/wrappers/models/utils/localTimestamp";

const { FieldProto } = field_pkg;
const { MeasureProto } = measure_pkg;

const SENTINEL = "sentinel-homepage-key-307";
// A Thursday: the latest H.4.1 week is the day before.
const NOW = new Date("2026-11-05T15:00:00Z");
const LATEST_WEEK = "2026-11-04";

// The figures the old SOMA mock (src/lib/free/mock/soma.ts, deleted in
// US-307) showed, copied as literals so no test imports it.
const MOCK_FIGURES = [
  "$4.57T",
  "+$373.1B",
  "4,572.9",
  "4,199.8",
  "566.0",
  "3,618.0",
  "106.6",
  "2.9×",
  "$386.5B",
  "79.1%",
  "12.4%",
  "$106.9B",
  "$1,625.3B",
  "35.6%",
  "$1.03T",
];

const LOADS = [
  ["/free/soma", loadSoma, SomaPage],
  ["/free", loadFree, FreePage],
] as const;

type Load = (event: { url: URL }) => Promise<SomaPageWithHistory>;

function call(load: Load, href: string): Promise<SomaPageWithHistory> {
  return load({ url: new URL(href, "http://localhost") });
}

function requests(): QueryPositionRequestProto[] {
  return mocks.searchPositions.mock.calls.map(([request]) => request);
}

/** The date of a request's as_of, read in its own zone (LM-707). */
function asOfOf(request: QueryPositionRequestProto): string {
  return dateIn(request.getAsOf()!);
}

function respond(rows = ROWS, prior = PRIOR_ROWS) {
  mocks.searchPositions.mockImplementation(
    async (request: QueryPositionRequestProto) =>
      (asOfOf(request) === AS_OF ? rows : prior).map(positionOf)
  );
}

/** Every section of a rendered page: its text. */
function sectionTexts(container: HTMLElement): string[] {
  const snapshot = container.querySelector(
    'section[aria-labelledby="snap-title"]'
  );
  const findings = container.querySelector("article.findings");
  const maturity = container.querySelector(
    'section[aria-labelledby="mat-title"]'
  );
  return [snapshot, findings, maturity].map((s) => s?.textContent ?? "");
}

/** Renders /free/soma's or /free's page; /free's data adds the dataset id. */
function renderRoute(
  Page: typeof SomaPage | typeof FreePage,
  data: SomaPageWithHistory
) {
  return render(Page as unknown as typeof FreePage, {
    props: { data: { ...data, dataset: "soma" } },
  });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  mocks.searchPositions.mockReset();
  mocks.goto.mockReset();
  vi.spyOn(console, "log").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.FT_HOMEPAGE_API_KEY;
});

describe.each(LOADS)("%s server load", (route, load, Page) => {
  test("metric 1: reads FT_HOMEPAGE_API_KEY when called, not at import", async () => {
    respond();
    // The module was imported above, before the key existed.
    process.env.FT_HOMEPAGE_API_KEY = ` ${SENTINEL} `;
    await call(load, `${route}?asOf=${AS_OF}`);
    // US-317: the third is Holdings over time's.
    expect(mocks.searchPositions.mock.calls.map(([, key]) => key)).toEqual([
      SENTINEL,
      SENTINEL,
      SENTINEL,
    ]);

    process.env.FT_HOMEPAGE_API_KEY = `${SENTINEL}-rotated`;
    mocks.searchPositions.mockClear();
    await call(load, `${route}?asOf=${AS_OF}`);
    expect(mocks.searchPositions.mock.calls[0][1]).toBe(`${SENTINEL}-rotated`);
  });

  test("searches SOMA for IDENTIFIER × PRODUCT_TYPE × MATURITY_DATE with DIRECTED_QUANTITY and INFLATION_COMPENSATION for the week, and PRODUCT_TYPE × MATURITY_DATE a year before", async () => {
    respond();
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, `${route}?asOf=${AS_OF}`);
    expect(data.snapshot.ok).toBe(true);
    // US-317: the third is Holdings over time's (free-soma-history.test.ts).
    expect(requests()).toHaveLength(3);
    const [week, prior] = requests();
    expect(week.getFieldsList()).toEqual([
      FieldProto.IDENTIFIER,
      FieldProto.PRODUCT_TYPE,
      FieldProto.MATURITY_DATE,
    ]);
    expect(week.getFieldsList()).toEqual(SOMA_POSITION_FIELDS);
    expect(prior.getFieldsList()).toEqual([
      FieldProto.PRODUCT_TYPE,
      FieldProto.MATURITY_DATE,
    ]);
    expect(prior.getFieldsList()).toEqual(SOMA_FIELDS);
    expect(week.getMeasuresList()).toEqual([
      MeasureProto.DIRECTED_QUANTITY,
      MeasureProto.INFLATION_COMPENSATION,
    ]);
    const filters = week.getFilterFields()?.getFiltersList() ?? [];
    expect(
      filters
        .find((f) => f.getField() === FieldProto.PORTFOLIO_NAME)
        ?.getStringValue()
    ).toBe("Federal Reserve SOMA Holdings");
    const tradeDate = filters.find(
      (f) => f.getField() === FieldProto.TRADE_DATE
    );
    const date = Position.unpackField(tradeDate as never);
    expect([date.getYear(), date.getMonth(), date.getDay()]).toEqual([
      2026, 10, 14,
    ]);
    expect(asOfOf(week)).toBe(AS_OF);
    expect(asOfOf(prior)).toBe("2025-10-15");
  });

  test.each([
    [
      "the broker call rejects",
      () =>
        mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE")),
      SENTINEL,
    ],
    ["the key is unset", () => respond(), undefined],
  ])(
    "metric 2: when %s, every section says unavailable for the week, with no mock figure",
    async (_name, arrange, key) => {
      arrange();
      if (key) process.env.FT_HOMEPAGE_API_KEY = key;
      const data = await call(load, `${route}?asOf=${AS_OF}`);
      if (!key) expect(mocks.searchPositions).not.toHaveBeenCalled();
      expect([data.snapshot.ok, data.findings.ok, data.maturity.ok]).toEqual([
        false,
        false,
        false,
      ]);

      const { container } = renderRoute(Page, data);
      for (const text of sectionTexts(container)) {
        expect(text).toMatch(/Unavailable for Oct 14, 2026/);
      }
      const html = container.innerHTML;
      expect(MOCK_FIGURES.filter((f) => html.includes(f))).toEqual([]);
    }
  );

  test("metric 2: an empty result is unavailable, never $0, 0.0% or NaN", async () => {
    mocks.searchPositions.mockResolvedValue([]);
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, `${route}?asOf=${AS_OF}`);
    const { container } = renderRoute(Page, data);
    for (const text of sectionTexts(container)) {
      expect(text).toMatch(/Unavailable for Oct 14, 2026/);
    }
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\$0\b|0\.0%|NaN/);
  });

  test("metric 4: the picked week is requested, and every section names it", async () => {
    // The test stub ($app/stores in vitest.config.js) is a writable.
    (page as unknown as Writable<{ url: URL }>).set({
      url: new URL(`http://localhost${route}`),
    });
    render(SomaWeekPicker, {
      props: { asOf: LATEST_WEEK, today: "2026-11-05" },
    });
    const input = screen.getByLabelText("Business date") as HTMLInputElement;
    expect(input.max).toBe("2026-11-05");
    await fireEvent.change(input, { target: { value: "2026-10-07" } });
    expect(mocks.goto).toHaveBeenCalledTimes(1);
    const target = mocks.goto.mock.calls[0][0] as string;
    expect(target).toBe(`${route}?asOf=2026-10-07`);

    // The fixture rows stand in for any week's holdings.
    mocks.searchPositions.mockResolvedValue(ROWS.map(positionOf));
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, target);
    expect(asOfOf(requests()[0])).toBe("2026-10-07");
    expect(data.asOf).toBe("2026-10-07");
    const { container } = renderRoute(Page, data);
    const texts = sectionTexts(container);
    expect(texts[0]).toContain("As of Oct 7, 2026");
    expect(texts[1]).toContain("As of Oct 7, 2026");
    expect(texts[2]).toContain("as of Oct 7, 2026");
  });

  test("US-309: the recorded week's one search fills Positions by CUSIP, biggest first", async () => {
    mocks.searchPositions.mockImplementation(
      async (request: QueryPositionRequestProto) =>
        asOfOf(request) === RECORDED_AS_OF ? FINE_POSITIONS : PRIOR_POSITIONS
    );
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, route);
    expect(data.asOf).toBe(RECORDED_AS_OF);
    expect(requests()).toHaveLength(3);
    if (!data.positions.ok) throw new Error(data.positions.message);
    expect(data.positions.data.rows).toHaveLength(434);

    const { container } = renderRoute(Page, data);
    const section = container.querySelector(
      'section[aria-labelledby="pos-title"]'
    ) as HTMLElement;
    expect(section.textContent).toContain("As of Nov 4, 2026");
    expect(section.textContent).toContain("Showing 1–100 of 434 positions");
    expect(section.querySelectorAll("tbody tr")).toHaveLength(100);
    expect(section.querySelector("tbody td")?.textContent).toBe(
      data.positions.data.rows[0].cusip
    );
  });

  test("US-321: zero-par rows with missing data in both weeks leave every section live, with the year-ago column", async () => {
    // As the live 2026-11-11 search returns them: matured holdings at par 0,
    // with no INFLATION_COMPENSATION and, here, no maturity.
    const week = "2026-11-11";
    const held = ROWS.map((r, i) => ({
      ...r,
      cusip: `91282C${String(i).padStart(3, "0")}`,
    }));
    const matured = {
      cusip: "912828FL9",
      productType: "TIPS",
      maturityDate: null,
      directedQuantity: "0",
      inflationCompensation: null,
    };
    const priorMatured = { ...matured, cusip: null };
    vi.setSystemTime(new Date("2026-11-12T15:00:00Z"));
    mocks.searchPositions.mockImplementation(
      async (request: QueryPositionRequestProto) =>
        (asOfOf(request) === week
          ? [...held, matured]
          : [...PRIOR_ROWS, priorMatured]
        ).map(positionOf)
    );
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, `${route}?asOf=${week}`);
    expect(asOfOf(requests()[1])).toBe("2025-11-12");
    expect([
      data.snapshot.ok,
      data.findings.ok,
      data.maturity.ok,
      data.positions.ok,
    ]).toEqual([true, true, true, true]);

    const { container } = renderRoute(Page, data);
    const positions = container.querySelector(
      'section[aria-labelledby="pos-title"]'
    ) as HTMLElement;
    const texts = [...sectionTexts(container), positions.textContent ?? ""];
    for (const text of texts) {
      expect(text).toMatch(/[Aa]s of Nov 11, 2026/);
      expect(text).not.toMatch(/Unavailable/);
    }
    expect(positions.textContent).toContain(
      `Showing 1–${held.length} of ${held.length} positions`
    );
    expect(positions.textContent).not.toContain("912828FL9");

    // The year-ago column is filled, not a placeholder.
    const snapshot = container.querySelector(
      'section[aria-labelledby="snap-title"]'
    ) as HTMLElement;
    expect(snapshot.querySelector("thead")?.textContent).toContain(
      "Nov 12, 2025"
    );
    const prior = [...snapshot.querySelectorAll("td.prior")].map(
      (td) => td.textContent
    );
    expect(prior).toHaveLength(5);
    for (const value of prior) expect(value).toMatch(/^\d[\d,]*\.\d$/);
  });

  test.each([
    ["the latest week", "", "Nov 4, 2026", LATEST_WEEK],
    ["?asOf=2026-10-07", "?asOf=2026-10-07", "Oct 7, 2026", "2026-10-07"],
  ])(
    "metric 4 (US-309): a failed load for %s: Positions by CUSIP names the week and is unavailable, with no placeholder or mock row",
    async (_name, query, label, week) => {
      mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE"));
      process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
      const data = await call(load, `${route}${query}`);
      expect(asOfOf(requests()[0])).toBe(week);
      expect(requests()[0].getFieldsList()).toEqual(SOMA_POSITION_FIELDS);
      expect(data.positions).toEqual({
        ok: false,
        message: `Unavailable for ${label}: the live SOMA holdings could not be loaded.`,
      });

      const { container } = renderRoute(Page, data);
      const section = container.querySelector(
        'section[aria-labelledby="pos-title"]'
      ) as HTMLElement;
      expect(section.textContent).toContain(`As of ${label}`);
      expect(section.textContent).toContain(`Unavailable for ${label}`);
      expect(section.querySelectorAll("table, tbody tr")).toHaveLength(0);
      expect(section.textContent).not.toMatch(
        /\[(Security|Type|Date|Par|%|N|TOTAL)\]|Showing/
      );
      const html = container.innerHTML;
      expect(MOCK_FIGURES.filter((f) => html.includes(f))).toEqual([]);
    }
  );

  test.each([
    ["2026-10-16", "2026-10-14"], // a Friday → its week's Wednesday
    ["2026-10-14", "2026-10-14"],
    ["garbage", LATEST_WEEK],
    ["2026-02-30", LATEST_WEEK],
    ["2099-01-01", LATEST_WEEK],
    ["", LATEST_WEEK],
  ])("metric 4: ?asOf=%s requests the week of %s", async (asked, week) => {
    respond();
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
    const data = await call(load, `${route}?asOf=${asked}`);
    expect(data.asOf).toBe(week);
    expect(asOfOf(requests()[0])).toBe(week);
  });
});

test("/free's load names the SOMA dataset; /free/soma's does not", async () => {
  const free = (await call(loadFree, "/free")) as SomaPageWithHistory & {
    dataset?: string;
  };
  const soma = (await call(loadSoma, "/free/soma")) as SomaPageWithHistory & {
    dataset?: string;
  };
  expect(free.dataset).toBe("soma");
  expect(soma.dataset).toBeUndefined();
  expect(free.asOf).toBe(LATEST_WEEK);
});

describe("What the Fed's notes pay streaming (US-500)", () => {
  // Two notes held for years: the control load's card draws.
  const CONTROL_TRADES: SomaNoteTrade[] = [
    {
      tradeDate: "2019-01-02",
      productType: "TREASURY_NOTE",
      cusip: "500L00001",
      maturityDate: "2030-01-15",
      couponPct: "2.00",
      directedQuantity: "100",
    },
    {
      tradeDate: "2020-01-02",
      productType: "TREASURY_NOTE",
      cusip: "500L00002",
      maturityDate: "2030-01-15",
      couponPct: "3.00",
      directedQuantity: "100",
    },
  ];

  /** The recorded public series, answered by URL. */
  function stubRates(): FetchImpl {
    return (async (url: string) => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify(
          url.includes("avg_interest_rates") ? fiscalRates : nyfedRates
        ),
    })) as unknown as FetchImpl;
  }

  function respondWith(notes: () => Promise<Position[]>) {
    mocks.searchPositions.mockImplementation(
      async (request: QueryPositionRequestProto) => {
        const fields = JSON.stringify(request.getFieldsList());
        if (fields === JSON.stringify(SOMA_POSITION_FIELDS)) {
          return FINE_POSITIONS;
        }
        if (fields === JSON.stringify(SOMA_FIELDS)) return PRIOR_POSITIONS;
        if (fields === JSON.stringify(SOMA_HISTORY_FIELDS)) {
          return HISTORY_POSITIONS;
        }
        if (fields === JSON.stringify(SOMA_MIX_FIELDS)) return MIX_POSITIONS;
        if (fields === JSON.stringify(SOMA_NOTES_FIELDS)) return notes();
        if (fields === JSON.stringify(SOMA_PROBE_FIELDS)) {
          return HISTORY_POSITIONS;
        }
        throw new Error(`unexpected search ${fields}`);
      }
    );
  }

  beforeEach(() => {
    resetSomaCaches();
    resetRatesCaches();
    process.env.FT_HOMEPAGE_API_KEY = SENTINEL;
  });

  afterEach(() => {
    resetSomaCaches();
    resetRatesCaches();
  });

  test(
    "metric 4: only the notes search fails: notes is unavailable and every other section keeps its figures",
    async () => {
      const control = somaNotesPositionsOf(CONTROL_TRADES);
      respondWith(async () => control);
      const good = await loadFreeSoma(SENTINEL, null, NOW, stubRates());
      const goodNotes = await good.streamed.notes;
      if (!goodNotes?.ok) throw new Error("the control notes failed");
      expect(goodNotes.data.fed.length).toBeGreaterThan(0);

      resetSomaCaches();
      resetRatesCaches();
      respondWith(() => Promise.reject(new Error("14 UNAVAILABLE")));
      const bad = await loadFreeSoma(SENTINEL, null, NOW, stubRates());
      expect(await bad.streamed.notes).toEqual({
        ok: false,
        message: somaNotesUnavailable("Nov 4, 2026"),
      });
      expect(bad.snapshot).toEqual(good.snapshot);
      expect(bad.findings).toEqual(good.findings);
      expect(bad.maturity).toEqual(good.maturity);
      expect(bad.positions).toEqual(good.positions);
      expect(await bad.streamed.history).toEqual(await good.streamed.history);
      expect(await bad.streamed.mix).toEqual(await good.streamed.mix);
    }
  );

  test(
    "guardrail 2: a notes search and public reads that never answer leave the page and the other streamed sections resolved",
    async () => {
      respondWith(() => new Promise<Position[]>(() => undefined));
      const pending = new Promise<never>(() => undefined);
      const never = (() => pending) as unknown as FetchImpl;
      const data = await loadFreeSoma(SENTINEL, null, NOW, never);
      expect([
        data.snapshot.ok,
        data.findings.ok,
        data.maturity.ok,
        data.positions.ok,
      ]).toEqual([true, true, true, true]);
      expect((await data.streamed.history).ok).toBe(true);
      expect((await data.streamed.mix)?.ok).toBe(true);
      const winner = await Promise.race([
        (data.streamed.notes as Promise<unknown>).then(() => "notes"),
        new Promise((resolve) => setTimeout(() => resolve("timeout"), 50)),
      ]);
      expect(winner).toBe("timeout");
    }
  );

  test("with no key the notes card is unavailable and no public read starts", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("must not be called");
    }) as unknown as FetchImpl;
    const data = await loadFreeSoma(undefined, null, NOW, fetchImpl);
    expect(mocks.searchPositions).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await data.streamed.notes).toEqual({
      ok: false,
      message: somaNotesUnavailable("Nov 4, 2026"),
    });
  });
});
