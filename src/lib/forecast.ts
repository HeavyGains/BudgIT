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

export type ForecastEvent = { date: string; label: string; cents: number; lowCents: number; highCents: number; kind: "bill" | "pay" };

export type ForecastDay = { date: string; cents: number; lowCents: number; highCents: number };

export type Forecast = {
  days: ForecastDay[];
  events: ForecastEvent[];
  /** The lowest day of the worst case over the whole forecast. */
  low: ForecastDay;
};

/** Bills this many days late still count (on today); later ones are assumed missed. */
const LATE_DAYS = 10;

/** Every date a repeat falls on from today to `end`. A late bill lands on today; a late paycheck is not counted on. */
function datesOf(r: Repeat, today: string, end: string): string[] {
  const out: string[] = [];
  let d = r.next;
  if (d < today) {
    if (r.kind === "bill" && daysBetween(d, today) <= LATE_DAYS) out.push(today);
    for (let i = 0; i < 400 && d < today; i++) d = stepDate(d, r.cadence, r.anchorDay);
  }
  for (let i = 0; i < 400 && d <= end; i++) {
    out.push(d);
    d = stepDate(d, r.cadence, r.anchorDay);
  }
  return out;
}

/**
 * Walks the balance forward `horizon` days. Everyday spending (what is
 * not a bill) is taken out evenly each day. The low and high lines take
 * bills and paychecks toward the bad and good end of their ranges. Misses
 * add up like independent ones do (square root of the sum of squares), so
 * one high bill counts in full but thirteen low paychecks in a row don't.
 */
export function forecast(startCents: number, today: string, repeats: Repeat[], dailySpendCents: number, horizon = 90): Forecast {
  const end = addDays(today, horizon);
  const events: ForecastEvent[] = repeats
    .flatMap((r) => datesOf(r, today, end).map((date) => ({ date, label: r.label, cents: r.cents, lowCents: r.lowCents, highCents: r.highCents, kind: r.kind })))
    .sort((a, b) => (a.date === b.date ? a.cents - b.cents : a.date < b.date ? -1 : 1));
  const days: ForecastDay[] = [];
  let mid = startCents;
  let down = 0;
  let up = 0;
  let i = 0;
  for (let n = 0; n <= horizon; n++) {
    const date = addDays(today, n);
    if (n > 0) {
      mid -= dailySpendCents;
    }
    for (; i < events.length && events[i].date === date; i++) {
      mid += events[i].cents;
      down += (events[i].cents - events[i].lowCents) ** 2;
      up += (events[i].highCents - events[i].cents) ** 2;
    }
    days.push({ date, cents: mid, lowCents: mid - Math.round(Math.sqrt(down)), highCents: mid + Math.round(Math.sqrt(up)) });
  }
  const low = days.reduce((a, b) => (b.lowCents < a.lowCents ? b : a), days[0]);
  return { days, events, low };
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
 * Typical everyday spending per day: the median of recent full weeks,
 * so one big purchase doesn't swing it. `outflows` are positive cents.
 */
export function dailySpend(outflows: { date: string; cents: number }[], dataEnd: string, weeks = 12): number {
  const totals = Array.from({ length: weeks }, () => 0);
  for (const o of outflows) {
    const back = daysBetween(o.date, dataEnd);
    if (back < 0 || back >= weeks * 7) continue;
    totals[Math.floor(back / 7)] += o.cents;
  }
  const s = totals.sort((a, b) => a - b);
  const m = s.length >> 1;
  const week = s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  return Math.round(week / 7);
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
