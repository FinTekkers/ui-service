/**
 * US-475: the portfolio page's load. A portfolio the caller's key cannot
 * read is a 404 "Portfolio not found", the same as an unknown one; a failed
 * lookup is a 502 "Portfolio could not be loaded" (guardrail 2).
 *
 * @vitest-environment node
 */
import { beforeEach, describe, expect, test, vi } from "vitest";

const { loadPortfolioDetail } = vi.hoisted(() => ({
  loadPortfolioDetail: vi.fn(),
}));
vi.mock("$lib/server/portfolio-detail", () => ({ loadPortfolioDetail }));

import { load } from "../routes/(authenticated)/data/portfolios/[portfolioId=uuid]/+page.server";

const ID = "47500000-0000-4000-8000-000000000003";
const event = {
  params: { portfolioId: ID },
  locals: { user: { apiKey: "key-475" } },
} as any; // eslint-disable-line @typescript-eslint/no-explicit-any

beforeEach(() => {
  loadPortfolioDetail.mockReset();
});

describe("/data/portfolios/[portfolioId] load", () => {
  test("reads with the caller's key and returns the page data", async () => {
    loadPortfolioDetail.mockResolvedValue({ portfolio: { id: ID, name: "x" } });
    const result: any = await load(event);
    expect(loadPortfolioDetail).toHaveBeenCalledWith(ID, "key-475");
    expect(result.portfolio).toEqual({ id: ID, name: "x" });
  });

  test("not found for the key is a 404 Portfolio not found", async () => {
    loadPortfolioDetail.mockResolvedValue(null);
    await expect(load(event)).rejects.toMatchObject({
      status: 404,
      body: { message: "Portfolio not found" },
    });
  });

  test("a failed lookup is a 502", async () => {
    loadPortfolioDetail.mockImplementation(async () => {
      throw { code: 14, details: "down" };
    });
    await expect(load(event)).rejects.toMatchObject({
      status: 502,
      body: { message: "Portfolio could not be loaded" },
    });
  });
});
