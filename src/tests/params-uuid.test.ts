/**
 * US-417: /data/securities/[id=uuid] matches only a hyphenated UUID, so a
 * bad id is a real 404 for the page and its __data.json alike.
 */
import { describe, expect, test } from "vitest";
import { match } from "../params/uuid";

describe("US-417: uuid param matcher", () => {
  test("matches a hyphenated UUID, either case", () => {
    expect(match("41700000-0000-4000-8000-000000000001")).toBe(true);
    expect(match("3F6A2C1E-8B4D-4E7A-9C21-5D0E7B9A1F42")).toBe(true);
  });

  test.each([
    "not-a-uuid",
    "",
    "41700000000040008000000000000001",
    "41700000-0000-4000-8000-00000000000",
    "41700000-0000-4000-8000-0000000000011",
    "g1700000-0000-4000-8000-000000000001",
  ])("rejects %j", (param) => {
    expect(match(param)).toBe(false);
  });
});
