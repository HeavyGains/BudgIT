/**
 * Finds repeating bills in a vendor's charges: rent, subscriptions,
 * utilities. Pure functions, no database, so they are easy to test.
 *
 * How it works: starting from a vendor's latest charge, it walks back in
 * time picking the earlier charge that sits one cadence step away (a
 * month, a week, a year...), preferring the one whose amount is closest.
 * That chain is a series. Charges left over are tried again, so a vendor
 * with two subscriptions (two Adobe plans) gives two series, and an extra
 * charge on the same day (a deposit with the rent) is left out.
 */

export type Cadence = "weekly" | "biweekly" | "monthly" | "bimonthly" | "quarterly" | "semiannual" | "yearly";

type CadenceInfo = {
  id: Cadence;
  label: string;
  /** Nominal days between charges. */
  days: number;
  /** Months to step for the next date, or 0 to step by days. */
  months: number;
  /** Gap in days that counts as one step. */
  lo: number;
  hi: number;
  /** A gap of two steps is a missed or unimported charge, still the same bill. */
  missOk: boolean;
  /** Fewest charges that make a series. */
  min: number;
};

export const CADENCES: CadenceInfo[] = [
  { id: "weekly", label: "Weekly", days: 7, months: 0, lo: 6, hi: 8, missOk: true, min: 6 },
  { id: "biweekly", label: "Every 2 weeks", days: 14, months: 0, lo: 13, hi: 15, missOk: true, min: 4 },
  { id: "monthly", label: "Monthly", days: 30.44, months: 1, lo: 26, hi: 35, missOk: true, min: 3 },
  { id: "bimonthly", label: "Every 2 months", days: 60.88, months: 2, lo: 54, hi: 68, missOk: false, min: 3 },
  { id: "quarterly", label: "Every 3 months", days: 91.31, months: 3, lo: 83, hi: 99, missOk: false, min: 3 },
  { id: "semiannual", label: "Twice a year", days: 182.62, months: 6, lo: 168, hi: 197, missOk: false, min: 2 },
  { id: "yearly", label: "Yearly", days: 365.25, months: 12, lo: 345, hi: 385, missOk: false, min: 2 },
];

export function cadenceInfo(id: Cadence): CadenceInfo {
  return CADENCES.find((c) => c.id === id) ?? CADENCES[2];
}

export function isCadence(value: string): value is Cadence {
  return CADENCES.some((c) => c.id === value);
}

/** One charge: its size in cents is positive (money out). */
export type Charge = { id: number; date: string; cents: number };

export type Confidence = "high" | "medium" | "low";

export type Series = {
  cadence: Cadence;
  /** Oldest first. */
  charges: Charge[];
  /** Same amount every time (give or take a few cents)? */
  fixed: boolean;
  /** What the next one will likely be: the latest for a fixed bill, the recent middle for a variable one. */
  typicalCents: number;
  /** Recent low and high, for a variable bill's range. */
  lowCents: number;
  highCents: number;
  /** Usual day of the month it posts, for monthly and longer. */
  anchorDay: number;
  lastDate: string;
  nextDate: string;
  /** Steps with no charge seen (a skipped month). */
  missed: number;
  /** Other charges from this vendor in the same stretch of time. */
  noise: number;
  confidence: Confidence;
};

const DAY = 86_400_000;

function toTime(date: string): number {
  return Date.parse(`${date}T00:00:00Z`);
}

function toDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

export function daysBetween(a: string, b: string): number {
  return Math.round((toTime(b) - toTime(a)) / DAY);
}

export function addDays(date: string, days: number): string {
  return toDate(toTime(date) + days * DAY);
}

/** Steps a date by whole months, landing on the given day (or the month's last day). */
export function addMonths(date: string, months: number, day: number): string {
  const [y, m] = date.split("-").map(Number);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = index % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return toDate(Date.UTC(year, month, Math.min(Math.max(day, 1), last)));
}

/** The date after `date` that a bill on this cadence is due. */
export function stepDate(date: string, cadence: Cadence, anchorDay: number): string {
  const c = cadenceInfo(cadence);
  return c.months ? addMonths(date, c.months, anchorDay) : addDays(date, c.days);
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** How far apart two amounts are, as a share of the bigger one. */
function apart(a: number, b: number): number {
  const big = Math.max(Math.abs(a), Math.abs(b));
  return big === 0 ? 0 : Math.abs(a - b) / big;
}

/** Amounts in a chain can move (a utility bill) but not wildly (a shopping trip). */
const MAX_RATIO = 3;

/** Walks back from `start` one cadence step at a time. Returns the chain oldest first. */
function chainFrom(start: Charge, pool: Charge[], c: CadenceInfo): { chain: Charge[]; missed: number } {
  const chain = [start];
  let cur = start;
  let missed = 0;
  let lowest = start.cents;
  let highest = start.cents;
  for (;;) {
    let best: { charge: Charge; miss: boolean; score: number } | null = null;
    for (const p of pool) {
      if (p.date >= cur.date || chain.includes(p)) continue;
      const gap = daysBetween(p.date, cur.date);
      const one = gap >= c.lo && gap <= c.hi;
      const two = c.missOk && gap >= c.lo * 2 && gap <= c.hi * 2;
      if (!one && !two) continue;
      if (Math.max(highest, p.cents) > MAX_RATIO * Math.min(lowest, p.cents)) continue;
      // A one-step gap beats a skipped step; then the closest amount, then the closest gap.
      const score = (one ? 0 : 10) + apart(p.cents, cur.cents) * 5 + Math.abs(gap - c.days * (one ? 1 : 2)) / c.days;
      if (!best || score < best.score) best = { charge: p, miss: !one, score };
    }
    if (!best) break;
    chain.push(best.charge);
    if (best.miss) missed++;
    cur = best.charge;
    lowest = Math.min(lowest, cur.cents);
    highest = Math.max(highest, cur.cents);
  }
  return { chain: chain.reverse(), missed };
}

/** The cadence that explains the most charges back from `start`. */
function bestChain(start: Charge, pool: Charge[], loner: boolean): { cadence: CadenceInfo; chain: Charge[]; missed: number } | null {
  let best: { cadence: CadenceInfo; chain: Charge[]; missed: number } | null = null;
  let bestScore = -1;
  for (const c of CADENCES) {
    const { chain, missed } = chainFrom(start, pool, c);
    // Two charges a year apart only count when they are all the vendor has
    // and match; otherwise a lunch spot visited twice looks like a bill.
    const min = c.min < 3 && !(loner && chain.length === pool.length && apart(chain[0].cents, chain[1]?.cents ?? 0) <= 0.03) ? 3 : c.min;
    if (chain.length < min || missed * 3 > chain.length) continue;
    // Prefer the chain that explains the most charges, then the longer cadence.
    const score = (chain.length - missed) * 1000 + c.days;
    if (score > bestScore) {
      best = { cadence: c, chain, missed };
      bestScore = score;
    }
  }
  return best;
}

/**
 * What a bill's charges say about its amount: fixed when the last three
 * match (within 3%), the amount to plan for, and the recent range.
 */
export function amountsOf(charges: Charge[]): { fixed: boolean; typicalCents: number; lowCents: number; highCents: number } {
  if (!charges.length) return { fixed: true, typicalCents: 0, lowCents: 0, highCents: 0 };
  const amounts = charges.slice(-6).map((c) => c.cents);
  const last3 = charges.slice(-3).map((c) => c.cents);
  const last = last3[last3.length - 1];
  const fixed = last3.every((a) => Math.abs(a - last) <= Math.max(100, last * 0.03));
  return { fixed, typicalCents: fixed ? last : median(amounts), lowCents: Math.min(...amounts), highCents: Math.max(...amounts) };
}

function describe(cadence: CadenceInfo, chain: Charge[], missed: number, noise: number): Series {
  const { fixed, typicalCents, lowCents, highCents } = amountsOf(chain);
  const last = chain[chain.length - 1];
  const anchorDay = median(chain.slice(-3).map((c) => Number(c.date.slice(8, 10))));
  const n = chain.length;
  const short = cadence.days < 20;
  let confidence: Confidence = "medium";
  if (n >= (cadence.days > 40 ? 4 : 6) && missed <= 1 && noise * 4 <= n && !(short && !fixed)) confidence = "high";
  if (n < (cadence.days > 40 ? 3 : 4) || noise > n || (short && !fixed)) confidence = "low";
  return {
    cadence: cadence.id,
    charges: chain,
    fixed,
    typicalCents,
    lowCents,
    highCents,
    anchorDay,
    lastDate: last.date,
    nextDate: stepDate(last.date, cadence.id, anchorDay),
    missed,
    noise,
    confidence,
  };
}

/**
 * Every repeating series in one vendor's charges, newest first. A series
 * is dropped when the vendor's other charges in the same stretch match
 * it in number (half, for a bill whose amount moves), like a store you
 * happen to visit monthly among many other trips.
 */
export function findSeries(charges: Charge[]): Series[] {
  const all = charges.filter((c) => c.cents > 0).sort((a, b) => (a.date === b.date ? a.id - b.id : a.date < b.date ? -1 : 1));
  const pool = [...all];
  const found: { cadence: CadenceInfo; chain: Charge[]; missed: number }[] = [];
  const tried = new Set<Charge>();
  for (;;) {
    const start = [...pool].reverse().find((c) => !tried.has(c));
    if (!start) break;
    tried.add(start);
    const best = bestChain(start, pool, all.length <= 2);
    if (!best) continue;
    found.push(best);
    for (const c of best.chain) pool.splice(pool.indexOf(c), 1);
  }
  const leftover = new Set(pool);
  return found
    .map(({ cadence, chain, missed }) => {
      const from = chain[0].date;
      const to = chain[chain.length - 1].date;
      const noise = all.filter((c) => leftover.has(c) && c.date >= from && c.date <= to).length;
      return describe(cadence, chain, missed, noise);
    })
    .filter((s) => s.noise * (s.fixed ? 1 : 2) < s.charges.length)
    .sort((a, b) => (a.lastDate < b.lastDate ? 1 : -1));
}

/** True when the next charge is well overdue as of the last day there is data for: it has likely ended. */
export function looksStopped(nextDate: string, cadence: Cadence, asOf: string): boolean {
  const grace = Math.max(7, Math.round(cadenceInfo(cadence).days * 0.35));
  return daysBetween(nextDate, asOf) > grace;
}

/** What a bill costs per month on average: a yearly $120 is $10. */
export function monthlyCents(cents: number, cadence: Cadence): number {
  return Math.round((cents * 30.44) / cadenceInfo(cadence).days);
}

/** The next due date on or after `today`, stepping past dates already gone. */
export function upcoming(nextDate: string, cadence: Cadence, anchorDay: number, today: string): string {
  let d = nextDate;
  for (let i = 0; i < 60 && d < today; i++) d = stepDate(d, cadence, anchorDay);
  return d;
}
