/**
 * US-444 metric 5: /free/soma-pnl, logged out, on a desktop and at 390 px.
 * The top sentence, the period picker, the four part labels in order, the
 * notes, the links to and from Holdings, the /free dataset entry and every
 * source link. It checks no amount: the host's tenant may hold no SOMA
 * data, so the top sentence follows one rule whatever the data: it says
 * "made" or "lost" with every part available, or that the result can't be
 * stated yet with at least one part "Not available yet" and a note.
 *
 * The ledger blocks are streamed (data.streamed.pnl): a cold load can take
 * the ledger minutes, so each check waits on the top sentence's text, never
 * on a fixed delay.
 */
import { test, expect, type Page } from "@playwright/test";
import {
  FRN_LEFT_OUT,
  NOT_AVAILABLE,
  SOMA_PNL_PARTS,
  SOMA_PNL_SOURCES,
  countNotes,
} from "../../src/lib/free/somaPnl";

test.use({ storageState: { cookies: [], origins: [] } });

// Third-party requests (gtag, Google Fonts) are aborted so "networkidle"
// waits only on this server, as in free-pages.spec.ts.
test.beforeEach(async ({ page, baseURL }) => {
  const origin = new URL(baseURL ?? "http://127.0.0.1").origin;
  await page.route(
    (url) => url.origin !== origin,
    (route) => route.abort()
  );
});

const ROUTE = "/free/soma-pnl";
const TITLE = "Federal Reserve SOMA profit and loss";
const LOAD_MS = 300_000;

/** Opens the page and waits for the streamed ledger blocks and hydration. */
async function openPnl(page: Page) {
  test.setTimeout(LOAD_MS + 60_000);
  const response = await page.goto(ROUTE, { waitUntil: "commit" });
  expect(response?.status()).toBe(200);
  const headline = page.getByTestId("pnl-headline");
  await expect(headline).toBeVisible({ timeout: LOAD_MS });
  // The picker answers only once the page has hydrated.
  await page.waitForLoadState("networkidle", { timeout: LOAD_MS });
  return headline;
}

const VIEWPORTS = [
  { name: "desktop", size: { width: 1280, height: 900 } },
  { name: "390 px", size: { width: 390, height: 844 } },
];

for (const { name, size } of VIEWPORTS) {
  test(`${ROUTE} on ${name}: the top sentence, picker, four parts, notes, links and sources`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    const headline = await openPnl(page);

    await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
    const tabs = page.getByRole("navigation", { name: "SOMA pages" });
    await expect(tabs.getByRole("link", { name: "Holdings" })).toHaveAttribute(
      "href",
      "/free/soma"
    );
    await expect(
      tabs.getByRole("link", { name: "Profit and loss" })
    ).toHaveAttribute("aria-current", "page");

    // The picker: "2011 to 2025" first when any period loaded.
    const picker = page.getByRole("combobox", { name: "Period" });
    await expect(picker).toBeVisible();
    const options = await picker.locator("option").allTextContents();
    if (options.length) expect(options[0]).toBe("2011 to 2025");

    // The four parts, in the design's order.
    const parts = page.locator(".parts .part-label");
    await expect(parts).toHaveText(SOMA_PNL_PARTS.map((p) => p.label));

    // The top sentence's rule.
    const sentence = (await headline.textContent())?.trim() ?? "";
    const amounts = await page.locator(".parts .part-amount").allTextContents();
    const unavailable = amounts.filter((a) => a.trim() === NOT_AVAILABLE);
    const notes = page.getByLabel("Why some parts are not available yet");
    if (/^It (made|lost|broke even)/.test(sentence)) {
      expect(unavailable).toEqual([]);
    } else {
      expect(sentence).toMatch(/can.t be stated yet/);
      expect(unavailable.length).toBeGreaterThan(0);
      await expect(notes).toBeVisible();
      await expect(notes).toContainText("not available yet");
    }

    // The notes the guardrails name.
    await expect(page.getByTestId("frn-note")).toContainText(FRN_LEFT_OUT);
    const counts = page.getByRole("region", {
      name: "What this does and doesn’t count",
    });
    // Paper versus cash loss, the funding cost left out, and MBS only as
    // the Fed's figure.
    const [paper, funding, mbs] = countNotes();
    for (const note of [paper, funding, mbs]) {
      await expect(
        counts.getByRole("heading", { name: note.title })
      ).toBeVisible();
    }
    expect(paper.title).toMatch(/isn.t cash lost/);
    await expect(counts).toContainText("We leave that funding cost out.");
    expect(mbs.title).toBe("Mortgage bonds are left out");
    await expect(counts).toContainText("That is the Fed's figure, not ours.");
    const compare = page.getByRole("region", {
      name: "How our figures compare with the Fed’s",
    });
    await expect(compare).toContainText(
      "We work ours out from every purchase, sale and maturity"
    );
    await expect(compare).toContainText(
      "The Fed’s come from its audited annual statements."
    );

    // Every source link, https, without fetching it.
    for (const source of SOMA_PNL_SOURCES) {
      const link = compare.getByRole("link", { name: source.label });
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute("href", source.href);
      expect(source.href).toMatch(/^https:\/\//);
    }

    // The page itself never scrolls sideways; wide tables scroll in cards.
    const widths = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(widths.scroll).toBeLessThanOrEqual(widths.client);
  });
}

test(`${ROUTE}: picking 2026 to date changes the top sentence's period`, async ({
  page,
}) => {
  const headline = await openPnl(page);
  const picker = page.getByRole("combobox", { name: "Period" });
  const options = await picker.locator("option").allTextContents();
  if (!options.includes("2026 to date")) {
    // No period loaded (every date failed): the picker is off and the
    // sentence says why.
    await expect(picker).toBeDisabled();
    await expect(headline).toContainText("can’t be stated yet");
    return;
  }
  await expect(picker).toHaveValue("all");
  await expect(headline).toContainText("2011 to 2025");
  await picker.selectOption({ label: "2026 to date" });
  await expect(headline).toContainText("in 2026, to");
  await expect(headline).not.toContainText("2011 to 2025");
  await expect(page.locator(".parts .total")).toContainText("2026 to date");
});

test("Holdings ↔ Profit and loss: the tabs link both ways", async ({
  page,
}) => {
  test.setTimeout(LOAD_MS + 60_000);
  await page.goto("/free/soma");
  await page.waitForLoadState("networkidle");
  const tabs = page.getByRole("navigation", { name: "SOMA pages" });
  await expect(tabs.getByRole("link", { name: "Holdings" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  await tabs.getByRole("link", { name: "Profit and loss" }).click();
  await page.waitForURL(`**${ROUTE}`, { timeout: LOAD_MS });
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();

  await page
    .getByRole("navigation", { name: "SOMA pages" })
    .getByRole("link", { name: "Holdings" })
    .click();
  await page.waitForURL("**/free/soma", { timeout: LOAD_MS });
  await expect(
    page.getByRole("heading", { name: "What is the Federal Reserve SOMA?" })
  ).toBeVisible();
});

test("/free's dataset list opens /free/soma-pnl", async ({ page }) => {
  test.setTimeout(LOAD_MS + 60_000);
  await page.goto("/free");
  // The picker opens only once the page has hydrated.
  await page.waitForLoadState("networkidle");
  const picker = page.getByRole("button", { name: /Public dataset/ });
  await picker.click();
  await expect(picker).toHaveAttribute("aria-expanded", "true");
  await page.getByRole("link", { name: TITLE }).click();
  await page.waitForURL(`**${ROUTE}`, { timeout: LOAD_MS });
  await expect(page.getByRole("heading", { name: TITLE })).toBeVisible();
});
