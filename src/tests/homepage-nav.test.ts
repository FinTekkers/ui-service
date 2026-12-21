/**
 * US-407: the homepage renders the shared public nav (FreeNav) with
 * current="home", so its header matches /free, /benchmark and /contactus
 * and highlights no link. Its old copy, HomeNav, is gone.
 *
 * The homepage's data dependencies are stubbed as in
 * homepage-aapl-chart.test.ts, so LiveData pulls in no real gRPC clients.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { render, screen, within } from "@testing-library/svelte";
import { describe, expect, test, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  FetchSecurity: vi.fn(),
  FetchSecurityUniverse: vi.fn(),
  getServiceConnection: vi.fn(),
  PriceClient: vi.fn(),
  SecurityService: vi.fn(),
  newPlot: vi.fn(),
}));

vi.mock("$lib/security", () => ({
  FetchSecurity: mocks.FetchSecurity,
  FetchSecurityUniverse: mocks.FetchSecurityUniverse,
}));
vi.mock("$lib/grpc-auth", () => ({
  getServiceConnection: mocks.getServiceConnection,
}));
vi.mock(
  "@fintekkers/ledger-models/node/fintekkers/services/price-service/price_service_grpc_pb.js",
  () => ({ PriceClient: mocks.PriceClient })
);
vi.mock(
  "@fintekkers/ledger-models/node/wrappers/services/security-service/SecurityService",
  () => ({ SecurityService: mocks.SecurityService })
);
vi.mock("plotly.js-dist", () => ({
  newPlot: mocks.newPlot,
  default: { newPlot: mocks.newPlot },
}));

import HomePage from "../routes/+page.svelte";

const REPO_ROOT = path.resolve(__dirname, "../..");
const SRC = path.join(REPO_ROOT, "src");
const SOURCE_FILE = /\.(ts|js|svelte)$/;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

function primaryNav() {
  // The empty state: no closes, so no chart is drawn.
  render(HomePage, { props: { data: { closes: [] } } });
  return screen.getByRole("navigation", { name: "Primary" });
}

describe("homepage nav", () => {
  test("has exactly the shared Primary nav links, in order", () => {
    const links = within(primaryNav()).getAllByRole("link");
    // The first link is the Fintekkers logo, back to /.
    expect(links[0]).toHaveAttribute("href", "/");
    expect(
      links.slice(1).map((a) => [a.textContent?.trim(), a.getAttribute("href")])
    ).toEqual([
      ["Free data explorer", "/free"],
      ["AI Benchmark", "/benchmark"],
      ["Pro register/login", "/login"],
      ["Contact", "/contactus"],
    ]);
  });

  test("no nav link has aria-current", () => {
    const links = within(primaryNav()).getAllByRole("link");
    expect(links).toHaveLength(5);
    for (const link of links) {
      expect(link.hasAttribute("aria-current")).toBe(false);
    }
  });

  test("HomeNav is deleted and nothing under src/ imports it", () => {
    expect(existsSync(path.join(SRC, "components/home/HomeNav.svelte"))).toBe(
      false
    );
    const importers = walk(SRC)
      .filter((file) => SOURCE_FILE.test(file) && file !== __filename)
      .filter((file) => /import[^;]*HomeNav/.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(REPO_ROOT, file));
    expect(importers).toEqual([]);
  });
});
