/**
 * US-475: a /data/portfolios row's portfolio id, read from its name link,
 * which opens /data/portfolios/<id>. Shared by the specs that start from
 * the portfolio list.
 */
import { expect, type Locator } from "@playwright/test";

/** The row's name link: the first link that is not an action. */
export function portfolioNameLink(row: Locator): Locator {
  return row
    .first()
    .getByRole("link")
    .filter({ hasNotText: /^(Positions|Transactions|Elections)$/ })
    .first();
}

/** The portfolio id in the row's name link. */
export async function portfolioIdFromRow(row: Locator): Promise<string> {
  const href = await portfolioNameLink(row).getAttribute("href");
  const match = /\/data\/portfolios\/([0-9a-f-]{36})$/i.exec(href ?? "");
  expect(match, `name link ${href} opens /data/portfolios/<id>`).not.toBeNull();
  return match![1];
}
