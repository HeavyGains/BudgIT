/**
 * Forecast vs actual: what a month was expected to cost by category,
 * against what it really cost. Pure functions, no database, so they are
 * easy to test.
 */
import { stepDate, type Cadence } from "./recurrence";
import { categoryUsual, daysInMonth, monthOf, monthStart, type CatSpend } from "./usual";

/** A forecast is saved only this early in a month; later it would already know how the month went. */
export const SAVE_BY_DAY = 7;

/** Off by 15% is a miss, but never under $25, and $100 always is, so a big bill can't hide one. */
const MISS_SHARE = 0.15;
const MISS_MIN_CENTS = 2500;
const MISS_MAX_CENTS = 10000;

export type Money = { date: string; cents: number };

export type MissRow = {
  /** null = Uncategorized. */
  category: string | null;
  forecastCents: number;
  actualCents: number;
  /** actual - forecast: above 0 cost more than expected. */
  diffCents: number;
  /** Far enough off to matter. In a month still going, only spending past the forecast counts. */
  miss: boolean;
  /** You tagged it as a one-off nobody could plan for. */
  unforeseen: boolean;
};

export type MonthActuals = {
  /** "2026-12" */
  month: string;
  /** The day the forecast was saved, or null when it was worked out afterward from the months before. */
  savedOn: string | null;
  /** The whole month is in. */
  done: boolean;
  /** Last day of data counted. */
  through: string;
  spendForecastCents: number;
  spendActualCents: number;
  payForecastCents: number;
  payActualCents: number;
  /** Whole-month spending difference with unforeseen misses left out. */
  tunedDiffCents: number;
  rows: MissRow[];
};

/** Every date in `month` that a repeat falls on, counting forward from `next`. */
export function datesInMonth(next: string, cadence: Cadence, anchorDay: number, month: string): string[] {
  const out: string[] = [];
  for (let d = next, i = 0; i < 400 && monthOf(d) <= month; i++, d = stepDate(d, cadence, anchorDay)) if (monthOf(d) === month) out.push(d);
  return out;
}

/**
 * A forecast for a month that never had one saved: each category's average
 * over the (up to 3) whole months before it. It only looks at earlier
 * months, so it is a fair test of what could have been known. Null without
 * a whole month before it.
 */
export function rebuilt(spends: CatSpend[], month: string, firstDate: string): Map<string | null, number> | null {
  const usual = categoryUsual(spends, `${month}-01`, firstDate);
  return usual.size ? new Map([...usual].map(([c, u]) => [c, u.monthlyCents])) : null;
}

/** Puts a month's real spending and pay beside its forecast, biggest difference first. */
export function compareMonth(input: {
  month: string;
  savedOn: string | null;
  asOf: string;
  forecast: Map<string | null, number>;
  payForecastCents: number;
  spends: CatSpend[];
  pay: Money[];
  unforeseen: Set<string | null>;
}): MonthActuals {
  const { month, asOf, forecast } = input;
  const start = `${month}-01`;
  const end = `${month}-${daysInMonth(start)}`;
  const done = monthStart(asOf) > start;
  const inMonth = (d: string) => monthOf(d) === month && d <= asOf;
  const actual = new Map<string | null, number>();
  for (const s of input.spends) if (inMonth(s.date)) actual.set(s.category, (actual.get(s.category) ?? 0) + s.cents);
  const rows = [...new Set([...forecast.keys(), ...actual.keys()])]
    .map((category): MissRow => {
      const forecastCents = forecast.get(category) ?? 0;
      const actualCents = actual.get(category) ?? 0;
      const diffCents = actualCents - forecastCents;
      const far = Math.abs(diffCents) >= Math.max(MISS_MIN_CENTS, Math.min(MISS_MAX_CENTS, forecastCents * MISS_SHARE));
      return { category, forecastCents, actualCents, diffCents, miss: far && (done || diffCents > 0), unforeseen: input.unforeseen.has(category) };
    })
    .filter((r) => r.forecastCents || r.actualCents)
    .sort((a, b) => Math.abs(b.diffCents) - Math.abs(a.diffCents) || (a.category ?? "").localeCompare(b.category ?? ""));
  const sum = (f: (r: MissRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  return {
    month,
    savedOn: input.savedOn,
    done,
    through: done ? end : asOf,
    spendForecastCents: sum((r) => r.forecastCents),
    spendActualCents: sum((r) => r.actualCents),
    payForecastCents: input.payForecastCents,
    payActualCents: input.pay.filter((p) => inMonth(p.date)).reduce((t, p) => t + p.cents, 0),
    tunedDiffCents: sum((r) => (r.unforeseen ? 0 : r.diffCents)),
    rows,
  };
}
