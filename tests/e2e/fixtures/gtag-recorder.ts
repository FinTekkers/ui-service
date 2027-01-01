/**
 * US-531: swaps `window.gtag` for a recorder before any page script runs,
 * so browser tests can assert the sign-in events without touching Google
 * Analytics. The exposed function outlives navigations, so events sent
 * just before the Google redirect are still captured. Each call records
 * the page path, proving success events fire on the first page shown.
 */
import { expect, type Page } from "@playwright/test";

export interface GtagCall {
  event: string;
  params: Record<string, unknown>;
  /** `location.pathname` where the call was made. */
  path: string;
}

export interface GtagRecorder {
  calls: GtagCall[];
  /** Extra secret values that must never appear in any call. */
  banned: string[];
}

export async function installGtagRecorder(page: Page): Promise<GtagRecorder> {
  const recorder: GtagRecorder = { calls: [], banned: [] };
  await page.exposeFunction("__gtagRecord", (args: unknown[], path: string) => {
    const [, event, params] = args as [string, string, Record<string, unknown>];
    recorder.calls.push({ event, params: params ?? {}, path });
  });
  await page.addInitScript(() => {
    (window as any).__gtagCalls = [];
    (window as any).gtag = (...args: unknown[]) => {
      (window as any).__gtagCalls.push(args);
      (window as any).__gtagRecord(args, window.location.pathname);
    };
  });
  return recorder;
}

/** Waits until the page has recorded at least `n` calls. No fixed sleeps. */
export async function waitForGtagCalls(page: Page, n: number): Promise<void> {
  await page.waitForFunction(
    (count) => ((window as any).__gtagCalls ?? []).length >= count,
    n
  );
}

const ALLOWED_PARAM_KEYS = new Set(["method", "reason", "transport_type"]);

/**
 * Metric 4: no event holds a name, email address, session key or token,
 * Google code or state. Checks the key allow-list, the e2e secrets, the
 * test's own secrets, and token/URL shapes, on every recorded call.
 */
export function expectNoPersonalData(recorder: GtagRecorder): void {
  const banned = [
    process.env.FT_E2E_EMAIL,
    process.env.FT_E2E_API_KEY,
    ...recorder.banned,
  ].filter((value): value is string => !!value);
  for (const call of recorder.calls) {
    for (const key of Object.keys(call.params)) {
      expect(
        ALLOWED_PARAM_KEYS.has(key),
        `unexpected gtag param key ${key}`
      ).toBe(true);
    }
    const text = JSON.stringify([call.event, call.params]);
    expect(text, "event holds @").not.toContain("@");
    expect(text, "event holds a URL").not.toMatch(/https?:/);
    expect(text, "event holds a token-like run").not.toMatch(
      /[A-Za-z0-9_-]{24,}/
    );
    for (const value of banned) {
      expect(text, "event holds a banned value").not.toContain(value);
    }
  }
}
