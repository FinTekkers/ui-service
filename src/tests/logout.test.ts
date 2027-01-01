/**
 * US-522: GET /logout ends every kind of session — it clears the Google
 * `session` cookie, the password/API-key `ft_api_key` cookie and the saved
 * name — then redirects to /login.
 */
import { describe, expect, test, vi } from "vitest";
import { GET } from "../routes/logout/+server";

describe("GET /logout", () => {
  test("clears session, ft_api_key and ft_user_name, then 302s to /login", async () => {
    const deleted: [string, object?][] = [];
    const cookies = {
      delete: vi.fn((name: string, opts?: object) => {
        deleted.push([name, opts]);
      }),
    };
    let thrown: { status?: number; location?: string } | undefined;
    try {
      await GET({ cookies } as never);
    } catch (e) {
      thrown = e as { status?: number; location?: string };
    }
    expect(thrown?.status).toBe(302);
    expect(thrown?.location).toBe("/login");
    expect(deleted.map(([name]) => name).sort()).toEqual([
      "ft_api_key",
      "ft_user_name",
      "session",
    ]);
    for (const [, opts] of deleted) {
      expect(opts).toMatchObject({ path: "/" });
    }
  });
});
