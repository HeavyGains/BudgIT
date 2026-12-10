/**
 * Card payoff timeline: how long a balance takes to reach $0 at a steady
 * monthly payment, and what the interest costs along the way.
 */
import { addMonths } from "./recurrence";

/** Give up after 50 years: the payment never catches the interest. */
const MAX_MONTHS = 600;

export type Payoff = {
  /** Months until the card is at $0; null when the payment doesn't cover the interest. */
  months: number | null;
  /** Interest paid over the whole payoff (cents); null when it never pays off. */
  interestCents: number | null;
  /** Interest the card adds in the first month (cents). */
  firstMonthInterestCents: number;
};

/** Interest one month adds to a balance at this APR (basis points, 2499 = 24.99%). */
export function monthInterest(balanceCents: number, aprBps: number): number {
  return Math.round((balanceCents * aprBps) / 10_000 / 12);
}

/** Month by month: interest is added, then the payment comes off. */
export function payoff(balanceCents: number, aprBps: number, monthlyCents: number): Payoff {
  const firstMonthInterestCents = balanceCents > 0 ? monthInterest(balanceCents, aprBps) : 0;
  if (balanceCents <= 0) return { months: 0, interestCents: 0, firstMonthInterestCents: 0 };
  if (monthlyCents <= firstMonthInterestCents) return { months: null, interestCents: null, firstMonthInterestCents };
  let left = balanceCents;
  let interest = 0;
  for (let m = 1; m <= MAX_MONTHS; m++) {
    const i = monthInterest(left, aprBps);
    interest += i;
    left += i - monthlyCents;
    if (left <= 0) return { months: m, interestCents: interest, firstMonthInterestCents };
  }
  return { months: null, interestCents: null, firstMonthInterestCents };
}

/** The month the card hits $0, as YYYY-MM-DD (first of that month). */
export function payoffDate(today: string, months: number): string {
  return addMonths(today, months, 1);
}

/** "24.99" -> 2499 basis points; null when it isn't a sensible APR. */
export function parseApr(input: string): number | null {
  const text = input.trim().replace(/%$/, "").trim();
  if (!/^\d{1,2}(\.\d{1,2})?$|^100(\.0{1,2})?$/.test(text)) return null;
  return Math.round(Number(text) * 100);
}

/** 2499 -> "24.99". */
export const aprText = (bps: number) => (bps / 100).toFixed(2).replace(/\.00$/, "");

/** Extra monthly amounts shown next to your own, to see how much sooner the card clears. */
export const EXTRA_STEPS_CENTS = [20_000, 50_000];
