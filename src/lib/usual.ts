/**
 * "Your usual": baselines that later screens compare against, like what a
 * category usually costs in a month or what a paycheck usually is. Pure
 * functions, no database, so they are easy to test. Insights use them now;
 * category trends and predicted-vs-actual will reuse them.
 */
import { addDays } from "./recurrence";

/** The middle value; 0 for an empty list. */
export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** "2026-12" for any date in December 2026. */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** Days in the month a date falls in. */
export function daysInMonth(date: string): number {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The first day of the month `n` months before the one `date` is in. */
export function monthStart(date: string, back = 0): string {
  const [y, m] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) - back;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}-01`;
}

/**
 * The whole months before `asOf`'s month that your data fully covers,
 * newest first, up to `max`. A month counts only when data starts on or
 * before its first day, so a half-imported month never drags the usual down.
 */
export function fullMonths(asOf: string, firstDate: string, max = 3): string[] {
  const out: string[] = [];
  for (let back = 1; back <= max; back++) {
    const start = monthStart(asOf, back);
    if (firstDate > start) break;
    out.push(monthOf(start));
  }
  return out;
}

/** A piece of spending: positive cents in one category. */
export type CatSpend = { date: string; category: string | null; cents: number };

export type CategoryUsual = {
  /** Average of the whole months used. */
  monthlyCents: number;
  /** How many whole months it is the average of. */
  months: number;
};

/**
 * What each category usually costs a month: the average of the last few
 * whole months (3 by default). A category with no spending in a month
 * counts that month as $0.
 */
export function categoryUsual(spends: CatSpend[], asOf: string, firstDate: string, max = 3): Map<string | null, CategoryUsual> {
  const months = new Set(fullMonths(asOf, firstDate, max));
  const out = new Map<string | null, CategoryUsual>();
  if (!months.size) return out;
  const totals = new Map<string | null, number>();
  for (const s of spends) if (months.has(monthOf(s.date))) totals.set(s.category, (totals.get(s.category) ?? 0) + s.cents);
  for (const [category, total] of totals) out.set(category, { monthlyCents: Math.round(total / months.size), months: months.size });
  return out;
}

/** Spending per category from the first of `asOf`'s month through `asOf`. */
export function monthToDate(spends: CatSpend[], asOf: string): Map<string | null, number> {
  const from = monthStart(asOf);
  const out = new Map<string | null, number>();
  for (const s of spends) if (s.date >= from && s.date <= asOf) out.set(s.category, (out.get(s.category) ?? 0) + s.cents);
  return out;
}

/** What you would usually have spent in a category by `asOf`, at an even pace through the month. */
export function paceBy(usualMonthlyCents: number, asOf: string): number {
  return Math.round((usualMonthlyCents * Number(asOf.slice(8, 10))) / daysInMonth(asOf));
}

/** A usual amount from recent ones (newest last): the median of the last `n`. */
export function usualAmount(amounts: number[], n = 6): number {
  return median(amounts.slice(-n));
}

/** True when `date` is within `days` days before `asOf` (or on it). */
export function within(date: string, asOf: string, days: number): boolean {
  return date <= asOf && date >= addDays(asOf, -days);
}

/**
 * What each category usually comes to by this day of the month: for each
 * of the last few whole months, spending from its 1st through the same
 * day (or its last day, in a shorter month), averaged. Fairer than an even
 * pace for things that land early, like rent on the 1st.
 */
export function usualByDay(spends: CatSpend[], asOf: string, firstDate: string, max = 3): Map<string | null, number> {
  const months = fullMonths(asOf, firstDate, max);
  const out = new Map<string | null, number>();
  if (!months.length) return out;
  const day = Number(asOf.slice(8, 10));
  const cutoff = new Map(months.map((m) => [m, Math.min(day, daysInMonth(`${m}-01`))]));
  for (const s of spends) {
    const last = cutoff.get(monthOf(s.date));
    if (last !== undefined && Number(s.date.slice(8, 10)) <= last) out.set(s.category, (out.get(s.category) ?? 0) + s.cents);
  }
  for (const [k, v] of out) out.set(k, Math.round(v / months.length));
  return out;
}
