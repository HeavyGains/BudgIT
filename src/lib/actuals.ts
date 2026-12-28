/**
 * Predicted vs actual: a month's checking balance as it was forecast on
 * the 1st, beside what really happened, and why the two differ. The
 * reasons always add up to the exact gap. Pure functions, no database, so
 * they are easy to test and can run in the browser for any day you pick.
 */
import { addDays, daysBetween } from "./recurrence";
import { daysInMonth } from "./usual";

/** What a forecast expected to move checking. Signed cents: money out is negative. */
export type PlanLine = {
  kind: "bill" | "pay" | "card" | "everyday";
  label: string;
  /** Bills, pay and card: what the real transaction is matched on. */
  match: string | null;
  /** Everyday: the category. */
  category: string | null;
  /** null = spread evenly over the month. */
  on: string | null;
  cents: number;
};

/** A real checking transaction. */
export type RealTx = {
  id: number;
  date: string;
  label: string;
  match: string | null;
  cents: number;
  /** Money in with nothing to match, money passing through, and so on: the row it falls in when no plan line claims it. */
  other: { key: string; label: string } | null;
  /** Its categories otherwise; more than one when it is split. */
  parts: { category: string | null; label: string; cents: number }[];
};

export type MonthData = {
  /** "2026-12" */
  month: string;
  /** The day the forecast was saved, or null when it was redone from what was known before the 1st. */
  savedOn: string | null;
  /** Checking going into the 1st: both lines start here. */
  startCents: number;
  /** Last day with real numbers. */
  through: string;
  lines: PlanLine[];
  /** The month's transactions, plus a few days after it so a late bill can be found. */
  txs: RealTx[];
  /** Rows tagged as one-offs nobody could plan for: a category name, "" for Uncategorized, or another row's key like "__card". */
  unforeseen: string[];
};

export type DayPoint = { date: string; planCents: number; /** null after the last day with real numbers. */ actualCents: number | null };

const monthEnd = (month: string) => `${month}-${daysInMonth(`${month}-01`)}`;

/** What a line has moved checking by the end of a day. */
function planBy(l: PlanLine, month: string, day: string): number {
  if (l.on !== null) return l.on <= day ? l.cents : 0;
  return Math.round((l.cents * Number(day.slice(8))) / daysInMonth(`${month}-01`));
}

/** Both balances at the end of each day of the month. */
export function dayPoints(m: MonthData): DayPoint[] {
  const out: DayPoint[] = [];
  for (let date = `${m.month}-01`; date <= monthEnd(m.month); date = addDays(date, 1)) {
    const planCents = m.startCents + m.lines.reduce((t, l) => t + planBy(l, m.month, date), 0);
    const actualCents = date > m.through ? null : m.startCents + m.txs.reduce((t, x) => t + (x.date <= date ? x.cents : 0), 0);
    out.push({ date, planCents, actualCents });
  }
  return out;
}

/** How far a real charge can land from its expected day, and still be that bill. */
export const MATCH_DAYS = 15;
/** A bill's amount can move, but a charge over 3 times off is something else. */
const MATCH_RATIO = 3;

/** Pairs each expected bill, paycheck and card payment with the real transaction closest to its day. */
export function pairUp(lines: PlanLine[], txs: RealTx[]): Map<PlanLine, RealTx> {
  const options = lines.flatMap((line) =>
    line.on === null || line.match === null
      ? []
      : txs.flatMap((tx) => {
          const days = Math.abs(daysBetween(line.on!, tx.date));
          const sizes = [Math.abs(line.cents), Math.abs(tx.cents)];
          const ratio = Math.max(...sizes) / Math.max(1, Math.min(...sizes));
          const fits = tx.match === line.match && tx.cents > 0 === line.cents > 0 && days <= MATCH_DAYS && (line.kind !== "bill" || ratio <= MATCH_RATIO);
          return fits ? [{ line, tx, days, ratio }] : [];
        }),
  );
  options.sort((a, b) => a.days - b.days || a.ratio - b.ratio);
  const out = new Map<PlanLine, RealTx>();
  const used = new Set<RealTx>();
  for (const { line, tx } of options) {
    if (out.has(line) || used.has(tx)) continue;
    out.set(line, tx);
    used.add(tx);
  }
  return out;
}

export type Reason = "timing" | "amounts" | "everyday" | "unplanned";

export type GapRow = {
  key: string;
  label: string;
  /** What it adds to (or takes from) the real balance compared with the forecast. */
  cents: number;
  planCents: number;
  actualCents: number;
  why: { kind: "early" | "late" | "due" | "missing" | "amount" | "spread" | "dated" | "new"; expected: string | null; came: string | null };
  /** Everyday and unplanned rows: how many charges, and the biggest. */
  count: number;
  biggest: { label: string; date: string; cents: number }[];
  /** What an "unforeseen" tag on it is saved under; null when it can't be tagged. */
  tag: string | null;
  unforeseen: boolean;
};

export type Gap = {
  date: string;
  planCents: number;
  actualCents: number;
  /** actual - predicted. The groups add up to exactly this. */
  gapCents: number;
  /** The gap with unforeseen rows left out. */
  tunedCents: number;
  groups: { reason: Reason; cents: number; rows: GapRow[] }[];
};

/** Why the real balance differs from the predicted one at the end of a day. */
export function explain(m: MonthData, date: string): Gap {
  const rows: Record<Reason, GapRow[]> = { timing: [], amounts: [], everyday: [], unplanned: [] };
  const pairs = pairUp(m.lines, m.txs);
  const claimed = new Set([...pairs.values()]);

  m.lines.forEach((l, i) => {
    if (l.kind === "everyday") return;
    const tx = pairs.get(l);
    const planCents = planBy(l, m.month, date);
    const actualCents = tx && tx.date <= date ? tx.cents : 0;
    const cents = actualCents - planCents;
    if (!cents) return;
    // Known by now only: a bill that comes later is still just "not here yet" on this day.
    const came = tx && tx.date <= m.through ? tx.date : null;
    const waiting = !tx && daysBetween(l.on!, m.through) <= MATCH_DAYS;
    const kind = planCents && actualCents ? "amount" : actualCents ? "early" : tx ? "late" : waiting ? "due" : "missing";
    const reason: Reason = kind === "amount" || kind === "missing" ? "amounts" : "timing";
    // Four paychecks each a bit off read as one row.
    const same = kind === "amount" ? rows.amounts.find((r) => r.key === `${l.kind}:${l.match}:amount`) : undefined;
    if (same) {
      same.cents += cents;
      same.planCents += planCents;
      same.actualCents += actualCents;
      same.count += 1;
      return;
    }
    rows[reason].push({ key: `${l.kind}:${l.match}:${kind === "amount" ? kind : i}`, label: l.label, cents, planCents, actualCents, why: { kind, expected: l.on, came }, count: actualCents ? 1 : 0, biggest: [], tag: null, unforeseen: false });
  });

  // Everything else goes by category: what its budget expected by now against every charge in it.
  type Bucket = { label: string; plan: number; lines: PlanLine[]; charges: { label: string; date: string; cents: number }[] };
  const buckets = new Map<string, Bucket>();
  const bucket = (key: string, label: string) => {
    if (!buckets.has(key)) buckets.set(key, { label, plan: 0, lines: [], charges: [] });
    return buckets.get(key)!;
  };
  for (const l of m.lines) {
    if (l.kind !== "everyday") continue;
    const b = bucket(l.category ?? "", l.label);
    b.lines.push(l);
    b.plan += planBy(l, m.month, date);
  }
  for (const tx of m.txs) {
    if (tx.date > date || claimed.has(tx)) continue;
    if (tx.other) bucket(tx.other.key, tx.other.label).charges.push({ label: tx.label, date: tx.date, cents: tx.cents });
    else for (const p of tx.parts) bucket(p.category ?? "", p.label).charges.push({ label: tx.label, date: tx.date, cents: p.cents });
  }
  const tagged = new Set(m.unforeseen);
  for (const [key, b] of buckets) {
    const actualCents = b.charges.reduce((t, c) => t + c.cents, 0);
    const cents = actualCents - b.plan;
    if (!cents) continue;
    rows[b.lines.length ? "everyday" : "unplanned"].push({
      key,
      label: b.label,
      cents,
      planCents: b.plan,
      actualCents,
      why: { kind: !b.lines.length ? "new" : b.lines.every((l) => l.on === null) ? "spread" : "dated", expected: null, came: null },
      count: b.charges.length,
      biggest: [...b.charges].sort((x, y) => Math.abs(y.cents) - Math.abs(x.cents)).slice(0, 2),
      tag: key,
      unforeseen: tagged.has(key),
    });
  }

  const groups = (Object.keys(rows) as Reason[])
    .map((reason) => ({ reason, cents: rows[reason].reduce((t, r) => t + r.cents, 0), rows: rows[reason].sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents)) }))
    .filter((g) => g.rows.length)
    .sort((a, b) => Math.abs(b.cents) - Math.abs(a.cents));
  const gapCents = groups.reduce((t, g) => t + g.cents, 0);
  const planCents = m.startCents + m.lines.reduce((t, l) => t + planBy(l, m.month, date), 0);
  const skipped = groups.flatMap((g) => g.rows).reduce((t, r) => t + (r.unforeseen ? r.cents : 0), 0);
  return { date, planCents, actualCents: planCents + gapCents, gapCents, tunedCents: gapCents - skipped, groups };
}

/** Rows that aren't a category, by the key their tag is saved under. */
export const OTHER_ROWS = { card: "__card", through: "__through", movedIn: "__moved_in", in: "__in" } as const;

/** The last day to compare: the month's end, or the last day with real numbers. */
export function lastDay(m: Pick<MonthData, "month" | "through">): string {
  const end = monthEnd(m.month);
  return m.through < end ? m.through : end;
}
