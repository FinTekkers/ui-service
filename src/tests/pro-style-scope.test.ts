/**
 * US-525: the pro market-data pages reuse the merged pro kit
 * (src/styles/_pro.scss, US-521/523/524) instead of a second stylesheet:
 * every new selector stays under `.auth-shell .content-area`, so /free/*
 * and the other pro pages cannot change. (The plan's ft-pro.css was drawn
 * before that kit merged; the merged code wins.)
 */
import { describe, expect, test } from "vitest";
import * as fs from "fs";
import * as path from "path";

const PRO_SCSS = path.resolve("src/styles/_pro.scss");

// The classes US-525 adds to the shared pro kit.
const NEW_CLASSES = [
  ".pro-choices",
  ".pro-field",
  ".pro-field-label",
  ".pro-hint",
  ".pro-seg-row",
  ".pro-seg",
  ".pro-chart-tools",
  ".pro-key",
  ".pro-key-item",
  ".pro-chart",
  ".pro-table-scroll",
];

describe("US-525: pro style scope", () => {
  const scss = fs.readFileSync(PRO_SCSS, "utf-8");
  const lines = scss.split("\n");

  test("the new classes exist (a vacuous pass proves nothing)", () => {
    for (const cls of NEW_CLASSES) {
      expect(scss.includes(cls), `${cls} is in _pro.scss`).toBe(true);
    }
  });

  test("every new selector stays under .auth-shell .content-area", () => {
    const offenders: string[] = [];
    lines.forEach((line, i) => {
      if (!NEW_CLASSES.some((cls) => line.includes(cls))) return;
      if (line.trim().startsWith("//")) return;
      if (!line.includes(".auth-shell .content-area")) {
        offenders.push(`${i + 1}: ${line.trim()}`);
      }
    });
    expect(offenders).toEqual([]);
  });

  test("the pages build on the shared kit, not inline styles", () => {
    const pages = [
      "src/routes/(authenticated)/data/curves/+page.svelte",
      "src/routes/(authenticated)/data/treasury_curve/+page.svelte",
      "src/routes/(authenticated)/data/cpi_index/+page.svelte",
      "src/routes/(authenticated)/data/prices/+page.svelte",
    ];
    for (const page of pages) {
      const source = fs.readFileSync(path.resolve(page), "utf-8");
      expect(source, `${page} uses ProPageHeader`).toContain("ProPageHeader");
      expect(source, `${page} uses ProCard`).toContain("ProCard");
      expect(source, `${page} uses PlotlyChart`).toContain("PlotlyChart");
    }
  });
});
