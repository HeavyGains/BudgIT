/**
 * A day-by-day balance line for one account: what it was (from each row's
 * running balance and any saved balances) and where it's heading at the
 * recent pace. Pure, so it is easy to test.
 */
import { addDays } from "./recurrence";

export type BalanceRow = { date: string; balanceCents: number; amountCents: number; label: string };

export type BalancePoint = {
  date: string;
  cents: number;
  /** After today: a projection, not a fact. */
  future: boolean;
  items: { label: string; cents: number }[];
};

export type BalanceSeriesOptions = {
  /** Saved balances (statements, the Accounts screen), in the same sign as the rows. */
  snapshots?: { date: string; cents: number }[];
  /** How the balance moves a month from today on; 0 or null draws no projection. */
  monthlyChangeCents?: number | null;
  /** Days to project. */
  horizon?: number;
  /** Stop the projection here, like a card reaching $0. */
  floor?: number | null;
  /**
   * Work every row's balance out from this one known balance and the
   * amounts, for accounts whose files carry no trustworthy running balance.
   */
  anchor?: { date: string; cents: number } | null;
  /** One-off changes ahead, like a planned card payment (same sign as the balance). */
  steps?: { date: string; cents: number; label: string }[];
};

export function balanceSeries(rows: BalanceRow[], today: string, opts: BalanceSeriesOptions = {}): BalancePoint[] {
  const snaps = [...(opts.snapshots ?? [])].filter((s) => s.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  let sorted = [...rows].filter((r) => r.date <= today).sort((a, b) => a.date.localeCompare(b.date));
  const anchor = opts.anchor;
  if (anchor) {
    let after = anchor.cents + sorted.filter((r) => r.date > anchor.date).reduce((t, r) => t + r.amountCents, 0);
    sorted = sorted
      .reverse()
      .map((r) => {
        const row = { ...r, balanceCents: after };
        after -= r.amountCents;
        return row;
      })
      .reverse();
  }
  const first = [sorted[0]?.date, snaps[0]?.date].filter(Boolean).sort()[0];
  if (!first) return [];
  const lastRow = sorted.at(-1)?.date ?? "";
  const out: BalancePoint[] = [];
  let cents = sorted[0]?.date === first ? sorted[0].balanceCents - sorted[0].amountCents : snaps[0].cents;
  let i = 0;
  for (let date = first; date <= today; date = addDays(date, 1)) {
    const items: BalancePoint["items"] = [];
    for (; i < sorted.length && sorted[i].date === date; i++) {
      cents = sorted[i].balanceCents;
      items.push({ label: sorted[i].label, cents: sorted[i].amountCents });
    }
    // A saved balance counts once it's the newest thing known.
    const snap = snaps.filter((s) => s.date === date).at(-1);
    if (snap && date >= lastRow) cents = snap.cents;
    out.push({ date, cents, future: false, items });
  }
  const perDay = (opts.monthlyChangeCents ?? 0) / 30.44;
  const steps = (opts.steps ?? []).filter((s) => s.date > today);
  if (perDay || steps.length) {
    const start = cents;
    let stepped = 0;
    for (let n = 1; n <= (opts.horizon ?? 365); n++) {
      const date = addDays(today, n);
      const items = steps.filter((s) => s.date === date).map((s) => ({ label: s.label, cents: s.cents }));
      stepped += items.reduce((t, s) => t + s.cents, 0);
      let next = Math.round(start + stepped + perDay * n);
      const floor = opts.floor;
      // Only a floor the line is heading toward stops it.
      const done = Boolean(perDay) && floor !== null && floor !== undefined && (perDay < 0 ? start > floor && next <= floor : start < floor && next >= floor);
      if (done) next = floor!;
      out.push({ date, cents: next, future: true, items });
      if (done) break;
    }
  }
  return out;
}

/** The average monthly change across the rows, for a "your recent pace" projection. */
export function monthlyPace(rows: BalanceRow[], today: string): number | null {
  if (rows.length < 2) return null;
  const first = rows.reduce((a, r) => (r.date < a ? r.date : a), rows[0].date);
  const days = (Date.parse(today) - Date.parse(first)) / 86_400_000;
  if (days < 28) return null;
  return Math.round((rows.reduce((t, r) => t + r.amountCents, 0) * 30.44) / days);
}
