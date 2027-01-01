/**
 * US-526: the security dry run authenticates like the confirm. Without the
 * signed-in user's API key the broker answers UNAUTHENTICATED ("API key
 * required") and the delete confirmation never opens — on /data/securities
 * and on a security's own page, which share these actions.
 */
import { describe, expect, test, vi, beforeEach } from "vitest";

vi.mock("$lib/security-delete", () => ({ deleteSecurity: vi.fn() }));

import { deleteSecurity } from "$lib/security-delete";
import { securityDeleteActions } from "$lib/server/securityDeleteActions";

const mockDelete = vi.mocked(deleteSecurity);

const UUID_HEX = "aa".repeat(16);

function dryRunEvent(apiKey: string | undefined) {
  const form = new FormData();
  form.append("uuidHex", UUID_HEX);
  return {
    request: new Request("http://localhost/data/securities?/dryRun", {
      method: "POST",
      body: form,
    }),
    locals: {
      user:
        apiKey === undefined
          ? null
          : { apiKey, id: "user-1", email: "a@example.invalid" },
    },
  };
}

beforeEach(() => {
  mockDelete.mockReset();
  mockDelete.mockResolvedValue({
    success: true,
    totalCount: 0,
    affectedEntities: [],
    warnings: [],
  });
});

describe("securityDeleteActions.dryRun", () => {
  test("passes the signed-in user's API key to deleteSecurity", async () => {
    const out = await securityDeleteActions.dryRun(
      dryRunEvent("key-1") as never
    );
    expect(mockDelete).toHaveBeenCalledTimes(1);
    expect(mockDelete).toHaveBeenCalledWith(UUID_HEX, true, false, "key-1");
    expect(out).toMatchObject({ uuidHex: UUID_HEX });
  });

  test("without a user the key is undefined, like the confirm", async () => {
    await securityDeleteActions.dryRun(dryRunEvent(undefined) as never);
    expect(mockDelete).toHaveBeenCalledWith(UUID_HEX, true, false, undefined);
  });

  test("without a uuid nothing is sent", async () => {
    const form = new FormData();
    const out = await securityDeleteActions.dryRun({
      request: new Request("http://localhost/data/securities?/dryRun", {
        method: "POST",
        body: form,
      }),
      locals: { user: { apiKey: "key-1" } },
    } as never);
    expect(mockDelete).not.toHaveBeenCalled();
    expect(out).toMatchObject({
      deleteResult: expect.objectContaining({ error: "Missing UUID" }),
    });
  });
});
