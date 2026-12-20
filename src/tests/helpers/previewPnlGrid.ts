/**
 * US-392: read the rendered PositionGrid as text, for the
 * /preview/positions-pnl tests. Sortable headers are `role="button"`, so
 * columns are read from `thead th`, not by role.
 */
import { screen } from "@testing-library/svelte";

function text(el: Element | null | undefined): string {
  return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function headers(): string[] {
  return Array.from(screen.getByRole("table").querySelectorAll("thead th")).map(
    (th) => text(th).replace(/ [↑↓]$/, "")
  );
}

/** Body rows, the "Portfolio Total" row last, as header → cell text. */
export function bodyRows(): Array<Record<string, string>> {
  const names = headers();
  return Array.from(screen.getByRole("table").querySelectorAll("tbody tr")).map(
    (tr) => {
      const cells = Array.from(tr.querySelectorAll("td"));
      return Object.fromEntries(names.map((name, i) => [name, text(cells[i])]));
    }
  );
}

export function positionRows(): Array<Record<string, string>> {
  return bodyRows().filter(
    (row) => !row["Security Description"].startsWith("Portfolio Total")
  );
}

export function totalRow(): Record<string, string> {
  const total = bodyRows().find((row) =>
    row["Security Description"].startsWith("Portfolio Total")
  );
  if (!total) throw new Error("no Portfolio Total row");
  return total;
}

/** The one position row whose description (and lot, if given) match. */
export function rowOf(
  description: string,
  lot?: string
): Record<string, string> {
  const found = positionRows().filter(
    (row) =>
      row["Security Description"] === description &&
      (lot === undefined || row["Tax Lot Open Date"] === lot)
  );
  if (found.length !== 1) {
    throw new Error(`${found.length} rows for ${description} ${lot ?? ""}`);
  }
  return found[0];
}
