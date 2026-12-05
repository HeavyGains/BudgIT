/**
 * Category budgets for the forecast: what each spending category usually
 * costs a month, not counting its bills (they are forecast on their own).
 * Pure functions, no database, so they are easy to test.
 */
import { addDays } from "./recurrence";

/** One piece of spending: a whole transaction, or its part in one category when it is split. */
export type Spend = {
  txId: number;
  date: string;
  vendor: string;
  /** null = Uncategorized. */
  category: string | null;
  /** Positive cents spent. */
  cents: number;
  /** Where it was paid from. */
  account: "checking" | "card" | "other";
  /** Split across categories; this is one piece. */
  split?: boolean;
  /** Part of a bill BudgIT tracks: forecast as the bill, so left out here. */
  bill: boolean;
};

/** How far back suggestions look. */
export const BUDGET_DAYS = 90;

export type Suggestion = {
  category: string | null;
  /** Recent monthly average, without bills and the charges you left out. */
  monthlyCents: number;
  /** Share of that spending paid from checking (the rest went on the card), 0 to 1. */
  checkingShare: number;
  /** The spending it was worked out from, newest first, with bills (shown, not counted). */
  spends: Spend[];
};

/** Recent monthly spending per category, from the last BUDGET_DAYS days up to `end`. */
export function suggest(spends: Spend[], end: string, exclude: Map<string | null, Set<number>>): Suggestion[] {
  const from = addDays(end, -BUDGET_DAYS + 1);
  const by = new Map<string | null, Spend[]>();
  for (const s of spends) {
    if (s.date < from || s.date > end) continue;
    by.set(s.category, [...(by.get(s.category) ?? []), s]);
  }
  return [...by].map(([category, list]) => {
    const kept = list.filter((s) => !s.bill && !exclude.get(category)?.has(s.txId));
    const total = kept.reduce((t, s) => t + s.cents, 0);
    const checking = kept.filter((s) => s.account === "checking").reduce((t, s) => t + s.cents, 0);
    return {
      category,
      monthlyCents: Math.round((total * 30.44) / BUDGET_DAYS),
      checkingShare: total ? checking / total : 1,
      spends: [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.txId - a.txId)),
    };
  });
}
