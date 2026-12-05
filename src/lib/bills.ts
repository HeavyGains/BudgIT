/**
 * How a saved bill reads on the Bills screen: the amount to plan for,
 * its monthly share, when it is due, and which group it sits in.
 */
import { cadenceInfo, daysBetween, isCadence, monthlyCents, upcoming, type Cadence } from "./recurrence";

export type BillLike = {
  cadence: string;
  fixed: boolean;
  typicalCents: number;
  anchorDay: number;
  nextDate: string;
  active: boolean;
  userCents: number | null;
  userNextDate: string | null;
};

export type BillView = {
  cadence: Cadence;
  /** Your amount, or BudgIT's typical one. */
  amountCents: number;
  monthlyCents: number;
  /** The date it is expected: never before today unless it is late. */
  due: string;
  /** Expected already but not in your imports yet. */
  late: boolean;
  /** Days from today to due (negative when late). */
  inDays: number;
  group: string;
};

/** Groups in the order the screen lists them. */
export const GROUPS = [
  "Weekly",
  "Every 2 weeks",
  "Monthly, same each time",
  "Monthly, amount varies",
  "Every 2 months",
  "Every 3 months",
  "Twice a year",
  "Yearly",
];

/** A bill counts as late for this long past due before BudgIT rolls it to the next date. */
const LATE_DAYS = 10;

export function billView(b: BillLike, today: string): BillView {
  const cadence: Cadence = isCadence(b.cadence) ? b.cadence : "monthly";
  const amountCents = b.userCents ?? b.typicalCents;
  const expected = b.userNextDate ?? b.nextDate;
  // A charge a few days overdue is likely just not imported yet; past
  // that, show the next one instead.
  const late = expected < today && daysBetween(expected, today) <= LATE_DAYS;
  const due = late ? expected : upcoming(expected, cadence, b.anchorDay, today);
  const info = cadenceInfo(cadence);
  const group = cadence === "monthly" ? (b.fixed || b.userCents !== null ? GROUPS[2] : GROUPS[3]) : info.label;
  return { cadence, amountCents, monthlyCents: monthlyCents(amountCents, cadence), due, late, inDays: daysBetween(today, due), group };
}

/** "Dec 18", or "Dec 18, 2027" when it is not this year. */
export function shortDate(date: string, today: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  const opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", timeZone: "UTC" };
  if (date.slice(0, 4) !== today.slice(0, 4)) opts.year = "numeric";
  return d.toLocaleDateString("en-US", opts);
}

/** "today", "tomorrow", "in 5 days", "3 days ago". */
export function relDays(n: number): string {
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  return n > 0 ? `in ${n} days` : `${-n} days ago`;
}

/** Today's date where you are, as YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Bills the Bills screen lists as tracked, which the forecast counts on. */
export function isTracked(b: { active: boolean; status: string; confidence: string }): boolean {
  return b.active && b.status !== "ignored" && (b.status === "confirmed" || b.confidence !== "low");
}
