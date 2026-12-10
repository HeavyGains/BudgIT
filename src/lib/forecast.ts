/**
 * The checking forecast: today's balance walked forward day by day with
 * expected bills, paychecks and everyday spending, plus the safe-to-pay
 * number for the card. Pure functions, no database, so they are easy to test.
 */
import { addDays, cadenceInfo, daysBetween, stepDate, type Cadence } from "./recurrence";

/** Something that repeats: a bill (cents negative) or a paycheck (positive). */
export type Repeat = {
  label: string;
  cadence: Cadence;
  anchorDay: number;
  /** Next expected date; may be before today when it is late. */
  next: string;
  /** Signed cents: what to plan for, and the likely low and high (low <= high). */
  cents: number;
  lowCents: number;
  highCents: number;
  kind: "bill" | "pay";
};

/**
 * A category budget drawn down over time: spread over every day, taken
 * in one go each week (day 0 = Sunday) or each month (day of the month).
 */
export type Drip = {
  label: string;
  monthlyCents: number;
  pattern: "daily" | "weekly" | "monthly" | "every";
  /** Weekday 0-6, day of the month, or for every: the number of days between charges. */
  day?: number | null;
  /** every: the last charge, so the next lands that many days after it. */
  last?: string | null;
};

export type ForecastEvent = { date: string; label: string; cents: number; lowCents: number; highCents: number; kind: "bill" | "pay" | "budget" };

export type ForecastDay = { date: string; cents: number; lowCents: number; highCents: number };

export type Forecast = {
  days: ForecastDay[];
  events: ForecastEvent[];
  /** The lowest day of the worst case over the whole forecast. */
  low: ForecastDay;
  /** What the daily budgets take out each day (negative cents), by category. */
  daily: { label: string; cents: number }[];
};

const MONTH_DAYS = 30.44;

/** A bill or charge this big or bigger (cents) gets a marker on the chart. */
export const BIG_BILL = 30000;

/** The dates a weekly or monthly budget is taken on, after today. */
function dripDates(d: Drip, today: string, end: string): string[] {
  const out: string[] = [];
  if (d.pattern === "every") {
    const step = Math.max(1, d.day ?? 7);
    let date = d.last && d.last <= today ? addDays(d.last, step) : addDays(today, step);
    while (date <= today) date = addDays(date, step);
    for (; date <= end; date = addDays(date, step)) out.push(date);
    return out;
  }
  for (let date = addDays(today, 1); date <= end; date = addDays(date, 1)) {
    const hit = d.pattern === "weekly" ? new Date(`${date}T12:00:00Z`).getUTCDay() === (d.day ?? 0) : Number(date.slice(8)) === Math.min(d.day ?? 1, lastDay(date));
    if (hit) out.push(date);
  }
  return out;
}

function lastDay(date: string): number {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Bills this many days late still count (on today); later ones are assumed missed. */
const LATE_DAYS = 10;

/**
 * A paycheck this many days late still counts (on today): bank sync gets
 * new rows about once a day, so a deposit that landed this morning may not
 * be in BudgIT yet. Later than that, it is not counted on.
 */
const PAY_LATE_DAYS = 2;

/** Every date a repeat falls on from today to `end`. A late bill, or a paycheck a day or two late, lands on today. */
function datesOf(r: Repeat, today: string, end: string): string[] {
  const out: string[] = [];
  let d = r.next;
  if (d < today) {
    if (daysBetween(d, today) <= (r.kind === "bill" ? LATE_DAYS : PAY_LATE_DAYS)) out.push(today);
    for (let i = 0; i < 400 && d < today; i++) d = stepDate(d, r.cadence, r.anchorDay);
  }
  for (let i = 0; i < 400 && d <= end; i++) {
    out.push(d);
    d = stepDate(d, r.cadence, r.anchorDay);
  }
  return out;
}

/**
 * Walks the balance forward `horizon` days. Category budgets (spending
 * that is not a bill) come out each day, week or month as each is set. The low and high lines take
 * bills and paychecks toward the bad and good end of their ranges. Misses
 * add up like independent ones do (square root of the sum of squares), so
 * one high bill counts in full but thirteen low paychecks in a row don't.
 */
export function forecast(startCents: number, today: string, repeats: Repeat[], drips: Drip[], horizon = 90, once: ForecastEvent[] = []): Forecast {
  const end = addDays(today, horizon);
  const daily = drips.filter((d) => d.pattern === "daily" && d.monthlyCents > 0).map((d) => ({ label: d.label, perDay: d.monthlyCents / MONTH_DAYS }));
  const budgetEvents = drips
    .filter((d) => d.pattern !== "daily" && d.monthlyCents > 0)
    .flatMap((d) => {
      const cents = -Math.round(d.pattern === "weekly" ? (d.monthlyCents * 7) / MONTH_DAYS : d.pattern === "every" ? (d.monthlyCents * Math.max(1, d.day ?? 7)) / MONTH_DAYS : d.monthlyCents);
      return dripDates(d, today, end).map((date) => ({ date, label: d.label, cents, lowCents: cents, highCents: cents, kind: "budget" as const }));
    });
  const events: ForecastEvent[] = repeats
    .flatMap((r) => datesOf(r, today, end).map((date): ForecastEvent => ({ date, label: r.label, cents: r.cents, lowCents: r.lowCents, highCents: r.highCents, kind: r.kind })))
    .concat(budgetEvents, once.filter((e) => e.date >= today && e.date <= end))
    .sort((a, b) => (a.date === b.date ? a.cents - b.cents : a.date < b.date ? -1 : 1));
  const days: ForecastDay[] = [];
  const perDay = daily.reduce((t, d) => t + d.perDay, 0);
  let booked = 0;
  let down = 0;
  let up = 0;
  let i = 0;
  for (let n = 0; n <= horizon; n++) {
    const date = addDays(today, n);
    for (; i < events.length && events[i].date === date; i++) {
      booked += events[i].cents;
      down += (events[i].cents - events[i].lowCents) ** 2;
      up += (events[i].highCents - events[i].cents) ** 2;
    }
    // Spread spending is rounded on the running total, so no cents drift away.
    const mid = startCents + booked - Math.round(n * perDay);
    days.push({ date, cents: mid, lowCents: mid - Math.round(Math.sqrt(down)), highCents: mid + Math.round(Math.sqrt(up)) });
  }
  const low = days.reduce((a, b) => (b.lowCents < a.lowCents ? b : a), days[0]);
  return { days, events, low, daily: daily.map((d) => ({ label: d.label, cents: -Math.round(d.perDay) })) };
}

export type SafeToPay = {
  cents: number;
  /** The lowest point (worst case) before the second paycheck, and the buffer kept. */
  low: ForecastDay;
  bufferCents: number;
  /** The day the window ends: the second paycheck from today, or 30 days without paychecks. */
  until: string;
};

/**
 * What can go on the card today: the lowest the checking balance gets
 * (worst case) before the next two paychecks land, minus the buffer.
 * A payment today lowers every later day by the same amount, so that
 * low point is the limit.
 */
export function safeToPay(f: Forecast, bufferCents: number): SafeToPay {
  const pays = f.events.filter((e) => e.kind === "pay" && e.date > f.days[0].date);
  const until = pays[1]?.date ?? pays[0]?.date ?? addDays(f.days[0].date, 30);
  const window = f.days.filter((d) => d.date < until);
  const low = (window.length ? window : f.days).reduce((a, b) => (b.lowCents < a.lowCents ? b : a));
  return { cents: Math.max(0, low.lowCents - bufferCents), low, bufferCents, until };
}

/**
 * The worst-case low from a day on (like a planned payment's) until the
 * second paycheck after it: a payment only lowers the days after it.
 */
export function lowFrom(f: Forecast, from: string): { low: ForecastDay; until: string } {
  const pays = f.events.filter((e) => e.kind === "pay" && e.date > from);
  const until = pays[1]?.date ?? pays[0]?.date ?? addDays(from, 30);
  const window = f.days.filter((d) => d.date >= from && d.date < until);
  const low = (window.length ? window : f.days).reduce((a, b) => (b.lowCents < a.lowCents ? b : a));
  return { low, until };
}

export type Payoff = {
  /** Average card payments and card spending per month, from recent history. */
  paidMonthlyCents: number;
  spentMonthlyCents: number;
  /** When the card reaches $0 at this pace, or null when the pace doesn't get there. */
  date: string | null;
};

/** The payoff date at your current pace, counting the card spending you keep doing. */
export function payoff(balanceCents: number, paidMonthlyCents: number, spentMonthlyCents: number, today: string): Payoff {
  const net = paidMonthlyCents - spentMonthlyCents;
  let date: string | null = null;
  if (balanceCents <= 0) date = today;
  else if (net > 0) date = addDays(today, Math.ceil((balanceCents / net) * cadenceInfo("monthly").days));
  return { paidMonthlyCents, spentMonthlyCents, date };
}
