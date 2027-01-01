/**
 * US-526: the not-found page's way home — the portfolios when signed in,
 * the Free data explorer when not.
 */
import { describe, expect, test } from "vitest";
import { homeLinkFor } from "$lib/notFoundLink";

describe("homeLinkFor", () => {
  test("signed in links to the portfolios", () => {
    expect(homeLinkFor(true)).toEqual({
      href: "/data/portfolios",
      label: "Go to your portfolios",
    });
  });

  test("signed out links to the Free data explorer", () => {
    expect(homeLinkFor(false)).toEqual({
      href: "/free",
      label: "Go to the Free data explorer",
    });
  });
});
