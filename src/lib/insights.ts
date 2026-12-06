/**
 * Insights: short notices on Home about what changed, like a bill that
 * went up, a category running ahead of its usual pace, or a paycheck
 * bigger than usual (likely overtime). Plain rules over "your usual"
 * baselines, so they cost no AI. Pure functions, tested without the database.
 */
import { formatCents } from "./money";
import { paycheckPieces, type Paystub } from "./paystubs";
import { addDays, cadenceInfo, daysBetween, isCadence, type Charge } from "./recurrence";
import { daysInMonth, median, paceBy, usualAmount, within, type CategoryUsual } from "./usual";

export type Tone = "up" | "down" | "good" | "info";

export type Insight = {
  /** Stable id, so a dismissed insight stays dismissed. */
  key: string;
  /** up = costs more, down = less money in, good = good news, info = worth knowing. */
  tone: Tone;
  title: string;
  detail: string;
  href: string;
  /** The day it is about, for ordering. */
  date: string;
  /** Bigger sorts first among the same kind and date, like dollars over pace. */
  weight?: number;
};

/** How far back a bill or paycheck change still counts as news. */
export const NEWS_DAYS = 35;

const when = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** "$2.50", dropping ".00" on whole dollars over $10 so titles stay short. */
function short(cents: number): string {
  const text = formatCents(Math.abs(cents));
  return Math.abs(cents) >= 1000 && text.endsWith(".00") ? text.slice(0, -3) : text;
}

/** A bill as insights need it. charges are oldest first, without ones you marked "just this once". */
export type BillFacts = {
  id: number;
  vendor: string;
  cadence: string;
  status: "suggested" | "confirmed" | "ignored";
  confidence: "high" | "medium" | "low";
  active: boolean;
  fixed: boolean;
  firstDate: string;
  nextDate: string;
  userNextDate: string | null;
  userCents: number | null;
  typicalCents: number;
  charges: Charge[];
};

/** Days past due before a bill that hasn't shown up is worth a notice. */
function missingGrace(cadence: string): number {
  const days = cadenceInfo(isCadence(cadence) ? cadence : "monthly").days;
  return days <= 7 ? 2 : days <= 14 ? 3 : days <= 31 ? 5 : 10;
}

/**
 * Bill change watch: a bill higher (or lower) than its last 3 charges, a
 * new repeating charge, and an expected bill that hasn't shown up.
 * `asOf` is the last day there is imported data for.
 */
export function billInsights(bills: BillFacts[], asOf: string): Insight[] {
  const out: Insight[] = [];
  for (const b of bills) {
    if (b.status === "ignored" || !b.active) continue;
    const href = `/bills#bill-${b.id}`;
    const charges = b.charges;
    const last = charges.at(-1);
    const prev = charges.slice(-4, -1).map((c) => c.cents);

    // Changed: the latest charge is above (or below) each of the 3 before it.
    if (last && prev.length >= 2 && within(last.date, asOf, NEWS_DAYS)) {
      const hi = Math.max(...prev);
      const lo = Math.min(...prev);
      const was = median(prev);
      // A bill whose amount moves (power, water) needs a bigger jump to count.
      const steady = hi - lo <= Math.max(100, hi * 0.03);
      const margin = steady ? Math.max(100, hi * 0.03) : Math.max(500, hi * 0.15);
      if (last.cents > hi + (steady ? 0 : margin) && last.cents - was >= Math.max(100, was * 0.03)) {
        out.push({
          key: `bill-up:${b.id}:${last.id}`,
          tone: "up",
          title: `${b.vendor} went up ${short(last.cents - was)}`,
          detail: `${formatCents(last.cents)} on ${when(last.date)}; ${steady ? `it was ${formatCents(hi)}` : `the last ${prev.length} were ${formatCents(lo)} to ${formatCents(hi)}`}.`,
          href,
          date: last.date,
        });
      } else if (steady && b.charges.length >= 4 && last.cents < lo - margin) {
        out.push({
          key: `bill-down:${b.id}:${last.id}`,
          tone: "good",
          title: `${b.vendor} went down ${short(was - last.cents)}`,
          detail: `${formatCents(last.cents)} on ${when(last.date)}; it was ${formatCents(was)}.`,
          href,
          date: last.date,
        });
      }
    }

    // New: a repeating charge that started recently.
    if (b.confidence !== "low" && daysBetween(b.firstDate, asOf) <= 100 && last) {
      const label = cadenceInfo(isCadence(b.cadence) ? b.cadence : "monthly").label.toLowerCase();
      out.push({
        key: `bill-new:${b.id}`,
        tone: "info",
        title: `New repeating charge: ${b.vendor}`,
        detail: `${formatCents(b.userCents ?? b.typicalCents)} ${label} since ${when(b.firstDate)}. ${b.status === "confirmed" ? "It's in your forecast." : "Confirm it on Bills if it's a real bill."}`,
        href,
        date: b.firstDate,
      });
    }

    // Missing: a tracked bill past its expected date with no charge yet.
    const tracked = b.status === "confirmed" || b.confidence !== "low";
    const due = b.userNextDate ?? b.nextDate;
    if (tracked && addDays(due, missingGrace(b.cadence)) < asOf && (!last || last.date < addDays(due, -5))) {
      out.push({
        key: `bill-missing:${b.id}:${due}`,
        tone: "info",
        title: `${b.vendor} hasn't shown up`,
        detail: `Expected around ${when(due)} (${formatCents(b.userCents ?? b.typicalCents)}), but your imports through ${when(asOf)} don't have it. Paid another way, or did it end?`,
        href,
        date: due,
      });
    }
  }
  return out;
}

/** A category's numbers for this month so far. */
export type CategoryFacts = { category: string; usual: CategoryUsual; monthToDateCents: number; href: string };

/**
 * Categories running well ahead of their usual pace this month: at least
 * 30% and $50 over where you'd usually be by now. Quiet for the first few
 * days of a month, when one trip to the store is most of the month.
 */
export function categoryInsights(cats: CategoryFacts[], asOf: string): Insight[] {
  const day = Number(asOf.slice(8, 10));
  if (day < 5) return [];
  const month = new Date(`${asOf}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
  const out: Insight[] = [];
  for (const c of cats) {
    const usual = c.usual.monthlyCents;
    if (usual < 2000) continue;
    const pace = paceBy(usual, asOf);
    const spent = c.monthToDateCents;
    if (spent < pace * 1.3 || spent - pace < 5000) continue;
    const pct = Math.round(((spent - pace) / pace) * 100);
    const over = spent > usual;
    const left = daysInMonth(asOf) - day;
    out.push({
      key: `cat-pace:${c.category}:${asOf.slice(0, 7)}`,
      tone: "up",
      title: over ? `${c.category} over a usual month` : `${c.category} ${pct}% ahead of usual`,
      detail: over
        ? left === 0
          ? `${formatCents(spent)} in ${month}, above your usual ${formatCents(usual)} a month.`
          : `${formatCents(spent)} so far in ${month}, more than your usual ${formatCents(usual)} for a whole month, with ${left} day${left === 1 ? "" : "s"} to go.`
        : `${formatCents(spent)} so far in ${month}; by now you usually spend about ${formatCents(pace)} (${formatCents(usual)} a month).`,
      href: c.href,
      date: asOf,
      weight: spent - pace,
    });
  }
  return out;
}

/** One employer's recent deposits, oldest first, and its pay stub if you saved one. */
export type PayFacts = { employer: string; deposits: Charge[]; stub: Paystub | null };

/**
 * A paycheck noticeably bigger (likely overtime) or smaller than usual:
 * at least $50 and 5% off the middle of the 6 before it. With a pay stub,
 * says roughly what the difference was before taxes.
 */
export function payInsights(pay: PayFacts[], asOf: string): Insight[] {
  const out: Insight[] = [];
  for (const p of pay) {
    const last = p.deposits.at(-1);
    const prev = p.deposits.slice(0, -1).map((d) => d.cents);
    if (!last || prev.length < 3 || !within(last.date, asOf, NEWS_DAYS)) continue;
    const usual = usualAmount(prev);
    const diff = last.cents - usual;
    if (Math.abs(diff) < Math.max(5000, usual * 0.05)) continue;
    const gross = (cents: number) => (p.stub ? (paycheckPieces(cents, p.stub)[0]?.amountCents ?? null) : null);
    const g1 = gross(last.cents);
    const g0 = gross(usual);
    const before = g1 !== null && g0 !== null ? ` About ${formatCents(Math.abs(g1 - g0))} ${diff > 0 ? "more" : "less"} before taxes, by your pay stub.` : "";
    out.push({
      key: `pay:${last.id}`,
      tone: diff > 0 ? "good" : "down",
      title: diff > 0 ? `Paycheck was ${short(diff)} more than usual` : `Paycheck was ${short(-diff)} less than usual`,
      detail: `${p.employer} paid ${formatCents(last.cents)} on ${when(last.date)}; usually ${formatCents(usual)}.${diff > 0 ? " Likely overtime." : ""}${before}`,
      href: `/activity?tx=${last.id}`,
      date: last.date,
    });
  }
  return out;
}

/** Paychecks and bill changes first, then missing and new bills, then categories (biggest overage first); newest first within each. */
export function sortInsights(list: Insight[]): Insight[] {
  const order = ["pay", "bill-up", "bill-down", "bill-missing", "bill-new", "cat-pace"];
  const rank = (i: Insight) => {
    const at = order.indexOf(i.key.split(":")[0]);
    return at < 0 ? order.length : at;
  };
  return [...list].sort((a, b) => rank(a) - rank(b) || (a.date === b.date ? (b.weight ?? 0) - (a.weight ?? 0) : a.date < b.date ? 1 : -1));
}
