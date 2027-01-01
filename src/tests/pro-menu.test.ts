/**
 * US-522: the Pro menu list — 4 groups, 12 links at today's addresses, and
 * the aria-current rules. The URLs are derived from dashboardMenuData and
 * sideBarURLText, and pinned by hand, so neither side can drift.
 */
import { afterEach, describe, expect, test } from "vitest";
import { dashboardMenuData, sideBarURLText } from "$lib/uidata";
import { proAriaCurrent, proMenuGroups } from "$lib/proMenu";
import { setBase } from "./stubs/app-paths";

const EXPECTED: [string, [string, string][]][] = [
  [
    "Holdings",
    [
      ["Portfolios", "/data/portfolios"],
      ["Positions", "/data/positions"],
      ["Transactions", "/data/transactions"],
      ["Expired options", "/data/options/expired"],
    ],
  ],
  [
    "Reference",
    [
      ["Securities", "/data/securities"],
      ["Prices", "/data/prices"],
      ["Data catalog", "/data/catalog"],
    ],
  ],
  [
    "Rates",
    [
      ["Treasuries", "/data/treasury_curve"],
      ["Curves", "/data/curves"],
      ["CPI index", "/data/cpi_index"],
    ],
  ],
  [
    "Tools",
    [
      ["Calculators", "/data/calculators"],
      ["Docs", "https://github.com/FinTekkers/ledger-models"],
    ],
  ],
];

describe("proMenuGroups", () => {
  test("has the 4 groups in order", () => {
    expect(proMenuGroups.map((g) => g.title)).toEqual(
      EXPECTED.map(([title]) => title)
    );
  });

  test("has exactly the 12 links, in order, by hand", () => {
    expect(
      proMenuGroups.map((g) => [g.title, g.links.map((l) => [l.label, l.url])])
    ).toEqual(EXPECTED);
  });

  test("URLs equal dashboardMenuData and sideBarURLText", () => {
    const byUrl = new Map(
      proMenuGroups.flatMap((g) => g.links.map((l) => [l.url, l.label]))
    );
    for (const key of [
      "portfolio",
      "position",
      "transaction",
      "expiredOptions",
      "security",
      "prices",
      "catalog",
      "treasuries",
      "curves",
      "cpiIndex",
      "calculators",
    ] as const) {
      expect(byUrl.has(dashboardMenuData[key].url), key).toBe(true);
    }
    const docs = sideBarURLText.find((e) => e.id === "documentation");
    expect(docs?.url).toBeDefined();
    expect(docs && byUrl.get(docs.url)).toBe("Docs");
  });
});

describe("proAriaCurrent", () => {
  afterEach(() => setBase(""));

  test("an exact match is the page", () => {
    expect(proAriaCurrent("/data/prices", "/data/prices")).toBe("page");
  });

  test("a sub-path is in the section, not the page", () => {
    expect(proAriaCurrent("/data/portfolios", "/data/portfolios/abc")).toBe(
      "true"
    );
  });

  test("another page matches nothing", () => {
    expect(proAriaCurrent("/data/prices", "/data/portfolios")).toBeUndefined();
    expect(proAriaCurrent("/data/prices", "/data/profile")).toBeUndefined();
  });

  test("a prefix that is not a sub-path matches nothing", () => {
    expect(proAriaCurrent("/data/curves", "/data/curves2")).toBeUndefined();
  });

  test("external URLs never match", () => {
    expect(
      proAriaCurrent(
        "https://github.com/FinTekkers/ledger-models",
        "/data/calculators"
      )
    ).toBeUndefined();
  });

  test("the base path is stripped from the pathname", () => {
    setBase("/app");
    expect(proAriaCurrent("/data/prices", "/app/data/prices")).toBe("page");
    expect(
      proAriaCurrent("/data/prices", "/app/data/portfolios")
    ).toBeUndefined();
  });
});
