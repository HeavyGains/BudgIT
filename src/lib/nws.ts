/**
 * Needs / Wants / Savings: where a month's take-home pay went, sorted by
 * each category's bucket, against targets like 50/30/20. Pure functions,
 * tested without the database.
 */
import type { CatSpend } from "./usual";

export type Bucket = "need" | "want" | "save";
export const BUCKETS: { key: Bucket; label: string }[] = [
  { key: "need", label: "Needs" },
  { key: "want", label: "Wants" },
  { key: "save", label: "Savings & debt" },
];
export const bucketLabel = (b: Bucket | null) => BUCKETS.find((x) => x.key === b)?.label ?? "Not sorted";

/** Share of take-home pay for each bucket, in whole percent. */
export type Targets = Record<Bucket, number>;
export const DEFAULT_TARGETS: Targets = { need: 50, want: 30, save: 20 };
export const TARGETS_KEY = "nws_targets";

export function parseTargets(raw: string | null | undefined): Targets {
  try {
    const t = JSON.parse(raw ?? "");
    if ([t.need, t.want, t.save].every((n) => Number.isInteger(n) && n >= 0 && n <= 100) && t.need + t.want + t.save === 100) return { need: t.need, want: t.want, save: t.save };
  } catch {}
  return DEFAULT_TARGETS;
}

export type NwsMonth = {
  /** First day of the month. */
  month: string;
  /** Through this day (the month's last day, or today for this month). */
  through: string;
  incomeCents: number;
  needCents: number;
  wantCents: number;
  /** Spending in categories marked Savings & debt, like Debt payments. */
  saveSpentCents: number;
  /** Spending in categories not sorted yet, and Uncategorized. */
  unsortedCents: number;
  /** Take-home pay nothing spent: kept, or moved to savings. Negative = spent more than came in. */
  leftCents: number;
};

/** One month's spending sorted into buckets. Transfers are not spending: money moved to savings shows up in what's left. */
export function nwsMonth(spends: CatSpend[], incomeCents: number, bucketOf: (category: string | null) => Bucket | null, month: string, through: string): NwsMonth {
  const t = { need: 0, want: 0, save: 0, none: 0 };
  for (const s of spends) {
    if (s.date < month || s.date > through) continue;
    t[bucketOf(s.category) ?? "none"] += s.cents;
  }
  return {
    month,
    through,
    incomeCents,
    needCents: t.need,
    wantCents: t.want,
    saveSpentCents: t.save,
    unsortedCents: t.none,
    leftCents: incomeCents - t.need - t.want - t.save - t.none,
  };
}

/** A bucket as a share of income, in whole percent; null with no income. */
export const share = (cents: number, incomeCents: number) => (incomeCents > 0 ? Math.round((cents / incomeCents) * 100) : null);

/** Savings & debt as it counts against its target: what went to debt categories plus what was left over. */
export const savedCents = (m: NwsMonth) => m.saveSpentCents + Math.max(0, m.leftCents);
