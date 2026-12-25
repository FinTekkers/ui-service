/**
 * US-474 guardrail 3: the Book button's state machine in $lib/optionExpiry,
 * which the page's use:enhance callback runs (Vitest's enhance stub is a
 * no-op, so the logic is tested here; the browser journey is
 * tests/e2e/options-expired.spec.ts).
 *
 * - A click while a request runs, or before the reload after an answer has
 *   landed, sends nothing.
 * - booked, refused, unclear and gone each end the request and reload the
 *   list; Book stays disabled until reloadDone.
 * - The answer is read from its outcome, never from the HTTP status.
 */
import { describe, expect, test } from "vitest";
import {
  answerOf,
  bookSubmit,
  canBook,
  GONE_TEXT,
  INITIAL_BOOK_STATE,
  reloadDone,
  startBooking,
  UNCLEAR_TEXT,
  type BookAnswer,
} from "$lib/optionExpiry";

const KEY = "p1:s1";

function booking() {
  const started = startBooking(INITIAL_BOOK_STATE);
  if (!started) throw new Error("Book should start from the initial state");
  return started;
}

describe("startBooking", () => {
  test("starts from rest, then refuses a second click while the request runs", () => {
    const started = booking();
    expect(started.booking).toBe(true);
    expect(canBook(started)).toBe(false);
    expect(startBooking(started)).toBeNull();
  });

  test("refuses a click while the list is reloading", () => {
    const { state } = bookSubmit(booking(), {
      outcome: "booked",
      positionKey: KEY,
    });
    expect(startBooking(state)).toBeNull();
    expect(startBooking(reloadDone(state))).not.toBeNull();
  });
});

describe("bookSubmit", () => {
  const cases: [BookAnswer, unknown][] = [
    [{ outcome: "booked", positionKey: KEY }, null],
    [
      {
        outcome: "refused",
        positionKey: KEY,
        message: "Assignment refused: the call is not covered.",
        source: "server",
      },
      {
        positionKey: KEY,
        text: "Assignment refused: the call is not covered.",
        source: "server",
      },
    ],
    [
      { outcome: "unclear", positionKey: KEY },
      { positionKey: null, text: UNCLEAR_TEXT, source: "page" },
    ],
    [
      { outcome: "gone", positionKey: KEY },
      { positionKey: null, text: GONE_TEXT, source: "page" },
    ],
  ];

  test.each(cases)(
    "%o ends the request, reloads, and keeps Book disabled until the reload lands",
    (answer, notice) => {
      const { state, reload } = bookSubmit(booking(), answer);
      expect(reload).toBe(true);
      expect(state).toEqual({ booking: false, reloading: true, notice });
      expect(canBook(state)).toBe(false);
      const rested = reloadDone(state);
      expect(canBook(rested)).toBe(true);
      // The message stays with its row after the reload.
      expect(rested.notice).toEqual(notice);
    }
  );
});

describe("answerOf", () => {
  test("reads the outcome, not the status", () => {
    expect(
      answerOf(
        {
          type: "failure",
          data: {
            outcome: "refused",
            positionKey: KEY,
            message: "no",
            source: "server",
          },
        },
        KEY
      )
    ).toEqual({
      outcome: "refused",
      positionKey: KEY,
      message: "no",
      source: "server",
    });
    expect(
      answerOf(
        { type: "failure", data: { outcome: "booked", positionKey: KEY } },
        KEY
      )
    ).toEqual({
      outcome: "booked",
      positionKey: KEY,
    });
  });

  test("an error, a reply with no outcome or an unknown outcome is unclear", () => {
    expect(answerOf({ type: "error" }, KEY)).toEqual({
      outcome: "unclear",
      positionKey: KEY,
    });
    expect(answerOf({ type: "success", data: { outcome: "ok" } }, KEY)).toEqual(
      {
        outcome: "unclear",
        positionKey: KEY,
      }
    );
    expect(answerOf({ type: "success" }, KEY)).toEqual({
      outcome: "unclear",
      positionKey: KEY,
    });
  });
});
