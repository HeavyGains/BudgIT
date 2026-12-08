/** Matching rows from different sources (CSV, PDF statement, bank feed) that are the same transaction. */

const DAY = 86_400_000;

/**
 * Which rows have no saved match: same amount, dates within `days` of each
 * other. Each saved row matches at most one row, so two same-day $5
 * coffees stay two rows. Returns the indexes of the unmatched rows.
 */
export function unmatched(rows: { dates: string[]; amountCents: number }[], saved: { date: string; amountCents: number }[], days: number): number[] {
  const left = [...saved];
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= days * DAY;
  return rows.flatMap((r, i) => {
    const at = left.findIndex((s) => s.amountCents === r.amountCents && r.dates.some((d) => near(s.date, d)));
    if (at < 0) return [i];
    left.splice(at, 1);
    return [];
  });
}
