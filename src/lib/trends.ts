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

/** Cookie that remembers which Budget chart you picked. */
export const VIEW_COOKIE = "budget_view";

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

export type GroupBar = {
  name: string;
  /** What the group's categories are budgeted at a month, bills included. */
  budgetCents: number;
  /** Spent this month so far, bills included. */
  spentCents: number;
  /** What the group usually comes to by this day. */
  usualByCents: number;
  /** over = past its monthly budget; ahead = well ahead of usual by now; ok = neither. */
  tone: "ok" | "ahead" | "over";
};

/** Each category group this month against its budget, biggest budget first. Groups with no budget and no spending are left out. */
export function groupBars(groups: { name: string; categories: (string | null)[]; budgetCents: number }[], spent: Map<string | null, number>, usualBy: Map<string | null, number>): GroupBar[] {
  const sum = (m: Map<string | null, number>, cats: (string | null)[]) => cats.reduce((t, c) => t + (m.get(c) ?? 0), 0);
  return groups
    .map((g) => {
      const s = sum(spent, g.categories);
      const u = sum(usualBy, g.categories);
      const tone: GroupBar["tone"] = g.budgetCents > 0 && s > g.budgetCents ? "over" : s - u > Math.max(2500, u * 0.1) ? "ahead" : "ok";
      return { name: g.name, budgetCents: g.budgetCents, spentCents: s, usualByCents: u, tone };
    })
    .filter((g) => g.budgetCents > 0 || g.spentCents > 0)
    .sort((a, b) => b.budgetCents - a.budgetCents || a.name.localeCompare(b.name));
}
