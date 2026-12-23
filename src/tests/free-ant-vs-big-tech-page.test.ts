/**
 * US-458 metrics 2, 4 and 5 and guardrails 1 and 4: /free/ant-vs-big-tech
 * rendered signed out from hand-worked closes (helpers/antVsBigTech.ts).
 * The headline, 12 company or fund bars plus the average bar, the table
 * and the dates covered; "Not available yet" rows; today's prices always
 * with their as-of time, and none of it when they aren't used; the custom
 * form's ?n=&unit= redirected to ?range=; no advice words.
 */
import { render, screen, within } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import Page from "../routes/free/ant-vs-big-tech/+page.svelte";
import { load } from "../routes/free/ant-vs-big-tech/+page.server";
import {
  ALL_COMPANIES,
  PRESETS,
  parseRange,
  pickTodaysPrices,
  type AntVsBigTechPage,
  type IntradayPrice,
} from "$lib/free/antVsBigTech";
import { FREE_DATASETS } from "$lib/free/datasets";
import {
  DEC_DAYS,
  MOVES,
  fixtureCloses,
  pageFor,
  weekdays,
} from "./helpers/antVsBigTech";

const SINCE_SEPT = weekdays("2026-09-01", "2026-12-22");

const AT = Date.parse("2026-12-23T18:14:10Z");

const ok = (data: ReturnType<typeof pageFor>): AntVsBigTechPage => ({
  ok: true,
  ...data,
});

function todayFor(closes: ReturnType<typeof fixtureCloses>) {
  const latest: Record<string, IntradayPrice> = {};
  for (const c of ALL_COMPANIES) {
    const last = closes[c.ticker][closes[c.ticker].length - 1].close;
    latest[c.ticker] = { at: AT, value: last * (1 - MOVES[c.ticker]) };
  }
  // NVDA's biggest move is today's.
  latest.NVDA.value = closes.NVDA[closes.NVDA.length - 1].close * (1 - 0.2);
  return pickTodaysPrices(latest, "2026-12-22");
}

const bars = () => screen.getAllByTestId("ant-bar-row");
const tableRows = () =>
  within(screen.getByRole("table")).getAllByRole("row").slice(1);

describe("signed-out render", () => {
  test("the headline, 12 rows plus the average row, the table and the dates covered", () => {
    render(Page, {
      props: { data: ok(pageFor("1w", fixtureCloses(DEC_DAYS))) },
    });
    expect(screen.getByTestId("ant-headline")).toHaveTextContent(
      "Anthropic moved 4.5% a day on average over the last week, 1.8 times the big tech average of 2.5%."
    );
    expect(bars()).toHaveLength(13);
    expect(bars()[0]).toHaveTextContent(/Anthropic\s*ANT\s*4\.50%/);
    expect(bars()[0]).toHaveClass("ant");
    const avg = bars().find((b) => b.classList.contains("average"));
    expect(avg).toHaveTextContent(/Big tech average\s*2\.50%/);
    expect(bars().find((b) => b.classList.contains("spy"))).toHaveTextContent(
      /^\s*S&P 500\s*SPY\s*1\.20%\s*$/
    );

    expect(
      within(screen.getByRole("table"))
        .getAllByRole("columnheader")
        .map((h) => h.textContent?.trim())
    ).toEqual([
      "Company",
      "Average daily move",
      "Biggest single-day move",
      "Annualised volatility",
    ]);
    expect(tableRows()).toHaveLength(12);
    expect(tableRows()[0]).toHaveTextContent(
      /Anthropic\s*4\.50%\s*[+−]4\.50% on \d+ Dec 2026\s*\d+\.\d%/
    );
    expect(screen.getByTestId("ant-covered")).toHaveTextContent(
      "Dates covered: 15 Dec 2026 to 22 Dec 2026 (the last week)."
    );
    expect(screen.getByTestId("ant-note")).toHaveTextContent(
      "Anthropic listed on 19 November 2026"
    );
  });

  test("the timeframe presets are links with the current one marked, and the custom form's labelled fields", () => {
    render(Page, {
      props: { data: ok(pageFor("2w", fixtureCloses(DEC_DAYS))) },
    });
    const nav = screen.getByRole("navigation", { name: "Timeframe" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual(
      PRESETS.map((p) => [p.label, `?range=${p.id}`])
    );
    expect(within(nav).getByRole("link", { name: "2W" })).toHaveAttribute(
      "aria-current",
      "true"
    );
    expect(within(nav).getByRole("link", { name: "1W" })).not.toHaveAttribute(
      "aria-current"
    );
    expect(screen.getByLabelText("Number")).toHaveAttribute("name", "n");
    expect(screen.getByLabelText("Unit")).toHaveAttribute("name", "unit");
    expect(
      within(screen.getByLabelText("Unit"))
        .getAllByRole("option")
        .map((o) => o.textContent)
    ).toEqual(["days", "weeks", "months"]);
    expect(screen.getByRole("button", { name: "Show" })).toHaveAttribute(
      "type",
      "submit"
    );
  });

  test("a custom range fills the form", () => {
    const data = ok(pageFor("2m", fixtureCloses(SINCE_SEPT), SINCE_SEPT));
    render(Page, { props: { data } });
    expect(screen.getByLabelText("Number")).toHaveValue(2);
    expect(screen.getByLabelText("Unit")).toHaveValue("m");
  });

  test("a preset leaves the custom form empty", () => {
    render(Page, {
      props: { data: ok(pageFor("2w", fixtureCloses(DEC_DAYS))) },
    });
    expect(screen.getByLabelText("Number")).toHaveValue(null);
    expect(screen.getByLabelText("Unit")).toHaveValue("d");
  });

  test("a company Not available yet: its row says so, and the average leaves it out", () => {
    const closes = fixtureCloses(DEC_DAYS);
    closes.NVDA = closes.NVDA.filter((c) => c.date !== "2026-12-18");
    render(Page, { props: { data: ok(pageFor("1w", closes)) } });
    const nvdaBar = bars().find((b) => b.textContent?.includes("Nvidia"));
    expect(nvdaBar).toHaveTextContent("Not available yet");
    const nvdaRow = tableRows().find((r) => r.textContent?.includes("Nvidia"));
    expect(nvdaRow).toHaveTextContent("Not available yet");
    const avg = bars().find((b) => b.classList.contains("average"));
    // (25% − 4%) ÷ 9 = 2.33%.
    expect(avg).toHaveTextContent("2.33%");
    expect(screen.getByTestId("ant-headline")).toHaveTextContent(
      "big tech average of 2.3%"
    );
  });

  test("ANT Not available yet: the headline says the comparison isn't available yet", () => {
    const closes = fixtureCloses(DEC_DAYS);
    closes.ANT = closes.ANT.slice(0, -1);
    render(Page, { props: { data: ok(pageFor("1w", closes)) } });
    expect(screen.getByTestId("ant-headline")).toHaveTextContent(
      "The comparison isn't available yet: Anthropic's prices are incomplete."
    );
    expect(
      bars().find((b) => b.textContent?.includes("Anthropic"))
    ).toHaveTextContent("Not available yet");
  });

  test("ANT listed inside the timeframe: its row says since 19 Nov 2026", () => {
    const days = SINCE_SEPT;
    const closes = fixtureCloses(days);
    closes.ANT = closes.ANT.filter((c) => c.date >= "2026-11-19");
    render(Page, { props: { data: ok(pageFor("3m", closes, days)) } });
    expect(
      bars().find((b) => b.textContent?.includes("Anthropic"))
    ).toHaveTextContent("since 19 Nov 2026");
    expect(screen.getByTestId("ant-headline")).toHaveTextContent(
      /^Since it listed on 19 Nov 2026, Anthropic moved/
    );
  });

  test("Unavailable: the message, the timeframe control and the note, no figures", () => {
    render(Page, {
      props: {
        data: {
          ok: false,
          message: "Unavailable: price data is not configured on this server.",
          range: parseRange("ytd"),
        },
      },
    });
    expect(
      screen.getByText(
        "Unavailable: price data is not configured on this server."
      )
    ).toBeVisible();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryAllByTestId("ant-bar-row")).toEqual([]);
    expect(screen.getByRole("link", { name: "YTD" })).toHaveAttribute(
      "aria-current",
      "true"
    );
  });
});

describe("guardrail 1: today's prices always carry their time", () => {
  test("used: the as-of line, and the intraday biggest move says as of", () => {
    const closes = fixtureCloses(DEC_DAYS);
    const today = todayFor(closes);
    expect(today).not.toBeNull();
    render(Page, {
      props: { data: ok(pageFor("1w", closes, DEC_DAYS, today)) },
    });
    expect(screen.getByTestId("ant-as-of")).toHaveTextContent(
      "Today's prices are as of 1:14 pm ET, 23 Dec."
    );
    const nvda = tableRows().find((r) => r.textContent?.includes("Nvidia"));
    expect(nvda).toHaveTextContent("−20.00% on 23 Dec (as of 1:14 pm ET)");
  });

  test("not used: no as-of text anywhere", () => {
    const { container } = render(Page, {
      props: { data: ok(pageFor("1w", fixtureCloses(DEC_DAYS))) },
    });
    expect(screen.queryByTestId("ant-as-of")).toBeNull();
    expect(container.textContent).not.toMatch(/as of|Today's prices/);
  });
});

describe("guardrail 4: past moves only", () => {
  test("no advice, forecast or market-value words on the page", () => {
    const closes = fixtureCloses(DEC_DAYS);
    const { container } = render(Page, {
      props: { data: ok(pageFor("1w", closes, DEC_DAYS, todayFor(closes))) },
    });
    const text = container.textContent ?? "";
    expect(text).not.toMatch(
      /\b(buy|sell|should|recommend\w*|advice|advise|forecast\w*|predict\w*|target|outlook|will (rise|fall|move)|live)\b/i
    );
    // The ten are picked by market value, but no market value is shown.
    expect(text).not.toMatch(/\$\s?\d|\b(trillion|billion|market cap\w*)\b/i);
  });
});

describe("the route", () => {
  const saved = process.env.FT_HOMEPAGE_API_KEY;
  beforeEach(() => {
    delete process.env.FT_HOMEPAGE_API_KEY;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.FT_HOMEPAGE_API_KEY;
    else process.env.FT_HOMEPAGE_API_KEY = saved;
    vi.restoreAllMocks();
  });

  async function redirectOf(search: string) {
    try {
      await load({
        url: new URL(`http://localhost/free/ant-vs-big-tech${search}`),
      });
    } catch (e) {
      return e as { status: number; location: string };
    }
    throw new Error("no redirect");
  }

  test("the custom form's 45 days redirects to ?range=45d, the 45-day window", async () => {
    expect(await redirectOf("?n=45&unit=d")).toMatchObject({
      status: 303,
      location: "/free/ant-vs-big-tech?range=45d",
    });
    expect(parseRange("45d")).toMatchObject({ unit: "d", n: 45 });
    expect((await redirectOf("?n=3&unit=w")).location).toBe(
      "/free/ant-vs-big-tech?range=3w"
    );
    expect((await redirectOf("?n=2&unit=m")).location).toBe(
      "/free/ant-vs-big-tech?range=2m"
    );
    expect((await redirectOf("?n=abc&unit=d")).location).toBe(
      "/free/ant-vs-big-tech?range=1w"
    );
  });

  test("with no key the page is Unavailable, on the range in the URL", async () => {
    expect(
      await load({
        url: new URL("http://localhost/free/ant-vs-big-tech?range=5y"),
      })
    ).toMatchObject({
      ok: false,
      message: "Unavailable: price data is not configured on this server.",
      range: { id: "5y" },
    });
  });

  test("the page is in the /free picker", () => {
    expect(FREE_DATASETS).toContainEqual({
      id: "ant-vs-big-tech",
      label: "Anthropic vs big tech: average daily move",
      href: "/free/ant-vs-big-tech",
    });
  });
});
