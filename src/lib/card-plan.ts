/**
 * Matching the card payment Jason plans on Home to the real payment once it
 * posts, so the forecast stops counting it twice.
 */
import { addDays, daysBetween } from "./recurrence";

/** How far either side of the planned day a real payment can land and still match. */
export const MATCH_DAYS = 10;
/** An unmatched plan this many days past its date still counts (on today): the payment may not have posted yet. */
export const WAIT_DAYS = 5;
/** Amounts this close (cents) match on their own. */
const SAME_CENTS = 100;

export type PlanRow = {
  cents: number;
  on: string;
  /** The day the plan was saved; payments before it can't be this plan. Null for plans saved before this was tracked. */
  setOn: string | null;
  /** A payment Jason linked, or 0 when he said the auto match was wrong. */
  paidId: number | null;
};

/** A money-out row from checking that might be the payment. */
export type PaymentRow = { id: number; date: string; cents: number; description: string; vendor: string | null; flowNote: string | null };

export type PlanStatus =
  /** Matched to a posted checking payment: no longer forecast. */
  | { kind: "paid"; tx: PaymentRow; linked: boolean }
  /** Still ahead: forecast on its day. */
  | { kind: "upcoming" }
  /** Its day has passed but the payment may still be posting: forecast on today. */
  | { kind: "waiting" }
  /** Long past with no match: not forecast. */
  | { kind: "missed" };

export const looksLikeCardPayment = (p: PaymentRow) =>
  p.flowNote === "Card payment" || /\bcc pay\b|credit card|card pay|sofi.*pay|payment/i.test(`${p.vendor ?? ""} ${p.description}`);

/** The first day a payment can count for this plan. */
export function windowStart(plan: PlanRow): string {
  const early = addDays(plan.on, -MATCH_DAYS);
  return plan.setOn && plan.setOn > early ? plan.setOn : early;
}

export function windowEnd(plan: PlanRow): string {
  return addDays(plan.on, MATCH_DAYS);
}

/**
 * Checking payments close enough to be this plan, best first, for Jason to pick
 * from when the automatic match misses: card payments, or anything within half
 * the planned amount either way.
 */
export function candidates(plan: PlanRow, rows: PaymentRow[]): PaymentRow[] {
  const from = windowStart(plan);
  const to = windowEnd(plan);
  return rows
    .filter((r) => r.cents < 0 && r.date >= from && r.date <= to)
    .filter((r) => looksLikeCardPayment(r) || (-r.cents >= plan.cents / 2 && -r.cents <= plan.cents * 1.5))
    .sort((a, b) => score(plan, a) - score(plan, b))
    .slice(0, 5);
}

/** Lower is better: amount off by a dollar weighs like a day off. */
function score(plan: PlanRow, r: PaymentRow) {
  return Math.abs(-r.cents - plan.cents) / 100 + Math.abs(daysBetween(plan.on, r.date)) + (looksLikeCardPayment(r) ? 0 : 1000);
}

/** The automatic match: a card payment for (about) the planned amount, near the planned day, made after the plan was set. */
export function autoMatch(plan: PlanRow, rows: PaymentRow[]): PaymentRow | null {
  return candidates(plan, rows).find((r) => looksLikeCardPayment(r) && Math.abs(-r.cents - plan.cents) <= SAME_CENTS) ?? null;
}

/** Where the plan stands today. `rows` must hold the linked payment, if any. */
export function planStatus(plan: PlanRow, rows: PaymentRow[], today: string): PlanStatus {
  const linked = plan.paidId ? rows.find((r) => r.id === plan.paidId) : undefined;
  if (linked) return { kind: "paid", tx: linked, linked: true };
  const auto = plan.paidId === 0 ? null : autoMatch(plan, rows);
  if (auto) return { kind: "paid", tx: auto, linked: false };
  if (plan.on >= today) return { kind: "upcoming" };
  return daysBetween(plan.on, today) <= WAIT_DAYS ? { kind: "waiting" } : { kind: "missed" };
}
