import { fail } from "@sveltejs/kit";
import { resolveBusinessDate, todayUtc } from "$lib/filters/businessDate";
import {
  allowedKinds,
  BOOK_KINDS,
  type AwaitingRow,
  type BookAnswer,
  type BookKind,
} from "$lib/optionExpiry";
import {
  bookExpiredOption,
  businessDateOf,
  fetchExpiredOptions,
} from "$lib/server/expiredOptions";

/**
 * US-474: expired options awaiting exercise. `load` only reads positions:
 * it never builds or sends a transaction. Booking is the `book` action, a
 * POST from the review row's Book button, one position per click.
 */
export async function load({ url, locals }) {
  const businessDate = resolveBusinessDate(url.searchParams, todayUtc());
  try {
    const { rows, closeMissing, warnings } = await fetchExpiredOptions(
      businessDate,
      locals.user?.apiKey ?? ""
    );
    return { businessDate, rows, closeMissing, warnings, error: null };
  } catch (e: any) {
    console.error("Error fetching expired options:", e?.details || e);
    return {
      businessDate,
      rows: [] as AwaitingRow[],
      closeMissing: 0,
      warnings: [] as string[],
      error: String(e?.details || e?.message || e) || "Position query failed",
    };
  }
}

export const actions = {
  /**
   * Books one listed position. Form fields: portfolioId, securityId, kind
   * (exercise, assignment or expiry) and businessDate. The row is read
   * again from the position query first and the event is built from that
   * row, never from posted quantities: a row no longer listed sends
   * nothing ("gone"). Answers { outcome, positionKey, message?, source? }.
   */
  book: async ({ request, locals }) => {
    const form = await request.formData();
    const portfolioId = String(form.get("portfolioId") ?? "");
    const securityId = String(form.get("securityId") ?? "");
    const positionKey = `${portfolioId}:${securityId}`;
    const answer = (status: number, body: BookAnswer) =>
      status === 200 ? body : fail(status, body);

    // Form actions skip the (authenticated) layout's sign-in redirect.
    const apiKey = locals.user?.apiKey;
    if (!apiKey) {
      return answer(401, {
        outcome: "invalid",
        positionKey,
        message: "Sign in to book option events",
        source: "input",
      });
    }
    const kind = String(form.get("kind") ?? "");
    const businessDate = businessDateOf(String(form.get("businessDate") ?? ""));
    if (!(BOOK_KINDS as readonly string[]).includes(kind) || !businessDate) {
      return answer(400, {
        outcome: "invalid",
        positionKey,
        message: "Choose exercise, assignment or expiry",
        source: "input",
      });
    }

    let row: AwaitingRow | undefined;
    try {
      const { rows } = await fetchExpiredOptions(businessDate, apiKey);
      row = rows.find((r) => r.positionKey === positionKey);
    } catch (e: any) {
      return answer(502, {
        outcome: "invalid",
        positionKey,
        message: `Positions could not be loaded, so nothing was booked: ${String(
          e?.details || e?.message || e
        )}`,
        source: "input",
      });
    }
    if (!row) return answer(409, { outcome: "gone", positionKey });
    if (!allowedKinds(row.side).includes(kind as BookKind)) {
      return answer(400, {
        outcome: "invalid",
        positionKey,
        message:
          row.side === "LONG"
            ? "A long option can be exercised or expire, not assigned"
            : "A short option can be assigned or expire, not exercised",
        source: "input",
      });
    }

    const result = await bookExpiredOption(row, kind as BookKind, apiKey);
    const status = {
      booked: 200,
      refused: 422,
      unclear: 504,
      gone: 409,
      invalid: 400,
    }[result.outcome];
    return answer(status, result);
  },
};
