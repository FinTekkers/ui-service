/**
 * US-394: /treasuries2's Agency MBS tie-out card.
 *
 *   - metric 1: for a fixture week, the card shows one SOMA mortgage-backed
 *     line (agency MBS and CMBS together, as H.4.1's MBS line includes
 *     both; owner ruling, 20 Dec), the H.4.1 MBS line and their difference,
 *     each equal to the fixture value, on one scale ($ billions; H.4.1 is
 *     stored in dollars). Both reads use the picked week (?week=).
 *   - a failed tie-out shows its reason and no figures, and the transactions
 *     view still renders.
 *   - guardrail 4: no H.4.1 row for the week is an error, never a difference
 *     against 0.
 *
 * The position search, the H.4.1 series lookup and its price search are
 * stubbed; the e2e spec covers the real backend.
 */
import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { beforeEach, describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchPositions: vi.fn(),
  searchSeriesPrices: vi.fn(),
  FetchSecurityProtoByIdentifier: vi.fn(),
  getTreasuryTransactions: vi.fn(),
  goto: vi.fn(),
}));

vi.mock("$lib/positions", () => ({ searchPositions: mocks.searchPositions }));
vi.mock("$lib/fixings", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/fixings")>()),
  searchSeriesPrices: mocks.searchSeriesPrices,
}));
vi.mock("$lib/security", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/security")>()),
  FetchSecurityProtoByIdentifier: mocks.FetchSecurityProtoByIdentifier,
}));
vi.mock("$lib/treasury_positions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("$lib/treasury_positions")>()),
  getTreasuryTransactions: mocks.getTreasuryTransactions,
}));
vi.mock("$app/navigation", () => ({ goto: mocks.goto }));

import type { QueryPositionRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/position/query_position_request_pb";
import { QueryPriceRequestProto } from "@fintekkers/ledger-models/node/fintekkers/requests/price/query_price_request_pb.js";
import { SecurityProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/security_pb.js";
import { IdentifierTypeProto } from "@fintekkers/ledger-models/node/fintekkers/models/security/identifier/identifier_type_pb.js";
import field_pkg from "@fintekkers/ledger-models/node/fintekkers/models/position/field_pb.js";
import { UUID } from "@fintekkers/ledger-models/node/wrappers/models/utils/uuid";
import { page } from "$app/stores";
import type { Writable } from "svelte/store";
import { load } from "../routes/treasuries2/+page.server";
import Treasuries2Page from "../routes/treasuries2/+page.svelte";
import { H41_MBS_SERIES_ID, MBS_TIEOUT_FIELDS } from "$lib/server/soma-mbs";
import { MBS_TIEOUT_LABELS } from "$lib/somaMbs";
import { positionOf } from "./fixtures/soma-2026-10-14";
import {
  BELOW,
  H41_DOLLARS,
  ROWS,
  SHOWN,
  WEEK,
} from "./fixtures/soma-mbs-2026-12-09";

const { FieldProto } = field_pkg;

const SERIES_UUID = UUID.random();
const WEEK_MS = Date.parse(`${WEEK}T00:00:00Z`);
const TRANSACTIONS = [{ productType: "TREASURY_NOTE" }];

function respond(rows = ROWS, h41: string | null = H41_DOLLARS) {
  mocks.searchPositions.mockResolvedValue(rows.map(positionOf));
  mocks.searchSeriesPrices.mockResolvedValue(
    h41 === null ? [] : [{ at: WEEK_MS, value: h41 }]
  );
}

/** The page's load for `query`, as a logged-in user. */
function loadPage(query = "?week=2026-12-10") {
  return (load as any)({
    locals: { user: { apiKey: "test-key" } },
    url: new URL(`http://localhost/treasuries2${query}`),
  });
}

/** Renders /treasuries2 with its load's data; resolves once the tie-out has
 * rendered. */
async function renderPage(query?: string) {
  const data = await loadPage(query);
  const view = render(Treasuries2Page, { props: { data } });
  const card = await screen.findByRole("region", {
    name: "Agency MBS tie-out",
  });
  await within(card).findByRole("table");
  return { ...view, card };
}

function figure(card: HTMLElement, line: string): string {
  return card.querySelector(`[data-line="${line}"]`)?.textContent?.trim() ?? "";
}

beforeEach(() => {
  mocks.searchPositions.mockReset();
  mocks.searchSeriesPrices.mockReset();
  mocks.FetchSecurityProtoByIdentifier.mockReset().mockResolvedValue(
    new SecurityProto().setUuid(SERIES_UUID.toUUIDProto())
  );
  mocks.getTreasuryTransactions.mockReset().mockResolvedValue(TRANSACTIONS);
  mocks.goto.mockReset();
  vi.useFakeTimers({ toFake: ["Date"] });
  // A Monday: the latest H.4.1 week is the 16th.
  vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
});

describe("metric 1: SOMA mortgage-backed vs the H.4.1 MBS line", () => {
  test("the fixture week shows one SOMA line, the H.4.1 line and their difference, in $ billions", async () => {
    respond();
    const { card } = await renderPage();

    expect(figure(card, "soma")).toBe(SHOWN.soma);
    expect(figure(card, "h41")).toBe(SHOWN.h41);
    expect(figure(card, "difference")).toBe(SHOWN.difference);
    expect(card).toHaveTextContent("within $0.1B");
    // One SOMA line: agency MBS and CMBS together.
    expect(within(card).getAllByRole("rowheader")).toHaveLength(3);
    expect(card).toHaveTextContent(MBS_TIEOUT_LABELS.soma);
    expect(card).toHaveTextContent(MBS_TIEOUT_LABELS.h41);
    expect(card).toHaveTextContent("Week ending Wednesday Dec 9, 2026");
  });

  test("SOMA below H.4.1 shows a negative difference over the tolerance, as loaded", async () => {
    respond(BELOW.rows, BELOW.h41);
    const { card } = await renderPage();

    expect(figure(card, "soma")).toBe(BELOW.shown.soma);
    expect(figure(card, "h41")).toBe(BELOW.shown.h41);
    expect(figure(card, "difference")).toBe(BELOW.shown.difference);
    expect(card).toHaveTextContent("over $0.1B");
    expect(card).toHaveTextContent(
      "SOMA holdings are $7.58B below the H.4.1 line this week."
    );
  });

  test("both reads use the picked week, snapped to its Wednesday", async () => {
    respond();
    await renderPage("?week=2026-12-10");

    expect(mocks.searchPositions).toHaveBeenCalledTimes(1);
    const [request, key] = mocks.searchPositions.mock.calls[0] as [
      QueryPositionRequestProto,
      string
    ];
    expect(key).toBe("test-key");
    const seconds = request.getAsOf()?.getTimestamp()?.getSeconds() ?? 0;
    expect(new Date(seconds * 1000).toISOString().slice(0, 10)).toBe(WEEK);
    expect(request.getFieldsList()).toEqual(MBS_TIEOUT_FIELDS);
    expect(request.getFieldsList()).toEqual([FieldProto.PRODUCT_TYPE]);

    expect(mocks.FetchSecurityProtoByIdentifier).toHaveBeenCalledWith(
      IdentifierTypeProto.SERIES_ID,
      H41_MBS_SERIES_ID,
      "test-key"
    );
    const [seriesId, setRange] = mocks.searchSeriesPrices.mock.calls[0];
    expect(seriesId).toBe(SERIES_UUID.toString());
    const priceRequest = new QueryPriceRequestProto();
    setRange(priceRequest);
    const start = priceRequest.getDateRange()?.getStart();
    expect((start?.getTimestamp()?.getSeconds() ?? 0) * 1000).toBe(WEEK_MS);
  });

  test("with no ?week= the card shows the latest H.4.1 week; picking a date reloads for ?week=", async () => {
    respond();
    (page as unknown as Writable<{ url: URL }>).set({
      url: new URL("http://localhost/treasuries2"),
    });
    const { card } = await renderPage("");
    expect(card).toHaveTextContent("Week ending Wednesday Dec 16, 2026");

    const picker = within(card).getByLabelText("Week");
    await fireEvent.change(picker, { target: { value: "2026-12-02" } });
    expect(mocks.goto).toHaveBeenCalledWith(
      "/treasuries2?week=2026-12-02",
      expect.anything()
    );
  });
});

describe("a failed tie-out stays in its card", () => {
  test("a failed SOMA search shows the reason with no figures, and the transactions view still renders", async () => {
    mocks.searchPositions.mockRejectedValue(new Error("14 UNAVAILABLE"));
    mocks.searchSeriesPrices.mockResolvedValue([
      { at: WEEK_MS, value: H41_DOLLARS },
    ]);
    const { card, container } = await renderPage();

    expect(within(card).getByRole("status")).toHaveTextContent(
      "SOMA's mortgage-backed holdings for Dec 9, 2026 could not be loaded"
    );
    for (const line of ["soma", "difference"]) {
      expect(figure(card, line)).not.toMatch(/\d/);
    }
    expect(card).not.toHaveTextContent(/within|over \$/);
    expect(container.querySelector(".graphs-column")).not.toBeNull();
  });

  test("guardrail 4: no H.4.1 row for the week is an error, not a difference against 0", async () => {
    respond(ROWS, null);
    const { card } = await renderPage();

    expect(figure(card, "soma")).toBe(SHOWN.soma);
    expect(figure(card, "h41")).toBe("—");
    expect(figure(card, "difference")).toBe("—");
    expect(within(card).getByRole("status")).toHaveTextContent(
      "The H.4.1 MBS line for Dec 9, 2026 is not loaded, so no difference is shown."
    );
  });

  test("guardrail 4: an unloaded H.4.1 series is the same error, never 0", async () => {
    respond();
    mocks.FetchSecurityProtoByIdentifier.mockRejectedValue(
      new Error(`No security found for SERIES_ID: ${H41_MBS_SERIES_ID}`)
    );
    const { card } = await renderPage();

    expect(figure(card, "h41")).toBe("—");
    expect(figure(card, "difference")).toBe("—");
    expect(within(card).getByRole("status")).toHaveTextContent(
      "is not loaded, so no difference is shown."
    );
  });

  test("no SOMA mortgage-backed row for the week is an error, never 0", async () => {
    respond(ROWS.filter((r) => r.productType !== "MORTGAGE_BACKED"));
    const { card } = await renderPage();

    expect(figure(card, "soma")).toBe("—");
    expect(figure(card, "difference")).toBe("—");
    expect(within(card).getByRole("status")).toHaveTextContent(
      "No SOMA mortgage-backed holdings are loaded for Dec 9, 2026"
    );
  });
});
