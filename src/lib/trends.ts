/**
 * Budget page trends: how this month is going against your usual, and the
 * categories that moved most. Pure functions over "your usual" baselines,
 * so they cost no AI and are tested without the database.
 */
import { categoryUsual, fullMonths, monthToDate, usualByDay, type CatSpend } from "./usual";

export type Mover = {
  category: string;
  /** Spent from the 1st through asOf. */
  spentCents: number;
  /** What you usually spent by this day, from the last 3 whole months. */
  usualByCents: number;
  /** A usual whole month. */
  usualMonthCents: number;
  /** spent - usualBy: above 0 is more than usual. */
  diffCents: number;
  /** diff as a share of usualBy; null when there was no usual (new spending). */
  pct: number | null;
};

export type MonthPace = {
  spentCents: number;
  usualByCents: number;
  /** Whole months the usual is the average of; 0 = not enough history. */
  months: number;
};

/** Changes smaller than this are noise, not movers. */
export const MOVER_MIN_CENTS = 1500;
/** How many movers show. */
export const MOVERS_SHOWN = 6;

/** All spending this month so far against what you usually spent by this day. */
export function monthPace(spends: CatSpend[], asOf: string, firstDate: string): MonthPace {
  const sum = (m: Map<string | null, number>) => [...m.values()].reduce((t, v) => t + v, 0);
  return { spentCents: sum(monthToDate(spends, asOf)), usualByCents: sum(usualByDay(spends, asOf, firstDate)), months: fullMonths(asOf, firstDate).length };
}

/** Categories furthest from their usual by this day, biggest change first. Uncategorized is left out. */
export function movers(spends: CatSpend[], asOf: string, firstDate: string, shown = MOVERS_SHOWN): Mover[] {
  if (!fullMonths(asOf, firstDate).length) return [];
  const spent = monthToDate(spends, asOf);
  const by = usualByDay(spends, asOf, firstDate);
  const month = categoryUsual(spends, asOf, firstDate);
  const cats = new Set([...spent.keys(), ...by.keys()]);
  const out: Mover[] = [];
  for (const category of cats) {
    if (category === null) continue;
    const s = spent.get(category) ?? 0;
    const u = by.get(category) ?? 0;
    const diff = s - u;
    if (Math.abs(diff) < MOVER_MIN_CENTS) continue;
    out.push({ category, spentCents: s, usualByCents: u, usualMonthCents: month.get(category)?.monthlyCents ?? 0, diffCents: diff, pct: u > 0 ? Math.round((diff / u) * 100) : null });
  }
  return out.sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents) || a.category.localeCompare(b.category)).slice(0, shown);
}
